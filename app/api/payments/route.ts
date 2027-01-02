import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import connectDB from '@/lib/db/database';
import Auction from '@/lib/db/Auction';
import Transaction from '@/lib/db/Transaction';
import { getAuthenticatedUser } from '@/lib/middleware/auth';
import {
    createCheckoutSession,
    getStripeConfig,
    isSandboxPaymentsAllowed,
} from '@/lib/services/paymentService';
import { getAppBaseUrl, isValidObjectId } from '@/lib/utils/security';

const paymentRequestSchema = z.object({
    auctionId: z.string().min(1, 'Auction ID required'),
    mode: z.enum(['stripe', 'sandbox']).optional(),
    shippingAddress: z
        .object({
            street: z.string().trim().max(120).optional(),
            city: z.string().trim().max(80).optional(),
            state: z.string().trim().max(80).optional(),
            zipCode: z.string().trim().max(24).optional(),
            country: z.string().trim().max(80).optional(),
        })
        .optional(),
});

export async function GET(request: NextRequest) {
    try {
        const auth = await getAuthenticatedUser(request);
        if ('error' in auth) return auth.error;

        const { searchParams } = new URL(request.url);
        const auctionId = searchParams.get('auctionId');

        const stripeConfig = await getStripeConfig();
        const sandboxAllowed = isSandboxPaymentsAllowed();
        const liveAllowed = process.env.ALLOW_LIVE_STRIPE === 'true';
        const stripeUsable =
            stripeConfig.configured && (stripeConfig.isTestKey || liveAllowed);
        const checkoutAvailable = stripeUsable || (!stripeConfig.configured && sandboxAllowed);

        const stripeMode = stripeConfig.configured
            ? stripeConfig.isTestKey
                ? 'test'
                : 'live'
            : sandboxAllowed
              ? 'sandbox'
              : 'unavailable';

        if (!auctionId) {
            return NextResponse.json({
                stripeConfigured: stripeConfig.configured,
                stripeMode,
                sandboxAllowed,
                checkoutAvailable,
            });
        }

        if (!isValidObjectId(auctionId)) {
            return NextResponse.json({ error: 'Invalid auction ID' }, { status: 400 });
        }

        await connectDB();
        const transaction = await Transaction.findOne({
            auction: auctionId,
            buyer: auth.user._id,
        })
            .sort('-createdAt')
            .lean();

        return NextResponse.json({
            stripeConfigured: stripeConfig.configured,
            stripeMode,
            sandboxAllowed,
            checkoutAvailable,
            transaction,
        });
    } catch (error) {
        console.error('Payment status error:', error);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}

export async function POST(request: NextRequest) {
    try {
        const auth = await getAuthenticatedUser(request);
        if ('error' in auth) return auth.error;

        const body = await request.json().catch(() => null);
        const parsed = paymentRequestSchema.safeParse(body);
        if (!parsed.success) {
            return NextResponse.json(
                { error: parsed.error.issues[0]?.message || 'Invalid payment request' },
                { status: 400 }
            );
        }

        const { auctionId, shippingAddress } = parsed.data;
        if (!isValidObjectId(auctionId)) {
            return NextResponse.json({ error: 'Invalid auction ID' }, { status: 400 });
        }

        await connectDB();

        const auction = await Auction.findById(auctionId).select(
            '+settlementKey +settlementSessionId'
        );
        if (!auction) {
            return NextResponse.json({ error: 'Auction not found' }, { status: 404 });
        }

        // Strict eligibility: ONLY sold lots with a valid winning bid and satisfied reserve may settle
        if (auction.status !== 'sold') {
            return NextResponse.json(
                { error: 'Only sold auctions with a confirmed winning bid can be settled' },
                { status: 400 }
            );
        }

        if (auction.totalBids <= 0 || !auction.winner) {
            return NextResponse.json(
                { error: 'This auction has no valid winning bid' },
                { status: 400 }
            );
        }

        if (auction.winner.toString() !== auth.user._id.toString()) {
            return NextResponse.json(
                { error: 'Only the winning bidder can complete payment for this auction' },
                { status: 403 }
            );
        }

        if (auction.reservePrice && auction.currentPrice < auction.reservePrice) {
            return NextResponse.json(
                { error: 'Auction reserve price was not met; settlement is not permitted' },
                { status: 400 }
            );
        }

        // Fast-path check for already completed settlement
        const completedTx = await Transaction.findOne({
            auction: auction._id,
            paymentStatus: 'completed',
        }).lean();

        if (completedTx || auction.settlementStatus === 'paid') {
            return NextResponse.json(
                {
                    error: 'This auction has already been settled',
                    transactionId: completedTx?._id?.toString(),
                },
                { status: 409 }
            );
        }

        const shippingCost = auction.shippingInfo?.available ? auction.shippingInfo.cost || 0 : 0;
        const totalAmount = Math.round((auction.currentPrice + shippingCost) * 100) / 100;
        const baseUrl = getAppBaseUrl(request);
        const stripeConfig = await getStripeConfig();
        const sandboxAllowed = isSandboxPaymentsAllowed();

        // Fail closed when Stripe is unconfigured and simulated sandbox mode is NOT explicitly enabled
        if (!stripeConfig.configured) {
            if (!sandboxAllowed) {
                return NextResponse.json(
                    {
                        error: 'Checkout is unavailable: payment gateway is not configured and simulated sandbox checkout is disabled in production.',
                    },
                    { status: 503 }
                );
            }

            const sandboxKey = `sandbox:${auction._id.toString()}:${auth.user._id.toString()}`;
            const sandboxSessionId = `sandbox_${auction._id.toString()}_${auth.user._id.toString()}`;

            // Atomic single-document claim prevents concurrent duplicate sandbox settlements
            const claimed = await Auction.findOneAndUpdate(
                {
                    _id: auction._id,
                    status: 'sold',
                    winner: auth.user._id,
                    settlementStatus: { $nin: ['pending', 'paid'] },
                },
                {
                    $set: {
                        settlementStatus: 'paid',
                        settlementKey: sandboxKey,
                        settlementSessionId: sandboxSessionId,
                    },
                },
                { new: true }
            );

            if (!claimed) {
                return NextResponse.json(
                    { error: 'This auction has already been settled or checkout is already in progress' },
                    { status: 409 }
                );
            }

            try {
                const tx = await Transaction.create({
                    auction: auction._id,
                    buyer: auth.user._id,
                    seller: auction.seller,
                    amount: totalAmount,
                    currency: 'usd',
                    paymentMethod: 'sandbox_test',
                    paymentStatus: 'completed',
                    idempotencyKey: sandboxKey,
                    stripeSessionId: sandboxSessionId,
                    shippingAddress,
                    deliveryStatus: 'pending',
                });

                await Auction.updateOne(
                    { _id: auction._id },
                    { $set: { settlementTransactionId: tx._id } }
                );

                return NextResponse.json({
                    mode: 'sandbox',
                    simulated: true,
                    transactionId: tx._id.toString(),
                    url: `${baseUrl}/checkout/success?session_id=${sandboxSessionId}&auction_id=${auctionId}&mode=sandbox`,
                });
            } catch (createErr) {
                // Release claim if transaction persistence failed
                await Auction.updateOne(
                    { _id: auction._id, settlementKey: sandboxKey },
                    {
                        $set: { settlementStatus: 'unpaid' },
                        $unset: { settlementKey: '', settlementSessionId: '' },
                    }
                ).catch(() => {});
                throw createErr;
            }
        }

        // Safety guard: reject live keys unless explicitly allowed via ALLOW_LIVE_STRIPE=true
        if (!stripeConfig.isTestKey && process.env.ALLOW_LIVE_STRIPE !== 'true') {
            return NextResponse.json(
                {
                    error: 'Live Stripe keys are blocked in safe mode. Configure a Stripe test key (sk_test_...) or enable ALLOW_LIVE_STRIPE=true in production.',
                },
                { status: 400 }
            );
        }

        const settlementKey = `stripe_checkout:${auction._id.toString()}:${auth.user._id.toString()}`;

        // Atomic single-document claim prevents concurrent duplicate Stripe Checkout session creation
        const claimed = await Auction.findOneAndUpdate(
            {
                _id: auction._id,
                status: 'sold',
                winner: auth.user._id,
                settlementStatus: { $nin: ['pending', 'paid'] },
            },
            {
                $set: {
                    settlementStatus: 'pending',
                    settlementKey,
                },
            },
            { new: true }
        );

        if (!claimed) {
            // Check whether an existing pending Stripe session is already recorded and return it idempotently
            const existingPending = await Transaction.findOne({
                auction: auction._id,
                buyer: auth.user._id,
                paymentStatus: 'pending',
                stripeSessionId: { $exists: true, $ne: null },
            })
                .sort('-createdAt')
                .lean();

            if (existingPending?.stripeSessionId && existingPending?.stripeSessionUrl) {
                return NextResponse.json({
                    mode: stripeConfig.isTestKey ? 'stripe_test' : 'stripe_live',
                    sessionId: existingPending.stripeSessionId,
                    url: existingPending.stripeSessionUrl,
                    reused: true,
                });
            }

            return NextResponse.json(
                { error: 'Checkout session is already in progress or this auction is already settled' },
                { status: 409 }
            );
        }

        try {
            const paymentMode = stripeConfig.isTestKey ? 'stripe_test' : 'stripe_live';
            const session = await createCheckoutSession({
                auctionId,
                auctionTitle: auction.title,
                amount: auction.currentPrice,
                shippingCost,
                buyerEmail: auth.user.email,
                buyerId: auth.user._id.toString(),
                successUrl: `${baseUrl}/checkout/success?session_id={CHECKOUT_SESSION_ID}&auction_id=${auctionId}&mode=${paymentMode}`,
                cancelUrl: `${baseUrl}/checkout/failed?auction_id=${auctionId}`,
                idempotencyKey: settlementKey,
            });

            const tx = await Transaction.create({
                auction: auction._id,
                buyer: auth.user._id,
                seller: auction.seller,
                amount: totalAmount,
                currency: 'usd',
                paymentMethod: paymentMode,
                paymentStatus: 'pending',
                idempotencyKey: settlementKey,
                stripeSessionId: session.id,
                stripeSessionUrl: session.url || undefined,
                shippingAddress,
                deliveryStatus: 'pending',
            });

            await Auction.updateOne(
                { _id: auction._id, settlementKey },
                {
                    $set: {
                        settlementSessionId: session.id,
                        settlementTransactionId: tx._id,
                    },
                }
            );

            return NextResponse.json({
                mode: paymentMode,
                sessionId: session.id,
                url: session.url,
            });
        } catch (stripeErr) {
            // Release pending claim ONLY if no session ID was bound yet
            await Auction.updateOne(
                {
                    _id: auction._id,
                    settlementKey,
                    settlementStatus: 'pending',
                    settlementSessionId: { $exists: false },
                },
                {
                    $set: { settlementStatus: 'unpaid' },
                    $unset: { settlementKey: '' },
                }
            ).catch(() => {});
            throw stripeErr;
        }
    } catch (error) {
        console.error('Payment error:', error);
        const message = error instanceof Error ? error.message : 'Payment failed';
        return NextResponse.json({ error: message }, { status: 500 });
    }
}
