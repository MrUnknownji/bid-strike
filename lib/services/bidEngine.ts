import Auction, { IAuction } from '@/lib/db/Auction';
import Bid from '@/lib/db/Bid';
import User from '@/lib/db/User';
import { notifyAuctionEnded, notifyAuctionWon, notifyOutbid } from '@/lib/services/notificationService';
import { broadcastBidUpdate } from '@/lib/services/socketBroadcast';

const ANTI_SNIPE_WINDOW_MS = 2 * 60 * 1000; // 2 minutes
const ANTI_SNIPE_EXTENSION_MS = 2 * 60 * 1000; // +2 minutes

export interface PlaceBidInput {
    auctionId: string;
    bidderId: string;
    bidderUsername: string;
    amount: number;
    maxAutoBidAmount?: number;
    buyNow?: boolean;
    ipAddress?: string;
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
}

export interface PlaceBidFailure {
    ok: false;
    status: number;
    error: string;
    currentPrice?: number;
    minimumBid?: number;
}

export type PlaceBidResult = PlaceBidSuccess | PlaceBidFailure;

function roundCurrency(value: number): number {
    return Math.round(value * 100) / 100;
}

export function getMinimumBid(auction: Pick<IAuction, 'startingPrice' | 'currentPrice' | 'bidIncrement' | 'totalBids'>): number {
    const increment = Math.max(1, auction.bidIncrement || 1);
    if (auction.totalBids === 0) {
        return roundCurrency(auction.startingPrice);
    }
    return roundCurrency(auction.currentPrice + increment);
}

export async function placeServerAuthoritativeBid(input: PlaceBidInput): Promise<PlaceBidResult> {
    const { auctionId, bidderId, bidderUsername, buyNow = false, ipAddress = 'unknown' } = input;
    const now = new Date();

    const auction = await Auction.findById(auctionId);
    if (!auction) {
        return { ok: false, status: 404, error: 'Auction not found' };
    }

    // Auto-activate scheduled auction if start time has arrived
    if (auction.status === 'scheduled' && auction.startTime <= now && auction.endTime > now) {
        await Auction.updateOne(
            { _id: auctionId, status: 'scheduled', startTime: { $lte: now }, endTime: { $gt: now } },
            { $set: { status: 'active' } }
        );
        auction.status = 'active';
    }

    if (auction.status !== 'active') {
        return { ok: false, status: 400, error: 'Auction is not active' };
    }

    if (now >= auction.endTime) {
        return { ok: false, status: 400, error: 'Auction has ended' };
    }

    if (auction.seller.toString() === bidderId) {
        return { ok: false, status: 400, error: 'Cannot bid on your own auction' };
    }

    const amount = roundCurrency(buyNow && auction.buyNowPrice ? auction.buyNowPrice : input.amount);
    const maxAutoBidAmount =
        input.maxAutoBidAmount !== undefined ? roundCurrency(input.maxAutoBidAmount) : undefined;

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
            status: 400,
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

    const shouldExtend =
        !buyNow &&
        Boolean(auction.autoExtend) &&
        auction.endTime.getTime() - now.getTime() <= ANTI_SNIPE_WINDOW_MS;

    const newEndTime = shouldExtend
        ? new Date(now.getTime() + ANTI_SNIPE_EXTENSION_MS)
        : auction.endTime;

    const increment = Math.max(1, auction.bidIncrement || 1);

    // Atomic conditional guard prevents concurrent lost updates and price regressions
    const priceGuard: Record<string, unknown> = buyNow
        ? { currentPrice: { $lt: amount } }
        : {
              $or: [
                  { totalBids: 0, startingPrice: { $lte: amount } },
                  {
                      totalBids: { $gt: 0 },
                      currentPrice: { $lte: roundCurrency(amount - increment) },
                  },
              ],
          };

    const atomicFilter: Record<string, unknown> = {
        _id: auctionId,
        status: 'active',
        endTime: { $gt: now },
        seller: { $ne: bidderId },
        ...priceGuard,
    };

    const atomicUpdate: Record<string, unknown> = {
        $set: {
            currentPrice: amount,
            winner: bidderId,
            ...(buyNow ? { status: 'sold' } : {}),
            ...(shouldExtend ? { endTime: newEndTime } : {}),
        },
        $inc: { totalBids: 1 },
    };

    const lockedAuction = await Auction.findOneAndUpdate(atomicFilter, atomicUpdate, {
        new: true,
    });

    if (!lockedAuction) {
        const latest = await Auction.findById(auctionId).select(
            'status endTime startingPrice currentPrice bidIncrement totalBids'
        );
        if (!latest || latest.status !== 'active' || now >= latest.endTime) {
            return { ok: false, status: 409, error: 'Auction is no longer accepting bids' };
        }
        const latestMin = getMinimumBid(latest);
        return {
            ok: false,
            status: 409,
            error: `Another bid was placed just before yours. Minimum bid is now $${latestMin.toFixed(2)}.`,
            currentPrice: latest.currentPrice,
            minimumBid: latestMin,
        };
    }

    // Demote previous winning bid atomically
    const previousWinner = await Bid.findOneAndUpdate(
        { auction: auctionId, isWinning: true },
        { isWinning: false },
        { sort: { amount: -1 } }
    );
    const previousBidderId = previousWinner?.bidder?.toString();

    const placedBid = await Bid.create({
        auction: auctionId,
        bidder: bidderId,
        amount,
        isAutoBid: false,
        maxAutoBidAmount: buyNow ? undefined : maxAutoBidAmount,
        isWinning: true,
        ipAddress,
    });

    if (previousBidderId && previousBidderId !== bidderId) {
        notifyOutbid(previousBidderId, auctionId, lockedAuction.title, amount).catch(() => {});
    }

    if (buyNow) {
        await User.findByIdAndUpdate(bidderId, { $inc: { totalAuctionsWon: 1 } }).catch(() => {});
        notifyAuctionWon(bidderId, auctionId, lockedAuction.title, amount).catch(() => {});
        notifyAuctionEnded(
            lockedAuction.seller.toString(),
            auctionId,
            lockedAuction.title,
            true,
            amount
        ).catch(() => {});

        broadcastBidUpdate({
            auctionId,
            bid: {
                amount,
                bidder: bidderUsername,
                timestamp: new Date().toISOString(),
                totalBids: lockedAuction.totalBids,
                endTime: lockedAuction.endTime.toISOString(),
                status: 'sold',
            },
        }).catch(() => {});

        return {
            ok: true,
            status: 201,
            message: 'Item purchased via Buy Now!',
            bid: sanitizeBidForClient((placedBid.toObject ? placedBid.toObject() : placedBid) as unknown as Record<string, unknown>),
            currentPrice: lockedAuction.currentPrice,
            totalBids: lockedAuction.totalBids,
            outbid: false,
            auctionStatus: 'sold',
            endTime: lockedAuction.endTime,
            extended: false,
            winnerId: bidderId,
        };
    }

    // Resolve competing proxy auto-bids deterministically
    const competingAutoBids = await Bid.find({
        auction: auctionId,
        bidder: { $ne: bidderId },
        maxAutoBidAmount: { $exists: true, $gt: amount },
    })
        .sort({ maxAutoBidAmount: -1, createdAt: 1 })
        .limit(1);

    let finalPrice = lockedAuction.currentPrice;
    let finalTotalBids = lockedAuction.totalBids;
    let finalWinnerId = bidderId;
    let finalWinnerName = bidderUsername;
    let wasOutbid = false;

    if (competingAutoBids.length > 0) {
        const rival = competingAutoBids[0];
        const rivalMax = roundCurrency(rival.maxAutoBidAmount as number);
        const incomingMax = maxAutoBidAmount ?? amount;

        if (rivalMax >= incomingMax) {
            // Earlier proxy bidder defends
            const counterAmount = Math.min(
                rivalMax,
                roundCurrency(incomingMax + increment)
            );

            if (counterAmount > amount) {
                const counterLocked = await Auction.findOneAndUpdate(
                    { _id: auctionId, status: 'active', currentPrice: amount },
                    {
                        $set: { currentPrice: counterAmount, winner: rival.bidder },
                        $inc: { totalBids: 1 },
                    },
                    { new: true }
                );

                if (counterLocked) {
                    await Bid.updateMany(
                        { auction: auctionId, isWinning: true },
                        { isWinning: false }
                    );

                    await Bid.create({
                        auction: auctionId,
                        bidder: rival.bidder,
                        amount: counterAmount,
                        isAutoBid: true,
                        maxAutoBidAmount: rivalMax,
                        isWinning: true,
                    });

                    finalPrice = counterLocked.currentPrice;
                    finalTotalBids = counterLocked.totalBids;
                    finalWinnerId = rival.bidder.toString();
                    wasOutbid = true;

                    const rivalUser = await User.findById(rival.bidder).select('username').lean();
                    finalWinnerName = rivalUser?.username || 'Auto-Bidder';

                    notifyOutbid(bidderId, auctionId, lockedAuction.title, counterAmount).catch(() => {});
                }
            }
        } else {
            // Incoming bidder's proxy ceiling exceeds rival's ceiling -> jump past rival's max
            const winningAmount = Math.min(
                incomingMax,
                roundCurrency(rivalMax + increment)
            );

            if (winningAmount > amount) {
                const jumpLocked = await Auction.findOneAndUpdate(
                    { _id: auctionId, status: 'active', currentPrice: amount },
                    {
                        $set: { currentPrice: winningAmount, winner: bidderId },
                        $inc: { totalBids: 1 },
                    },
                    { new: true }
                );

                if (jumpLocked) {
                    await Bid.updateMany(
                        { auction: auctionId, isWinning: true },
                        { isWinning: false }
                    );

                    await Bid.create({
                        auction: auctionId,
                        bidder: bidderId,
                        amount: winningAmount,
                        isAutoBid: true,
                        maxAutoBidAmount: incomingMax,
                        isWinning: true,
                    });

                    finalPrice = jumpLocked.currentPrice;
                    finalTotalBids = jumpLocked.totalBids;

                    notifyOutbid(
                        rival.bidder.toString(),
                        auctionId,
                        lockedAuction.title,
                        winningAmount
                    ).catch(() => {});
                }
            }
        }
    }

    // Server-authoritative broadcast to WebSocket room (non-blocking)
    broadcastBidUpdate({
        auctionId,
        bid: {
            amount: finalPrice,
            bidder: finalWinnerName,
            timestamp: new Date().toISOString(),
            totalBids: finalTotalBids,
            endTime: lockedAuction.endTime.toISOString(),
            status: lockedAuction.status,
        },
    }).catch(() => {});

    return {
        ok: true,
        status: 201,
        message: wasOutbid
            ? 'Bid placed, but another bidder has a higher automatic ceiling.'
            : shouldExtend
              ? 'Bid placed! Auction time extended by 2 minutes (anti-sniping).'
              : 'Bid placed successfully',
        bid: sanitizeBidForClient((placedBid.toObject ? placedBid.toObject() : placedBid) as unknown as Record<string, unknown>),
        currentPrice: finalPrice,
        totalBids: finalTotalBids,
        outbid: wasOutbid,
        auctionStatus: lockedAuction.status,
        endTime: lockedAuction.endTime,
        extended: shouldExtend,
        winnerId: finalWinnerId,
    };
}

export function sanitizeBidForClient(bid: Record<string, unknown>): Record<string, unknown> {
    const clean = { ...bid };
    delete clean.ipAddress;
    delete clean.maxAutoBidAmount;
    return clean;
}
