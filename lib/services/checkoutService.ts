import mongoose, { Types } from 'mongoose';
import Auction from '@/lib/db/Auction';
import Transaction, { IShippingAddress } from '@/lib/db/Transaction';
import { requireMongoTransactions, TransactionsUnavailableError } from '@/lib/db/database';
import {
    createCheckoutSession,
    getStripe,
    getStripeConfig,
    isSandboxPaymentsAllowed,
} from '@/lib/services/paymentService';

const CLAIM_LEASE_MS = 30_000;

export interface InitiateCheckoutInput {
    auctionId: string;
    buyerId: string;
    buyerEmail: string;
    baseUrl: string;
    shippingAddress?: IShippingAddress;
}

export interface InitiateCheckoutOptions {
    /** Override lease duration for deterministic crash-recovery tests */
    leaseMs?: number;
    /** Test-only fault injection before sandbox ACID commit */
    __injectBeforeSandboxCommit?: () => Promise<void> | void;
    /** Test-only fault injection after atomic pending claim and before calling Stripe */
    __injectAfterClaim?: () => Promise<void> | void;
    /** Test-only fault injection after Stripe created session and before DB persistence */
    __injectAfterProviderCreate?: (session: { id: string; url?: string | null }) => Promise<void> | void;
}

export type InitiateCheckoutResult =
    | {
          ok: true;
          status: number;
          body: Record<string, unknown>;
      }
    | {
          ok: false;
          status: number;
          error: string;
          transactionId?: string;
      };

class CheckoutAbort extends Error {
    status: number;
    transactionId?: string;
    constructor(status: number, message: string, transactionId?: string) {
        super(message);
        this.name = 'CheckoutAbort';
        this.status = status;
        this.transactionId = transactionId;
    }
}

function roundCurrency(value: number): number {
    return Math.round(value * 100) / 100;
}

function isWriteConflict(err: unknown): boolean {
    if (!err || typeof err !== 'object') return false;
    const e = err as { code?: number; codeName?: string; errorLabels?: string[] };
    return (
        e.code === 112 ||
        e.codeName === 'WriteConflict' ||
        (Array.isArray(e.errorLabels) && e.errorLabels.includes('TransientTransactionError'))
    );
}

function validateStripeSessionPayload(
    session: {
        id: string;
        currency?: string | null;
        amount_total?: number | null;
        metadata?: Record<string, string> | null;
    },
    expected: {
        sessionId: string;
        auctionId: string;
        buyerId: string;
        amountCents: number;
        currency: string;
    }
): boolean {
    const identityMatches =
        session.id === expected.sessionId &&
        session.metadata?.auctionId === expected.auctionId &&
        session.metadata?.buyerId === expected.buyerId;
    const currencyMatches =
        typeof session.currency === 'string' &&
        session.currency.toLowerCase() === expected.currency.toLowerCase();
    const amountMatches =
        typeof session.amount_total === 'number' &&
        session.amount_total === expected.amountCents;

    return identityMatches && currencyMatches && amountMatches;
}

export async function initiateCheckout(
    input: InitiateCheckoutInput,
    options?: InitiateCheckoutOptions
): Promise<InitiateCheckoutResult> {
    try {
        await requireMongoTransactions();
    } catch (err) {
        if (err instanceof TransactionsUnavailableError) {
            return { ok: false, status: err.httpStatus, error: err.message };
        }
        throw err;
    }

    const { auctionId, buyerId, buyerEmail, baseUrl, shippingAddress } = input;
    const buyerObjectId = new Types.ObjectId(buyerId);
    const leaseMs = options?.leaseMs ?? CLAIM_LEASE_MS;

    const auction = await Auction.findById(auctionId).select(
        '+settlementGeneration +settlementKey +settlementLeaseExpiresAt +settlementSessionId +settlementSessionUrl'
    );
    if (!auction) {
        return { ok: false, status: 404, error: 'Auction not found' };
    }

    // Strict eligibility: ONLY sold lots with valid winner and satisfied reserve
    if (auction.status !== 'sold') {
        return {
            ok: false,
            status: 400,
            error: 'Only sold auctions with a confirmed winning bid can be settled',
        };
    }

    if (auction.totalBids <= 0 || !auction.winner) {
        return { ok: false, status: 400, error: 'This auction has no valid winning bid' };
    }

    if (auction.winner.toString() !== buyerId) {
        return {
            ok: false,
            status: 403,
            error: 'Only the winning bidder can complete payment for this auction',
        };
    }

    if (auction.reservePrice && auction.currentPrice < auction.reservePrice) {
        return {
            ok: false,
            status: 400,
            error: 'Auction reserve price was not met; settlement is not permitted',
        };
    }

    const shippingCost = auction.shippingInfo?.available ? auction.shippingInfo.cost || 0 : 0;
    const totalAmount = roundCurrency(auction.currentPrice + shippingCost);
    const expectedAmountCents = Math.round(totalAmount * 100);
    const stripeConfig = await getStripeConfig();
    const sandboxAllowed = isSandboxPaymentsAllowed();

    // ── Branch A: Stripe unconfigured -> Fail closed in prod, ACID sandbox in explicit demo/dev/test ──
    if (!stripeConfig.configured) {
        if (!sandboxAllowed) {
            return {
                ok: false,
                status: 503,
                error: 'Checkout is unavailable: payment gateway is not configured and simulated sandbox checkout is disabled in production.',
            };
        }

        const sandboxKey = `sandbox:${auctionId}:${buyerId}`;
        const sandboxSessionId = `sandbox_${auctionId}_${buyerId}`;
        let createdTxId = '';

        const session = await mongoose.startSession();
        try {
            await session.withTransaction(
                async () => {
                    const completedTx = await Transaction.findOne({
                        auction: auction._id,
                        paymentStatus: 'completed',
                    })
                        .select('_id')
                        .session(session)
                        .lean();

                    if (completedTx) {
                        throw new CheckoutAbort(
                            409,
                            'This auction has already been settled',
                            completedTx._id.toString()
                        );
                    }

                    const claimed = await Auction.findOneAndUpdate(
                        {
                            _id: auction._id,
                            status: 'sold',
                            winner: buyerObjectId,
                            settlementStatus: { $nin: ['pending', 'paid'] },
                        },
                        {
                            $set: {
                                settlementStatus: 'paid',
                                settlementKey: sandboxKey,
                                settlementSessionId: sandboxSessionId,
                            },
                            $inc: { settlementGeneration: 1 },
                        },
                        { new: true, session }
                    );

                    if (!claimed) {
                        throw new CheckoutAbort(
                            409,
                            'This auction has already been settled or checkout is already in progress'
                        );
                    }

                    const [tx] = await Transaction.create(
                        [
                            {
                                auction: auction._id,
                                buyer: buyerObjectId,
                                seller: auction.seller,
                                amount: totalAmount,
                                currency: 'usd',
                                paymentMethod: 'sandbox_test',
                                paymentStatus: 'completed',
                                idempotencyKey: sandboxKey,
                                stripeSessionId: sandboxSessionId,
                                shippingAddress,
                                deliveryStatus: 'pending',
                            },
                        ],
                        { session }
                    );

                    await Auction.updateOne(
                        { _id: auction._id },
                        { $set: { settlementTransactionId: tx._id } },
                        { session }
                    );

                    if (options?.__injectBeforeSandboxCommit) {
                        await options.__injectBeforeSandboxCommit();
                    }

                    createdTxId = tx._id.toString();
                },
                {
                    readConcern: { level: 'snapshot' },
                    writeConcern: { w: 'majority' },
                }
            );
        } catch (err) {
            if (err instanceof CheckoutAbort) {
                return {
                    ok: false,
                    status: err.status,
                    error: err.message,
                    transactionId: err.transactionId,
                };
            }
            if (isWriteConflict(err)) {
                return {
                    ok: false,
                    status: 409,
                    error: 'This auction has already been settled or checkout is already in progress',
                };
            }
            throw err;
        } finally {
            await session.endSession();
        }

        return {
            ok: true,
            status: 200,
            body: {
                mode: 'sandbox',
                simulated: true,
                transactionId: createdTxId,
                url: `${baseUrl}/checkout/success?session_id=${sandboxSessionId}&auction_id=${auctionId}&mode=sandbox`,
            },
        };
    }

    // ── Branch B: Stripe Checkout with durable recoverable lease + generation-guarded expiry ──
    if (!stripeConfig.isTestKey && process.env.ALLOW_LIVE_STRIPE !== 'true') {
        return {
            ok: false,
            status: 400,
            error: 'Live Stripe keys are blocked in safe mode. Configure a Stripe test key (sk_test_...) or enable ALLOW_LIVE_STRIPE=true in production.',
        };
    }

    const paymentMode = stripeConfig.isTestKey ? 'stripe_test' : 'stripe_live';

    type ClaimPlan =
        | {
              action: 'create';
              generation: number;
              settlementKey: string;
          }
        | {
              action: 'inspect';
              generation: number;
              boundSessionId: string;
              fromLegacyTx: boolean;
          };

    const planRef: { current: ClaimPlan | null } = { current: null };
    const claimSession = await mongoose.startSession();
    try {
        await claimSession.withTransaction(
            async () => {
                const now = new Date();
                const fresh = await Auction.findById(auction._id)
                    .select(
                        '+settlementGeneration +settlementKey +settlementLeaseExpiresAt +settlementSessionId +settlementSessionUrl'
                    )
                    .session(claimSession);

                if (!fresh || fresh.status !== 'sold' || fresh.winner?.toString() !== buyerId) {
                    throw new CheckoutAbort(403, 'Auction is not eligible for settlement');
                }

                const completedTx = await Transaction.findOne({
                    auction: fresh._id,
                    paymentStatus: 'completed',
                })
                    .select('_id')
                    .session(claimSession)
                    .lean();

                if (completedTx || fresh.settlementStatus === 'paid') {
                    throw new CheckoutAbort(
                        409,
                        'This auction has already been settled',
                        completedTx?._id?.toString()
                    );
                }

                const currentGen = fresh.settlementGeneration ?? 0;

                // Bound session already recorded on Auction -> inspect live Stripe state before reusing or expiring
                if (fresh.settlementStatus === 'pending' && fresh.settlementSessionId) {
                    planRef.current = {
                        action: 'inspect',
                        generation: currentGen,
                        boundSessionId: fresh.settlementSessionId,
                        fromLegacyTx: false,
                    };
                    return;
                }

                // In-flight claim with no bound session yet (either active concurrent caller OR crashed worker!)
                if (fresh.settlementStatus === 'pending' && !fresh.settlementSessionId) {
                    if (fresh.settlementLeaseExpiresAt && fresh.settlementLeaseExpiresAt > now) {
                        throw new CheckoutAbort(
                            409,
                            'Checkout session creation is already in progress. Please retry in a few seconds.'
                        );
                    }

                    // Lease expired -> recover by renewing lease & reusing the EXACT SAME settlementKey (same generation!)
                    const recoveredKey =
                        fresh.settlementKey ||
                        `stripe_checkout:${auctionId}:${buyerId}:g${Math.max(1, currentGen)}`;
                    const recoveredGen = Math.max(1, currentGen);

                    const renewed = await Auction.findOneAndUpdate(
                        {
                            _id: fresh._id,
                            settlementStatus: 'pending',
                            settlementSessionId: { $exists: false },
                            $or: [
                                { settlementLeaseExpiresAt: { $lte: now } },
                                { settlementLeaseExpiresAt: { $exists: false } },
                            ],
                        },
                        {
                            $set: {
                                settlementGeneration: recoveredGen,
                                settlementKey: recoveredKey,
                                settlementLeaseExpiresAt: new Date(now.getTime() + leaseMs),
                            },
                        },
                        { new: true, session: claimSession }
                    );

                    if (!renewed) {
                        throw new CheckoutAbort(
                            409,
                            'Checkout recovery is already in progress. Please retry in a few seconds.'
                        );
                    }

                    planRef.current = {
                        action: 'create',
                        generation: recoveredGen,
                        settlementKey: recoveredKey,
                    };
                    return;
                }

                // Check legacy pre-PR pending Transaction (if Auction had no settlementStatus yet)
                const legacyPending = await Transaction.findOne({
                    auction: fresh._id,
                    buyer: buyerObjectId,
                    paymentStatus: 'pending',
                    stripeSessionId: { $exists: true, $ne: null },
                })
                    .sort('-createdAt')
                    .session(claimSession)
                    .lean();

                if (legacyPending?.stripeSessionId) {
                    planRef.current = {
                        action: 'inspect',
                        generation: currentGen,
                        boundSessionId: legacyPending.stripeSessionId,
                        fromLegacyTx: true,
                    };
                    return;
                }

                // Fresh unpaid claim -> allocate next generation & idempotency key with short in-flight lease
                const nextGen = currentGen + 1;
                const nextKey = `stripe_checkout:${auctionId}:${buyerId}:g${nextGen}`;
                const claimed = await Auction.findOneAndUpdate(
                    {
                        _id: fresh._id,
                        status: 'sold',
                        winner: buyerObjectId,
                        settlementStatus: { $nin: ['pending', 'paid'] },
                    },
                    {
                        $set: {
                            settlementStatus: 'pending',
                            settlementGeneration: nextGen,
                            settlementKey: nextKey,
                            settlementLeaseExpiresAt: new Date(now.getTime() + leaseMs),
                        },
                        $unset: {
                            settlementSessionId: '',
                            settlementSessionUrl: '',
                        },
                    },
                    { new: true, session: claimSession }
                );

                if (!claimed) {
                    throw new CheckoutAbort(
                        409,
                        'Checkout session is already in progress or this auction is already settled'
                    );
                }

                planRef.current = {
                    action: 'create',
                    generation: nextGen,
                    settlementKey: nextKey,
                };
            },
            {
                readConcern: { level: 'snapshot' },
                writeConcern: { w: 'majority' },
            }
        );
    } catch (err) {
        if (err instanceof CheckoutAbort) {
            return {
                ok: false,
                status: err.status,
                error: err.message,
                transactionId: err.transactionId,
            };
        }
        if (isWriteConflict(err)) {
            return {
                ok: false,
                status: 409,
                error: 'Checkout session creation is already in progress. Please retry in a few seconds.',
            };
        }
        throw err;
    } finally {
        await claimSession.endSession();
    }

    if (!planRef.current) {
        return { ok: false, status: 409, error: 'Checkout could not be claimed' };
    }

    const createTargetRef: { current: { generation: number; settlementKey: string } | null } = {
        current: null,
    };
    const resolvedPlan = planRef.current;

    if (resolvedPlan.action === 'inspect') {
        const stripe = await getStripe();
        if (!stripe) {
            return { ok: false, status: 503, error: 'Stripe verification unavailable' };
        }

        let liveSession: {
            id: string;
            url?: string | null;
            status?: string | null;
            payment_status?: string | null;
            expires_at?: number | null;
            currency?: string | null;
            amount_total?: number | null;
            payment_intent?: string | { id: string } | null;
            metadata?: Record<string, string> | null;
        };
        try {
            liveSession = await stripe.checkout.sessions.retrieve(resolvedPlan.boundSessionId);
        } catch {
            // Ambiguous provider response -> FAIL CLOSED; never reopen or bump generation!
            return {
                ok: false,
                status: 503,
                error: 'Unable to verify existing checkout session with Stripe. Please retry shortly.',
            };
        }

        // Already paid on Stripe -> finalize atomically & reject duplicate session creation
        if (liveSession.status === 'complete' && liveSession.payment_status === 'paid') {
            const validPayload = validateStripeSessionPayload(liveSession, {
                sessionId: resolvedPlan.boundSessionId,
                auctionId,
                buyerId,
                amountCents: expectedAmountCents,
                currency: 'usd',
            });
            if (!validPayload) {
                return {
                    ok: false,
                    status: 409,
                    error: 'Existing checkout session metadata/amount mismatch; manual verification required',
                };
            }

            const finalizeSession = await mongoose.startSession();
            try {
                await finalizeSession.withTransaction(async () => {
                    const tx = await Transaction.findOneAndUpdate(
                        {
                            auction: auction._id,
                            buyer: buyerObjectId,
                            stripeSessionId: liveSession.id,
                        },
                        {
                            $set: {
                                paymentStatus: 'completed',
                                stripePaymentId:
                                    typeof liveSession.payment_intent === 'string'
                                        ? liveSession.payment_intent
                                        : undefined,
                            },
                        },
                        { new: true, session: finalizeSession }
                    );

                    await Auction.updateOne(
                        { _id: auction._id, status: 'sold', winner: buyerObjectId },
                        {
                            $set: {
                                settlementStatus: 'paid',
                                settlementSessionId: liveSession.id,
                                ...(tx ? { settlementTransactionId: tx._id } : {}),
                            },
                            $unset: { settlementLeaseExpiresAt: '' },
                        },
                        { session: finalizeSession }
                    );
                });
            } finally {
                await finalizeSession.endSession();
            }

            return {
                ok: false,
                status: 409,
                error: 'This auction has already been paid and settled',
            };
        }

        const isStillOpen =
            liveSession.status === 'open' &&
            liveSession.payment_status !== 'paid' &&
            (!liveSession.expires_at || liveSession.expires_at * 1000 > Date.now());

        if (isStillOpen && liveSession.url) {
            return {
                ok: true,
                status: 200,
                body: {
                    mode: paymentMode,
                    sessionId: liveSession.id,
                    url: liveSession.url,
                    reused: true,
                },
            };
        }

        // Only reopen if Stripe explicitly confirms the session is expired and unpaid!
        const isConfirmedExpiredUnpaid =
            liveSession.status === 'expired' && liveSession.payment_status !== 'paid';

        if (!isConfirmedExpiredUnpaid) {
            return {
                ok: false,
                status: 409,
                error: 'Existing checkout session is in an ambiguous state and cannot be automatically replaced',
            };
        }

        // Guarded generation bump inside ACID transaction so strictly ONE caller reopens
        const reopenSession = await mongoose.startSession();
        try {
            await reopenSession.withTransaction(
                async () => {
                    const now = new Date();
                    const nextGen = resolvedPlan.generation + 1;
                    const nextKey = `stripe_checkout:${auctionId}:${buyerId}:g${nextGen}`;

                    const guardFilter: Record<string, unknown> = resolvedPlan.fromLegacyTx
                        ? {
                              _id: auction._id,
                              status: 'sold',
                              winner: buyerObjectId,
                              settlementStatus: { $nin: ['pending', 'paid'] },
                          }
                        : {
                              _id: auction._id,
                              status: 'sold',
                              winner: buyerObjectId,
                              settlementStatus: 'pending',
                              settlementSessionId: resolvedPlan.boundSessionId,
                              ...(resolvedPlan.generation === 0
                                  ? {
                                        $or: [
                                            { settlementGeneration: 0 },
                                            { settlementGeneration: { $exists: false } },
                                        ],
                                    }
                                  : { settlementGeneration: resolvedPlan.generation }),
                          };

                    const reopened = await Auction.findOneAndUpdate(
                        guardFilter,
                        {
                            $set: {
                                settlementStatus: 'pending',
                                settlementGeneration: nextGen,
                                settlementKey: nextKey,
                                settlementLeaseExpiresAt: new Date(now.getTime() + leaseMs),
                            },
                            $unset: {
                                settlementSessionId: '',
                                settlementSessionUrl: '',
                            },
                        },
                        { new: true, session: reopenSession }
                    );

                    if (!reopened) {
                        throw new CheckoutAbort(
                            409,
                            'Checkout session refresh is already in progress'
                        );
                    }

                    await Transaction.updateMany(
                        {
                            auction: auction._id,
                            buyer: buyerObjectId,
                            stripeSessionId: resolvedPlan.boundSessionId,
                            paymentStatus: 'pending',
                        },
                        { $set: { paymentStatus: 'failed' } },
                        { session: reopenSession }
                    );

                    createTargetRef.current = { generation: nextGen, settlementKey: nextKey };
                },
                {
                    readConcern: { level: 'snapshot' },
                    writeConcern: { w: 'majority' },
                }
            );
        } catch (err) {
            if (err instanceof CheckoutAbort) {
                return { ok: false, status: err.status, error: err.message };
            }
            if (isWriteConflict(err)) {
                return { ok: false, status: 409, error: 'Checkout session refresh is already in progress' };
            }
            throw err;
        } finally {
            await reopenSession.endSession();
        }
    } else {
        createTargetRef.current = {
            generation: resolvedPlan.generation,
            settlementKey: resolvedPlan.settlementKey,
        };
    }

    const createTarget = createTargetRef.current;
    if (!createTarget) {
        return { ok: false, status: 409, error: 'Unable to claim checkout generation' };
    }

    // ── Phase 3: Create Stripe Checkout Session using durable generation idempotencyKey ──
    if (options?.__injectAfterClaim) {
        await options.__injectAfterClaim();
    }

    const stripeSession = await createCheckoutSession({
        auctionId,
        auctionTitle: auction.title,
        amount: auction.currentPrice,
        shippingCost,
        buyerEmail,
        buyerId,
        successUrl: `${baseUrl}/checkout/success?session_id={CHECKOUT_SESSION_ID}&auction_id=${auctionId}&mode=${paymentMode}`,
        cancelUrl: `${baseUrl}/checkout/failed?auction_id=${auctionId}`,
        idempotencyKey: createTarget.settlementKey,
    });

    if (options?.__injectAfterProviderCreate) {
        await options.__injectAfterProviderCreate({
            id: stripeSession.id,
            url: stripeSession.url,
        });
    }

    // Bind Auction.settlementSessionId + upsert Transaction atomically in ONE ACID transaction
    const bindSession = await mongoose.startSession();
    try {
        await bindSession.withTransaction(
            async () => {
                const tx = await Transaction.findOneAndUpdate(
                    {
                        auction: auction._id,
                        buyer: buyerObjectId,
                        stripeSessionId: stripeSession.id,
                    },
                    {
                        $setOnInsert: {
                            auction: auction._id,
                            buyer: buyerObjectId,
                            seller: auction.seller,
                            amount: totalAmount,
                            currency: 'usd',
                            paymentMethod: paymentMode,
                            paymentStatus: 'pending',
                            idempotencyKey: createTarget!.settlementKey,
                            stripeSessionId: stripeSession.id,
                            stripeSessionUrl: stripeSession.url || undefined,
                            shippingAddress,
                            deliveryStatus: 'pending',
                        },
                    },
                    { upsert: true, new: true, session: bindSession }
                );

                const bound = await Auction.findOneAndUpdate(
                    {
                        _id: auction._id,
                        settlementStatus: 'pending',
                        settlementKey: createTarget!.settlementKey,
                        settlementGeneration: createTarget!.generation,
                    },
                    {
                        $set: {
                            settlementSessionId: stripeSession.id,
                            settlementSessionUrl: stripeSession.url || undefined,
                            settlementTransactionId: tx._id,
                        },
                        $unset: { settlementLeaseExpiresAt: '' },
                    },
                    { new: true, session: bindSession }
                );

                if (!bound) {
                    throw new CheckoutAbort(
                        409,
                        'Checkout state changed concurrently while binding session'
                    );
                }
            },
            {
                readConcern: { level: 'snapshot' },
                writeConcern: { w: 'majority' },
            }
        );
    } catch (err) {
        if (err instanceof CheckoutAbort) {
            return { ok: false, status: err.status, error: err.message };
        }
        throw err;
    } finally {
        await bindSession.endSession();
    }

    return {
        ok: true,
        status: 200,
        body: {
            mode: paymentMode,
            sessionId: stripeSession.id,
            url: stripeSession.url,
        },
    };
}

export interface VerifyCheckoutResult {
    ok: boolean;
    status: number;
    body?: Record<string, unknown>;
    error?: string;
}

export async function verifyCheckoutSession(params: {
    auctionId: string;
    buyerId: string;
    sessionId: string;
}): Promise<VerifyCheckoutResult> {
    try {
        await requireMongoTransactions();
    } catch (err) {
        if (err instanceof TransactionsUnavailableError) {
            return { ok: false, status: err.httpStatus, error: err.message };
        }
        throw err;
    }

    const { auctionId, buyerId, sessionId } = params;
    const buyerObjectId = new Types.ObjectId(buyerId);

    const [tx, auction] = await Promise.all([
        Transaction.findOne({
            auction: auctionId,
            buyer: buyerObjectId,
            stripeSessionId: sessionId,
        })
            .populate('auction', 'title currentPrice images')
            .lean(),
        Auction.findById(auctionId)
            .select('status winner currentPrice reservePrice settlementStatus +settlementSessionId')
            .lean(),
    ]);

    if (!tx) {
        return { ok: false, status: 404, error: 'Transaction not found' };
    }

    if (
        !auction ||
        auction.status !== 'sold' ||
        !auction.winner ||
        auction.winner.toString() !== buyerId
    ) {
        return {
            ok: false,
            status: 403,
            error: 'Auction is not eligible for winner settlement verification',
        };
    }

    // Enforce bound session when Auction has settlementSessionId (legacy records without it still match via tx)
    if (auction.settlementSessionId && auction.settlementSessionId !== sessionId) {
        return {
            ok: false,
            status: 409,
            error: 'Session is not the active bound checkout session for this auction',
        };
    }

    if (tx.paymentMethod === 'sandbox_test') {
        return {
            ok: true,
            status: 200,
            body: {
                verified: tx.paymentStatus === 'completed',
                mode: 'sandbox_test',
                simulated: true,
                transaction: tx,
            },
        };
    }

    const stripe = await getStripe();
    if (!stripe) {
        return { ok: false, status: 503, error: 'Stripe verification unavailable' };
    }

    const stripeSession = await stripe.checkout.sessions.retrieve(sessionId);

    const payloadValid = validateStripeSessionPayload(stripeSession, {
        sessionId: tx.stripeSessionId || sessionId,
        auctionId,
        buyerId,
        amountCents: Math.round(tx.amount * 100),
        currency: tx.currency || 'usd',
    });

    if (!payloadValid) {
        return {
            ok: false,
            status: 400,
            error: 'Checkout session identity, amount, or currency mismatch',
        };
    }

    // Strictly require BOTH status === 'complete' AND payment_status === 'paid'
    const isPaid =
        stripeSession.status === 'complete' && stripeSession.payment_status === 'paid';

    if (isPaid && (tx.paymentStatus !== 'completed' || auction.settlementStatus !== 'paid')) {
        const dbSession = await mongoose.startSession();
        try {
            await dbSession.withTransaction(
                async () => {
                    await Transaction.findOneAndUpdate(
                        { _id: tx._id, paymentStatus: { $ne: 'completed' } },
                        {
                            $set: {
                                paymentStatus: 'completed',
                                stripePaymentId:
                                    typeof stripeSession.payment_intent === 'string'
                                        ? stripeSession.payment_intent
                                        : undefined,
                            },
                        },
                        { session: dbSession }
                    );
                    await Auction.updateOne(
                        { _id: auction._id, status: 'sold', winner: buyerObjectId },
                        {
                            $set: {
                                settlementStatus: 'paid',
                                settlementSessionId: sessionId,
                                settlementTransactionId: tx._id,
                            },
                            $unset: { settlementLeaseExpiresAt: '' },
                        },
                        { session: dbSession }
                    );
                },
                {
                    readConcern: { level: 'snapshot' },
                    writeConcern: { w: 'majority' },
                }
            );
        } finally {
            await dbSession.endSession();
        }
    }

    return {
        ok: true,
        status: 200,
        body: {
            verified: isPaid,
            mode: tx.paymentMethod || 'stripe_test',
            transaction: {
                ...tx,
                paymentStatus: isPaid ? 'completed' : tx.paymentStatus,
            },
        },
    };
}
