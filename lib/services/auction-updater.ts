import Auction from '@/lib/db/Auction';
import Bid from '@/lib/db/Bid';
import User from '@/lib/db/User';
import { notifyAuctionEnded, notifyAuctionWon } from '@/lib/services/notificationService';

let lastSyncTimestamp = 0;
let activeSyncPromise: Promise<void> | null = null;
const SYNC_THROTTLE_MS = 15_000;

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
                .select('_id title seller currentPrice reservePrice totalBids winner')
                .limit(100);

            for (const auction of expiredAuctions) {
                const topBid = await Bid.findOne({ auction: auction._id })
                    .sort({ amount: -1, createdAt: 1 })
                    .select('bidder amount');

                const reserveMet =
                    !auction.reservePrice ||
                    (topBid ? topBid.amount >= auction.reservePrice : false);

                if (topBid && reserveMet) {
                    const updated = await Auction.findOneAndUpdate(
                        { _id: auction._id, status: { $in: ['active', 'scheduled'] } },
                        {
                            $set: {
                                status: 'sold',
                                winner: topBid.bidder,
                                currentPrice: topBid.amount,
                            },
                        },
                        { new: true }
                    );

                    if (updated) {
                        await User.findByIdAndUpdate(topBid.bidder, {
                            $inc: { totalAuctionsWon: 1 },
                        }).catch(() => {});

                        notifyAuctionWon(
                            topBid.bidder.toString(),
                            auction._id.toString(),
                            auction.title,
                            topBid.amount
                        ).catch(() => {});

                        notifyAuctionEnded(
                            auction.seller.toString(),
                            auction._id.toString(),
                            auction.title,
                            true,
                            topBid.amount
                        ).catch(() => {});
                    }
                } else {
                    const updated = await Auction.findOneAndUpdate(
                        { _id: auction._id, status: { $in: ['active', 'scheduled'] } },
                        { $set: { status: 'ended' } },
                        { new: true }
                    );

                    if (updated) {
                        notifyAuctionEnded(
                            auction.seller.toString(),
                            auction._id.toString(),
                            auction.title,
                            false
                        ).catch(() => {});
                    }
                }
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
