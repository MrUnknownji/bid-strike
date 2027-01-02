import mongoose, { Types } from 'mongoose';
import Auction, { IActiveProxy, IAuction, IPendingBidEntry } from '@/lib/db/Auction';
import Bid from '@/lib/db/Bid';
import User from '@/lib/db/User';
import { supportsMongoTransactions } from '@/lib/db/database';
import { notifyAuctionEnded, notifyAuctionWon, notifyOutbid } from '@/lib/services/notificationService';
import { broadcastBidUpdate } from '@/lib/services/socketBroadcast';

const ANTI_SNIPE_WINDOW_MS = 2 * 60 * 1000; // 2 minutes
const ANTI_SNIPE_EXTENSION_MS = 2 * 60 * 1000; // +2 minutes
const MAX_CONFLICT_RETRIES = 8;

export interface PlaceBidInput {
    auctionId: string;
    bidderId: string;
    bidderUsername: string;
    amount: number;
    maxAutoBidAmount?: number;
    buyNow?: boolean;
    ipAddress?: string;
}

export interface PlaceBidOptions {
    /** Test-only fault injection hook executed after Bid write and before ACID commit */
    __injectBeforeCommit?: () => Promise<void> | void;
    /** Test-only fault injection hook for standalone journal materialization failure */
    __failStandaloneMaterialize?: boolean;
}

export interface PlaceBidSuccess {
    ok: true;
    status: number;
    message: string;
    bid: Record<string, unknown>;
    currentPrice: number;
    totalBids: number;
    outbid: boolean;
    auctionStatus: string;
    endTime: Date;
    extended: boolean;
    winnerId: string;
    revision: number;
}

export interface PlaceBidFailure {
    ok: false;
    status: number;
    error: string;
    currentPrice?: number;
    minimumBid?: number;
}

export type PlaceBidResult = PlaceBidSuccess | PlaceBidFailure;

class RevisionConflictError extends Error {
    constructor() {
        super('REVISION_CONFLICT');
        this.name = 'RevisionConflictError';
    }
}

class BidValidationAbort extends Error {
    result: PlaceBidFailure;
    constructor(result: PlaceBidFailure) {
        super(result.error);
        this.name = 'BidValidationAbort';
        this.result = result;
    }
}

function roundCurrency(value: number): number {
    return Math.round(value * 100) / 100;
}

export function revisionMatchFilter(expectedRevision: number): Record<string, unknown> {
    if (expectedRevision === 0) {
        return { $or: [{ revision: 0 }, { revision: { $exists: false } }] };
    }
    return { revision: expectedRevision };
}

export function getMinimumBid(
    auction: Pick<IAuction, 'startingPrice' | 'currentPrice' | 'bidIncrement' | 'totalBids'>
): number {
    const increment = Math.max(1, auction.bidIncrement || 1);
    if (auction.totalBids === 0) {
        return roundCurrency(auction.startingPrice);
    }
    return roundCurrency(auction.currentPrice + increment);
}

function isRetryableMongoConflict(err: unknown): boolean {
    if (!err || typeof err !== 'object') return false;
    const e = err as { code?: number; codeName?: string; errorLabels?: string[]; message?: string };
    if (e.code === 112 || e.codeName === 'WriteConflict') return true;
    if (Array.isArray(e.errorLabels)) {
        if (
            e.errorLabels.includes('TransientTransactionError') ||
            e.errorLabels.includes('UnknownTransactionCommitResult')
        ) {
            return true;
        }
    }
    return false;
}

/**
 * Idempotently drains any write-ahead pendingBids stored on an Auction document
 * into the Bid collection and ensures only the authoritative winningBidSeq row
 * has isWinning=true. Safe to run concurrently across serverless instances.
 */
export async function reconcilePendingBids(auctionId: string | Types.ObjectId): Promise<void> {
    const auction = await Auction.findById(auctionId)
        .select('winningBidSeq pendingBids status')
        .lean();

    if (!auction || !Array.isArray(auction.pendingBids) || auction.pendingBids.length === 0) {
        return;
    }

    const entries = auction.pendingBids as IPendingBidEntry[];
    const flushedIds: Types.ObjectId[] = [];

    for (const entry of entries) {
        await Bid.updateOne(
            { _id: entry.bidId },
            {
                $setOnInsert: {
                    _id: entry.bidId,
                    auction: auction._id,
                    bidder: entry.bidder,
                    amount: entry.amount,
                    seq: entry.seq,
                    isAutoBid: entry.isAutoBid,
                    maxAutoBidAmount: entry.maxAutoBidAmount,
                    timestamp: entry.timestamp,
                    isWinning: false,
                    ipAddress: entry.ipAddress,
                },
            },
            { upsert: true }
        );
        flushedIds.push(entry.bidId);
    }

    // Re-read authoritative winningBidSeq after upserting to prevent stale winning flags
    const fresh = await Auction.findById(auctionId).select('winningBidSeq status').lean();
    if (fresh && fresh.winningBidSeq > 0) {
        if (fresh.status === 'ended' || fresh.status === 'cancelled') {
            await Bid.updateMany({ auction: auction._id, isWinning: true }, { $set: { isWinning: false } });
        } else {
            await Bid.updateMany(
                { auction: auction._id, isWinning: true, seq: { $ne: fresh.winningBidSeq } },
                { $set: { isWinning: false } }
            );
            await Bid.updateOne(
                { auction: auction._id, seq: fresh.winningBidSeq },
                { $set: { isWinning: true } }
            );
        }
    }

    if (flushedIds.length > 0) {
        await Auction.updateOne(
            { _id: auction._id },
            { $pull: { pendingBids: { bidId: { $in: flushedIds } } } }
        );
    }
}

interface ComputedTransition {
    expectedStatus: string;
    expectedRevision: number;
    nextRevision: number;
    finalPrice: number;
    finalTotalBids: number;
    finalWinnerId: Types.ObjectId;
    finalWinningBidSeq: number;
    finalStatus: 'active' | 'sold';
    finalEndTime: Date;
    extended: boolean;
    wasOutbid: boolean;
    nextActiveProxy?: IActiveProxy;
    previousWinnerId?: string;
    rivalOutbidId?: string;
    entries: IPendingBidEntry[];
    placedEntry: IPendingBidEntry;
    auctionTitle: string;
    sellerId: string;
}

function computeBidTransition(params: {
    auction: IAuction;
    rivalLegacyBid?: { bidder: Types.ObjectId; maxAutoBidAmount?: number; createdAt?: Date } | null;
    bidderObjectId: Types.ObjectId;
    bidderId: string;
    inputAmount: number;
    maxAutoBidAmount?: number;
    buyNow: boolean;
    ipAddress: string;
    now: Date;
}): ComputedTransition | PlaceBidFailure {
    const {
        auction,
        rivalLegacyBid,
        bidderObjectId,
        bidderId,
        buyNow,
        ipAddress,
        now,
    } = params;

    const expectedStatus = auction.status;
    let effectiveStatus = auction.status;

    if (effectiveStatus === 'scheduled' && auction.startTime <= now && auction.endTime > now) {
        effectiveStatus = 'active';
    }

    if (effectiveStatus !== 'active') {
        return { ok: false, status: 400, error: 'Auction is not active' };
    }

    if (now >= auction.endTime) {
        return { ok: false, status: 400, error: 'Auction has ended' };
    }

    if (auction.seller.toString() === bidderId) {
        return { ok: false, status: 400, error: 'Cannot bid on your own auction' };
    }

    const amount = roundCurrency(buyNow && auction.buyNowPrice ? auction.buyNowPrice : params.inputAmount);
    const maxAutoBidAmount =
        params.maxAutoBidAmount !== undefined ? roundCurrency(params.maxAutoBidAmount) : undefined;

    if (!Number.isFinite(amount) || amount <= 0) {
        return { ok: false, status: 400, error: 'Bid amount must be a positive number' };
    }

    if (buyNow) {
        if (!auction.buyNowPrice || auction.buyNowPrice <= 0) {
            return { ok: false, status: 400, error: 'Buy Now is not available for this auction' };
        }
        if (auction.currentPrice >= auction.buyNowPrice) {
            return {
                ok: false,
                status: 400,
                error: 'Current bid has already reached or exceeded the Buy Now price',
            };
        }
    }

    const minBid = getMinimumBid(auction);
    if (!buyNow && amount < minBid) {
        return {
            ok: false,
            status: auction.totalBids > 0 ? 409 : 400,
            error: `Minimum bid is $${minBid.toFixed(2)}`,
            currentPrice: auction.currentPrice,
            minimumBid: minBid,
        };
    }

    if (maxAutoBidAmount !== undefined) {
        if (!Number.isFinite(maxAutoBidAmount) || maxAutoBidAmount < amount) {
            return {
                ok: false,
                status: 400,
                error: 'Max auto-bid must be greater than or equal to your bid amount',
            };
        }
    }

    const increment = Math.max(1, auction.bidIncrement || 1);
    const shouldExtend =
        !buyNow &&
        Boolean(auction.autoExtend) &&
        auction.endTime.getTime() - now.getTime() <= ANTI_SNIPE_WINDOW_MS;

    const finalEndTime = shouldExtend
        ? new Date(now.getTime() + ANTI_SNIPE_EXTENSION_MS)
        : auction.endTime;

    const currentRevision = auction.revision ?? 0;
    const baseSeq = auction.totalBids + 1;

    const placedEntry: IPendingBidEntry = {
        bidId: new Types.ObjectId(),
        seq: baseSeq,
        bidder: bidderObjectId,
        amount,
        isAutoBid: false,
        maxAutoBidAmount: buyNow ? undefined : maxAutoBidAmount,
        timestamp: now,
        ipAddress,
    };

    const entries: IPendingBidEntry[] = [placedEntry];
    let finalPrice = amount;
    let finalTotalBids = baseSeq;
    let finalWinnerId = bidderObjectId;
    let finalWinningBidSeq = baseSeq;
    let wasOutbid = false;
    let rivalOutbidId: string | undefined;

    // Resolve highest rival proxy ceiling (authoritative embedded activeProxy OR legacy Bid row)
    let rivalProxy: { bidder: Types.ObjectId; maxAmount: number; seq: number; createdAt: Date } | null = null;
    if (
        !buyNow &&
        auction.activeProxy &&
        auction.activeProxy.bidder.toString() !== bidderId &&
        auction.activeProxy.maxAmount > amount
    ) {
        rivalProxy = {
            bidder: auction.activeProxy.bidder,
            maxAmount: roundCurrency(auction.activeProxy.maxAmount),
            seq: auction.activeProxy.seq,
            createdAt: auction.activeProxy.createdAt,
        };
    }

    if (
        !buyNow &&
        rivalLegacyBid &&
        rivalLegacyBid.bidder.toString() !== bidderId &&
        typeof rivalLegacyBid.maxAutoBidAmount === 'number' &&
        rivalLegacyBid.maxAutoBidAmount > amount
    ) {
        const legacyMax = roundCurrency(rivalLegacyBid.maxAutoBidAmount);
        if (!rivalProxy || legacyMax > rivalProxy.maxAmount) {
            rivalProxy = {
                bidder: rivalLegacyBid.bidder,
                maxAmount: legacyMax,
                seq: Math.max(1, auction.winningBidSeq || 1),
                createdAt: rivalLegacyBid.createdAt || now,
            };
        }
    }

    // Track updated activeProxy ceiling for future bids
    let nextActiveProxy: IActiveProxy | undefined = buyNow ? undefined : auction.activeProxy;
    if (!buyNow && maxAutoBidAmount !== undefined) {
        if (
            !nextActiveProxy ||
            nextActiveProxy.bidder.toString() === bidderId ||
            maxAutoBidAmount > nextActiveProxy.maxAmount
        ) {
            // Will be refined below if rival defends
            nextActiveProxy = {
                bidder: bidderObjectId,
                maxAmount: maxAutoBidAmount,
                seq: baseSeq,
                createdAt: now,
            };
        }
    }

    if (!buyNow && rivalProxy) {
        const rivalMax = rivalProxy.maxAmount;
        const incomingMax = maxAutoBidAmount ?? amount;

        if (rivalMax >= incomingMax) {
            // Earlier proxy bidder defends at min(rivalMax, incomingMax + increment)
            const counterAmount = Math.min(rivalMax, roundCurrency(incomingMax + increment));
            if (counterAmount > amount) {
                const counterSeq = baseSeq + 1;
                const counterEntry: IPendingBidEntry = {
                    bidId: new Types.ObjectId(),
                    seq: counterSeq,
                    bidder: rivalProxy.bidder,
                    amount: counterAmount,
                    isAutoBid: true,
                    maxAutoBidAmount: rivalMax,
                    timestamp: new Date(now.getTime() + 1),
                };
                entries.push(counterEntry);
                finalPrice = counterAmount;
                finalTotalBids = counterSeq;
                finalWinnerId = rivalProxy.bidder;
                finalWinningBidSeq = counterSeq;
                wasOutbid = true;
                nextActiveProxy = {
                    bidder: rivalProxy.bidder,
                    maxAmount: rivalMax,
                    seq: counterSeq,
                    createdAt: rivalProxy.createdAt,
                };
            }
        } else {
            // Incoming bidder's proxy ceiling beats rival -> auto-jump past rivalMax
            const jumpAmount = Math.min(incomingMax, roundCurrency(rivalMax + increment));
            if (jumpAmount > amount) {
                const jumpSeq = baseSeq + 1;
                const jumpEntry: IPendingBidEntry = {
                    bidId: new Types.ObjectId(),
                    seq: jumpSeq,
                    bidder: bidderObjectId,
                    amount: jumpAmount,
                    isAutoBid: true,
                    maxAutoBidAmount: incomingMax,
                    timestamp: new Date(now.getTime() + 1),
                };
                entries.push(jumpEntry);
                finalPrice = jumpAmount;
                finalTotalBids = jumpSeq;
                finalWinnerId = bidderObjectId;
                finalWinningBidSeq = jumpSeq;
                rivalOutbidId = rivalProxy.bidder.toString();
                nextActiveProxy = {
                    bidder: bidderObjectId,
                    maxAmount: incomingMax,
                    seq: jumpSeq,
                    createdAt: now,
                };
            }
        }
    }

    return {
        expectedStatus,
        expectedRevision: currentRevision,
        nextRevision: currentRevision + 1,
        finalPrice,
        finalTotalBids,
        finalWinnerId,
        finalWinningBidSeq,
        finalStatus: buyNow ? 'sold' : 'active',
        finalEndTime,
        extended: shouldExtend,
        wasOutbid,
        nextActiveProxy,
        previousWinnerId: auction.winner?.toString(),
        rivalOutbidId,
        entries,
        placedEntry,
        auctionTitle: auction.title,
        sellerId: auction.seller.toString(),
    };
}

export async function placeServerAuthoritativeBid(
    input: PlaceBidInput,
    options?: PlaceBidOptions
): Promise<PlaceBidResult> {
    const { auctionId, bidderId, bidderUsername, buyNow = false, ipAddress = 'unknown' } = input;
    const bidderObjectId = new Types.ObjectId(bidderId);
    const useTx = await supportsMongoTransactions();

    let lastConflictFailure: PlaceBidFailure | null = null;

    for (let attempt = 0; attempt < MAX_CONFLICT_RETRIES; attempt++) {
        const now = new Date();
        let committed: ComputedTransition | null = null;

        if (useTx) {
            const session = await mongoose.startSession();
            try {
                await session.withTransaction(
                    async () => {
                        const auction = await Auction.findById(auctionId)
                            .select('+activeProxy +pendingBids')
                            .session(session);
                        if (!auction) {
                            throw new BidValidationAbort({
                                ok: false,
                                status: 404,
                                error: 'Auction not found',
                            });
                        }

                        const rivalLegacyBid = await Bid.findOne({
                            auction: auction._id,
                            bidder: { $ne: bidderObjectId },
                            maxAutoBidAmount: { $exists: true, $gt: 0 },
                        })
                            .sort({ maxAutoBidAmount: -1, createdAt: 1 })
                            .select('bidder maxAutoBidAmount createdAt')
                            .session(session)
                            .lean();

                        const plan = computeBidTransition({
                            auction,
                            rivalLegacyBid,
                            bidderObjectId,
                            bidderId,
                            inputAmount: input.amount,
                            maxAutoBidAmount: input.maxAutoBidAmount,
                            buyNow,
                            ipAddress,
                            now,
                        });

                        if ('ok' in plan && !plan.ok) {
                            throw new BidValidationAbort(plan);
                        }

                        const transition = plan as ComputedTransition;
                        const filter: Record<string, unknown> = {
                            _id: auction._id,
                            status: transition.expectedStatus,
                            endTime: { $gt: now },
                            seller: { $ne: bidderObjectId },
                            ...revisionMatchFilter(transition.expectedRevision),
                        };

                        const setDoc: Record<string, unknown> = {
                            currentPrice: transition.finalPrice,
                            totalBids: transition.finalTotalBids,
                            winner: transition.finalWinnerId,
                            winningBidSeq: transition.finalWinningBidSeq,
                            status: transition.finalStatus,
                            endTime: transition.finalEndTime,
                            revision: transition.nextRevision,
                            pendingBids: [],
                        };
                        const unsetDoc: Record<string, unknown> = {};
                        if (transition.nextActiveProxy) {
                            setDoc.activeProxy = transition.nextActiveProxy;
                        } else if (buyNow) {
                            unsetDoc.activeProxy = '';
                        }

                        const updateOp: Record<string, unknown> = { $set: setDoc };
                        if (Object.keys(unsetDoc).length > 0) updateOp.$unset = unsetDoc;

                        const locked = await Auction.findOneAndUpdate(filter, updateOp, {
                            new: true,
                            session,
                        });

                        if (!locked) {
                            throw new RevisionConflictError();
                        }

                        // Atomically demote all prior winning bids and insert new bid(s) in the SAME transaction
                        await Bid.updateMany(
                            { auction: auction._id, isWinning: true },
                            { $set: { isWinning: false } },
                            { session }
                        );

                        const bidDocs = transition.entries.map((entry) => ({
                            _id: entry.bidId,
                            auction: auction._id,
                            bidder: entry.bidder,
                            amount: entry.amount,
                            seq: entry.seq,
                            isAutoBid: entry.isAutoBid,
                            maxAutoBidAmount: entry.maxAutoBidAmount,
                            timestamp: entry.timestamp,
                            isWinning: entry.seq === transition.finalWinningBidSeq,
                            ipAddress: entry.ipAddress,
                        }));

                        await Bid.insertMany(bidDocs, { session });

                        if (buyNow) {
                            await User.updateOne(
                                { _id: bidderObjectId },
                                { $inc: { totalAuctionsWon: 1 } },
                                { session }
                            );
                        }

                        if (options?.__injectBeforeCommit) {
                            await options.__injectBeforeCommit();
                        }

                        committed = transition;
                    },
                    {
                        readConcern: { level: 'snapshot' },
                        writeConcern: { w: 'majority' },
                    }
                );
            } catch (err) {
                if (err instanceof BidValidationAbort) {
                    return err.result;
                }
                if (err instanceof RevisionConflictError || isRetryableMongoConflict(err)) {
                    // Brief jitter before retrying against fresh committed state
                    await new Promise((r) => setTimeout(r, 15 + attempt * 10));
                    continue;
                }
                throw err;
            } finally {
                await session.endSession();
            }
        } else {
            // Standalone MongoDB path: single-document authoritative Auction CAS + durable pendingBids journal + idempotent reconciliation
            await reconcilePendingBids(auctionId);

            const auction = await Auction.findById(auctionId).select('+activeProxy +pendingBids');
            if (!auction) {
                return { ok: false, status: 404, error: 'Auction not found' };
            }

            const rivalLegacyBid = await Bid.findOne({
                auction: auction._id,
                bidder: { $ne: bidderObjectId },
                maxAutoBidAmount: { $exists: true, $gt: 0 },
            })
                .sort({ maxAutoBidAmount: -1, createdAt: 1 })
                .select('bidder maxAutoBidAmount createdAt')
                .lean();

            const plan = computeBidTransition({
                auction,
                rivalLegacyBid,
                bidderObjectId,
                bidderId,
                inputAmount: input.amount,
                maxAutoBidAmount: input.maxAutoBidAmount,
                buyNow,
                ipAddress,
                now,
            });

            if ('ok' in plan && !plan.ok) {
                return plan;
            }

            const transition = plan as ComputedTransition;
            const filter: Record<string, unknown> = {
                _id: auction._id,
                status: transition.expectedStatus,
                endTime: { $gt: now },
                seller: { $ne: bidderObjectId },
                ...revisionMatchFilter(transition.expectedRevision),
            };

            const setDoc: Record<string, unknown> = {
                currentPrice: transition.finalPrice,
                totalBids: transition.finalTotalBids,
                winner: transition.finalWinnerId,
                winningBidSeq: transition.finalWinningBidSeq,
                status: transition.finalStatus,
                endTime: transition.finalEndTime,
                revision: transition.nextRevision,
            };
            const updateOp: Record<string, unknown> = {
                $set: setDoc,
                $push: { pendingBids: { $each: transition.entries } },
            };
            if (transition.nextActiveProxy) {
                setDoc.activeProxy = transition.nextActiveProxy;
            } else if (buyNow) {
                updateOp.$unset = { activeProxy: '' };
            }

            const locked = await Auction.findOneAndUpdate(filter, updateOp, { new: true });
            if (!locked) {
                lastConflictFailure = {
                    ok: false,
                    status: 409,
                    error: 'Another bid was placed just before yours.',
                };
                await new Promise((r) => setTimeout(r, 10 + attempt * 10));
                continue;
            }

            committed = transition;

            if (!options?.__failStandaloneMaterialize) {
                await reconcilePendingBids(auction._id);
            }

            if (buyNow) {
                await User.updateOne({ _id: bidderObjectId }, { $inc: { totalAuctionsWon: 1 } }).catch(() => {});
            }
        }

        if (!committed) {
            continue;
        }

        // Post-commit side effects (notifications + ordered broadcast with monotonic revision)
        const finalTx: ComputedTransition = committed;

        let finalWinnerName = bidderUsername;
        if (finalTx.finalWinnerId.toString() !== bidderId) {
            const rivalUser = await User.findById(finalTx.finalWinnerId).select('username').lean();
            finalWinnerName = rivalUser?.username || 'Auto-Bidder';
        }

        if (finalTx.previousWinnerId && finalTx.previousWinnerId !== bidderId) {
            notifyOutbid(finalTx.previousWinnerId, auctionId, finalTx.auctionTitle, input.amount).catch(() => {});
        }
        if (finalTx.wasOutbid) {
            notifyOutbid(bidderId, auctionId, finalTx.auctionTitle, finalTx.finalPrice).catch(() => {});
        }
        if (finalTx.rivalOutbidId && finalTx.rivalOutbidId !== finalTx.previousWinnerId) {
            notifyOutbid(finalTx.rivalOutbidId, auctionId, finalTx.auctionTitle, finalTx.finalPrice).catch(() => {});
        }
        if (buyNow) {
            notifyAuctionWon(bidderId, auctionId, finalTx.auctionTitle, finalTx.finalPrice).catch(() => {});
            notifyAuctionEnded(finalTx.sellerId, auctionId, finalTx.auctionTitle, true, finalTx.finalPrice).catch(
                () => {}
            );
        }

        broadcastBidUpdate({
            auctionId,
            bid: {
                amount: finalTx.finalPrice,
                bidder: finalWinnerName,
                timestamp: new Date().toISOString(),
                totalBids: finalTx.finalTotalBids,
                endTime: finalTx.finalEndTime.toISOString(),
                status: finalTx.finalStatus,
                revision: finalTx.nextRevision,
            },
        }).catch(() => {});

        const clientBid = sanitizeBidForClient({
            _id: finalTx.placedEntry.bidId.toString(),
            auction: auctionId,
            bidder: bidderId,
            amount: finalTx.placedEntry.amount,
            seq: finalTx.placedEntry.seq,
            isAutoBid: finalTx.placedEntry.isAutoBid,
            timestamp: finalTx.placedEntry.timestamp,
            isWinning: finalTx.placedEntry.seq === finalTx.finalWinningBidSeq,
        });

        return {
            ok: true,
            status: 201,
            message: buyNow
                ? 'Item purchased via Buy Now!'
                : finalTx.wasOutbid
                  ? 'Bid placed, but another bidder has a higher automatic ceiling.'
                  : finalTx.extended
                    ? 'Bid placed! Auction time extended by 2 minutes (anti-sniping).'
                    : 'Bid placed successfully',
            bid: clientBid,
            currentPrice: finalTx.finalPrice,
            totalBids: finalTx.finalTotalBids,
            outbid: finalTx.wasOutbid,
            auctionStatus: finalTx.finalStatus,
            endTime: finalTx.finalEndTime,
            extended: finalTx.extended,
            winnerId: finalTx.finalWinnerId.toString(),
            revision: finalTx.nextRevision,
        };
    }

    // Exhausted retries — return fresh 409 Conflict
    const latest = await Auction.findById(auctionId).select(
        'status endTime startingPrice currentPrice bidIncrement totalBids'
    );
    if (!latest || latest.status !== 'active' || new Date() >= latest.endTime) {
        return { ok: false, status: 409, error: 'Auction is no longer accepting bids' };
    }
    const latestMin = getMinimumBid(latest);
    return (
        lastConflictFailure || {
            ok: false,
            status: 409,
            error: `Another bid was placed just before yours. Minimum bid is now $${latestMin.toFixed(2)}.`,
            currentPrice: latest.currentPrice,
            minimumBid: latestMin,
        }
    );
}

export function sanitizeBidForClient(bid: Record<string, unknown>): Record<string, unknown> {
    const clean = { ...bid };
    delete clean.ipAddress;
    delete clean.maxAutoBidAmount;
    return clean;
}
