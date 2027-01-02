import mongoose from 'mongoose';
import Auction from '@/lib/db/Auction';
import Bid from '@/lib/db/Bid';
import User from '@/lib/db/User';
import { supportsMongoTransactions } from '@/lib/db/database';
import { reconcilePendingBids, revisionMatchFilter } from '@/lib/services/bidEngine';
import { notifyAuctionEnded, notifyAuctionWon } from '@/lib/services/notificationService';

let lastSyncTimestamp = 0;
let activeSyncPromise: Promise<void> | null = null;
const SYNC_THROTTLE_MS = 15_000;

export interface SettleAuctionOutcome {
    settled: boolean;
    outcome: 'sold' | 'ended' | 'skipped';
    winnerId?: string;
    finalPrice?: number;
}

/**
 * Atomically settles a single expired auction.
 * Re-verifies endTime <= now and monotonic revision inside the atomic filter (and ACID transaction
 * on replica sets) so a concurrent anti-snipe extension or competing settler can never prematurely
 * close a lot, pick a stale top bid, double-count wins, or leave a stale winner when reserve is unmet.
 */
export async function settleAuctionById(
    auctionId: string,
    options?: {
        now?: Date;
        /** Test-only hook invoked after snapshot read and before atomic settle commit */
        __beforeAtomicSettle?: () => Promise<void> | void;
    }
): Promise<SettleAuctionOutcome> {
    await reconcilePendingBids(auctionId);

    const useTx = await supportsMongoTransactions();

    let settledPayload: {
        sold: boolean;
        title: string;
        sellerId: string;
        winnerId?: string;
        finalPrice?: number;
    } | null = null;

    if (useTx) {
        const session = await mongoose.startSession();
        try {
            await session.withTransaction(
                async () => {
                    const settleNow = options?.now ?? new Date();
                    const auction = await Auction.findById(auctionId)
                        .select('_id title seller currentPrice reservePrice totalBids winner endTime status revision')
                        .session(session);

                    if (
                        !auction ||
                        (auction.status !== 'active' && auction.status !== 'scheduled') ||
                        auction.endTime > settleNow
                    ) {
                        return;
                    }

                    const topBid = await Bid.findOne({ auction: auction._id })
                        .sort({ amount: -1, seq: -1, createdAt: 1 })
                        .select('_id bidder amount')
                        .session(session);

                    if (options?.__beforeAtomicSettle) {
                        await options.__beforeAtomicSettle();
                    }

                    const commitNow = options?.now ?? new Date();
                    const currentRevision = auction.revision ?? 0;
                    const hasValidBid = Boolean(topBid);
                    const reserveMet =
                        !auction.reservePrice ||
                        (hasValidBid && topBid ? topBid.amount >= auction.reservePrice : false);

                    const atomicFilter: Record<string, unknown> = {
                        _id: auction._id,
                        status: { $in: ['active', 'scheduled'] },
                        endTime: { $lte: commitNow },
                        ...revisionMatchFilter(currentRevision),
                    };

                    if (hasValidBid && topBid && reserveMet) {
                        const updated = await Auction.findOneAndUpdate(
                            atomicFilter,
                            {
                                $set: {
                                    status: 'sold',
                                    winner: topBid.bidder,
                                    currentPrice: topBid.amount,
                                    totalBids: Math.max(auction.totalBids || 0, 1),
                                    revision: currentRevision + 1,
                                },
                                $unset: { activeProxy: '' },
                            },
                            { new: true, session }
                        );

                        if (!updated) {
                            return;
                        }

                        await Bid.updateMany(
                            { auction: auction._id, isWinning: true, _id: { $ne: topBid._id } },
                            { $set: { isWinning: false } },
                            { session }
                        );
                        await Bid.updateOne(
                            { _id: topBid._id },
                            { $set: { isWinning: true } },
                            { session }
                        );
                        await User.updateOne(
                            { _id: topBid.bidder },
                            { $inc: { totalAuctionsWon: 1 } },
                            { session }
                        );

                        settledPayload = {
                            sold: true,
                            title: auction.title,
                            sellerId: auction.seller.toString(),
                            winnerId: topBid.bidder.toString(),
                            finalPrice: topBid.amount,
                        };
                    } else {
                        const updated = await Auction.findOneAndUpdate(
                            atomicFilter,
                            {
                                $set: {
                                    status: 'ended',
                                    revision: currentRevision + 1,
                                },
                                $unset: {
                                    winner: '',
                                    activeProxy: '',
                                },
                            },
                            { new: true, session }
                        );

                        if (!updated) {
                            return;
                        }

                        await Bid.updateMany(
                            { auction: auction._id, isWinning: true },
                            { $set: { isWinning: false } },
                            { session }
                        );

                        settledPayload = {
                            sold: false,
                            title: auction.title,
                            sellerId: auction.seller.toString(),
                        };
                    }
                },
                {
                    readConcern: { level: 'snapshot' },
                    writeConcern: { w: 'majority' },
                }
            );
        } catch (err) {
            const e = err as { code?: number; codeName?: string; errorLabels?: string[] };
            // Concurrent bid or settler won the write conflict -> skip safely
            if (
                e?.code === 112 ||
                e?.codeName === 'WriteConflict' ||
                (Array.isArray(e?.errorLabels) && e.errorLabels.includes('TransientTransactionError'))
            ) {
                return { settled: false, outcome: 'skipped' };
            }
            throw err;
        } finally {
            await session.endSession();
        }
    } else {
        const settleNow = options?.now ?? new Date();
        const auction = await Auction.findById(auctionId).select(
            '_id title seller currentPrice reservePrice totalBids winner endTime status revision'
        );

        if (
            !auction ||
            (auction.status !== 'active' && auction.status !== 'scheduled') ||
            auction.endTime > settleNow
        ) {
            return { settled: false, outcome: 'skipped' };
        }

        const topBid = await Bid.findOne({ auction: auction._id })
            .sort({ amount: -1, seq: -1, createdAt: 1 })
            .select('_id bidder amount');

        if (options?.__beforeAtomicSettle) {
            await options.__beforeAtomicSettle();
        }

        const commitNow = options?.now ?? new Date();
        const currentRevision = auction.revision ?? 0;
        const hasValidBid = Boolean(topBid);
        const reserveMet =
            !auction.reservePrice ||
            (hasValidBid && topBid ? topBid.amount >= auction.reservePrice : false);

        const atomicFilter: Record<string, unknown> = {
            _id: auction._id,
            status: { $in: ['active', 'scheduled'] },
            endTime: { $lte: commitNow },
            ...revisionMatchFilter(currentRevision),
        };

        if (hasValidBid && topBid && reserveMet) {
            const updated = await Auction.findOneAndUpdate(
                atomicFilter,
                {
                    $set: {
                        status: 'sold',
                        winner: topBid.bidder,
                        currentPrice: topBid.amount,
                        totalBids: Math.max(auction.totalBids || 0, 1),
                        revision: currentRevision + 1,
                    },
                    $unset: { activeProxy: '' },
                },
                { new: true }
            );

            if (!updated) {
                return { settled: false, outcome: 'skipped' };
            }

            await Bid.updateMany(
                { auction: auction._id, isWinning: true, _id: { $ne: topBid._id } },
                { $set: { isWinning: false } }
            );
            await Bid.updateOne({ _id: topBid._id }, { $set: { isWinning: true } });
            await User.updateOne({ _id: topBid.bidder }, { $inc: { totalAuctionsWon: 1 } }).catch(() => {});

            settledPayload = {
                sold: true,
                title: auction.title,
                sellerId: auction.seller.toString(),
                winnerId: topBid.bidder.toString(),
                finalPrice: topBid.amount,
            };
        } else {
            const updated = await Auction.findOneAndUpdate(
                atomicFilter,
                {
                    $set: {
                        status: 'ended',
                        revision: currentRevision + 1,
                    },
                    $unset: {
                        winner: '',
                        activeProxy: '',
                    },
                },
                { new: true }
            );

            if (!updated) {
                return { settled: false, outcome: 'skipped' };
            }

            await Bid.updateMany(
                { auction: auction._id, isWinning: true },
                { $set: { isWinning: false } }
            );

            settledPayload = {
                sold: false,
                title: auction.title,
                sellerId: auction.seller.toString(),
            };
        }
    }

    if (!settledPayload) {
        return { settled: false, outcome: 'skipped' };
    }

    const done: {
        sold: boolean;
        title: string;
        sellerId: string;
        winnerId?: string;
        finalPrice?: number;
    } = settledPayload;

    if (done.sold && done.winnerId && done.finalPrice !== undefined) {
        notifyAuctionWon(done.winnerId, auctionId, done.title, done.finalPrice).catch(() => {});
        notifyAuctionEnded(done.sellerId, auctionId, done.title, true, done.finalPrice).catch(() => {});
        return {
            settled: true,
            outcome: 'sold',
            winnerId: done.winnerId,
            finalPrice: done.finalPrice,
        };
    }

    notifyAuctionEnded(done.sellerId, auctionId, done.title, false).catch(() => {});
    return { settled: true, outcome: 'ended' };
}

/**
 * Transitions scheduled auctions to active and settles ended active auctions.
 * Safe to call from both the standalone WebSocket worker and serverless Next.js routes.
 */
export async function updateAuctionStatuses(options?: { force?: boolean; sellerId?: string }) {
    const now = Date.now();
    if (!options?.force && !options?.sellerId && now - lastSyncTimestamp < SYNC_THROTTLE_MS) {
        return;
    }

    if (!options?.sellerId && activeSyncPromise) {
        return activeSyncPromise;
    }

    const run = async () => {
        const currentDate = new Date();
        try {
            const sellerFilter = options?.sellerId ? { seller: options.sellerId } : {};

            // 1. Activate scheduled auctions whose start time has arrived
            await Auction.updateMany(
                {
                    ...sellerFilter,
                    status: 'scheduled',
                    startTime: { $lte: currentDate },
                    endTime: { $gt: currentDate },
                },
                { $set: { status: 'active' } }
            );

            // 2. Find expired active (or skipped scheduled) auctions to settle accurately
            const expiredAuctions = await Auction.find({
                ...sellerFilter,
                status: { $in: ['active', 'scheduled'] },
                endTime: { $lte: currentDate },
            })
                .select('_id')
                .limit(100)
                .lean();

            for (const auction of expiredAuctions) {
                await settleAuctionById(auction._id.toString());
            }

            if (!options?.sellerId) {
                lastSyncTimestamp = Date.now();
            }
        } catch (error) {
            console.error('Error updating auction statuses:', error);
        } finally {
            if (!options?.sellerId) {
                activeSyncPromise = null;
            }
        }
    };

    if (!options?.sellerId) {
        activeSyncPromise = run();
        return activeSyncPromise;
    }

    return run();
}
