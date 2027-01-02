import mongoose, { Types } from 'mongoose';
import Auction, { IActiveProxy, IAuction } from '@/lib/db/Auction';
import Bid from '@/lib/db/Bid';
import User from '@/lib/db/User';
import { requireMongoTransactions, TransactionsUnavailableError } from '@/lib/db/database';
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

interface BidEntryToInsert {
    bidId: Types.ObjectId;
    seq: number;
    bidder: Types.ObjectId;
    amount: number;
    isAutoBid: boolean;
    maxAutoBidAmount?: number;
    timestamp: Date;
    ipAddress?: string;
}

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
    const e = err as { code?: number; codeName?: string; errorLabels?: string[] };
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
    clearActiveProxy: boolean;
    previousWinnerId?: string;
    rivalOutbidId?: string;
    entries: BidEntryToInsert[];
    placedEntry: BidEntryToInsert;
    auctionTitle: string;
    sellerId: string;
}

function computeBidTransition(params: {
    auction: IAuction;
    currentWinningLegacyBid?: { bidder: Types.ObjectId; maxAutoBidAmount?: number; createdAt?: Date } | null;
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
        currentWinningLegacyBid,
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
        if (auction.reservePrice && auction.buyNowPrice < auction.reservePrice) {
            return {
                ok: false,
                status: 400,
                error: "Buy Now price does not satisfy this auction's reserve price",
            };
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

    const placedEntry: BidEntryToInsert = {
        bidId: new Types.ObjectId(),
        seq: baseSeq,
        bidder: bidderObjectId,
        amount,
        isAutoBid: false,
        maxAutoBidAmount: buyNow ? undefined : maxAutoBidAmount,
        timestamp: now,
        ipAddress,
    };

    const entries: BidEntryToInsert[] = [placedEntry];
    let finalPrice = amount;
    let finalTotalBids = baseSeq;
    let finalWinnerId = bidderObjectId;
    let finalWinningBidSeq = baseSeq;
    let wasOutbid = false;
    let rivalOutbidId: string | undefined;

    const currentWinnerId = auction.winner?.toString();
    const isSelfRebid = Boolean(currentWinnerId && currentWinnerId === bidderId);

    // Only the CURRENT winning bidder can hold an active defending proxy ceiling.
    // Never scan defeated/historical Bid rows, preventing legacy ceiling resurrection.
    let currentHolderProxy: IActiveProxy | null = null;
    if (!buyNow && currentWinnerId) {
        if (auction.activeProxy && auction.activeProxy.bidder.toString() === currentWinnerId) {
            currentHolderProxy = {
                bidder: auction.activeProxy.bidder,
                maxAmount: roundCurrency(auction.activeProxy.maxAmount),
                seq: auction.activeProxy.seq,
                createdAt: auction.activeProxy.createdAt,
            };
        } else if (
            !auction.activeProxy &&
            currentWinningLegacyBid &&
            currentWinningLegacyBid.bidder.toString() === currentWinnerId &&
            typeof currentWinningLegacyBid.maxAutoBidAmount === 'number' &&
            currentWinningLegacyBid.maxAutoBidAmount > 0
        ) {
            currentHolderProxy = {
                bidder: currentWinningLegacyBid.bidder,
                maxAmount: roundCurrency(currentWinningLegacyBid.maxAutoBidAmount),
                seq: Math.max(1, auction.winningBidSeq || auction.totalBids || 1),
                createdAt: currentWinningLegacyBid.createdAt || now,
            };
        }
    }

    let nextActiveProxy: IActiveProxy | undefined;
    let clearActiveProxy = false;

    if (buyNow) {
        nextActiveProxy = undefined;
        clearActiveProxy = true;
    } else if (isSelfRebid) {
        // Current winner raising their own bid: never counter-bid against self.
        if (maxAutoBidAmount !== undefined) {
            nextActiveProxy = {
                bidder: bidderObjectId,
                maxAmount: maxAutoBidAmount,
                seq: baseSeq,
                createdAt: now,
            };
        } else if (currentHolderProxy && currentHolderProxy.maxAmount > amount) {
            nextActiveProxy = currentHolderProxy;
        } else {
            nextActiveProxy = undefined;
            clearActiveProxy = true;
        }
    } else {
        // Challenging bidder vs current winner's active proxy (if any)
        const rivalProxy =
            currentHolderProxy && currentHolderProxy.maxAmount >= amount
                ? currentHolderProxy
                : null;

        if (rivalProxy) {
            const rivalMax = rivalProxy.maxAmount;
            const incomingMax = maxAutoBidAmount ?? amount;

            if (rivalMax >= incomingMax) {
                // Earlier proxy holder wins ties (rivalMax === amount or rivalMax === incomingMax)
                const counterAmount =
                    rivalMax === amount
                        ? rivalMax
                        : Math.min(rivalMax, roundCurrency(incomingMax + increment));
                const counterSeq = baseSeq + 1;

                entries.push({
                    bidId: new Types.ObjectId(),
                    seq: counterSeq,
                    bidder: rivalProxy.bidder,
                    amount: counterAmount,
                    isAutoBid: true,
                    maxAutoBidAmount: rivalMax,
                    timestamp: new Date(now.getTime() + 1),
                });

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
            } else {
                // Challenger's ceiling strictly exceeds rival's ceiling -> auto-jump past rivalMax
                const jumpAmount = Math.min(incomingMax, roundCurrency(rivalMax + increment));
                if (jumpAmount > amount) {
                    const jumpSeq = baseSeq + 1;
                    entries.push({
                        bidId: new Types.ObjectId(),
                        seq: jumpSeq,
                        bidder: bidderObjectId,
                        amount: jumpAmount,
                        isAutoBid: true,
                        maxAutoBidAmount: incomingMax,
                        timestamp: new Date(now.getTime() + 1),
                    });
                    finalPrice = jumpAmount;
                    finalTotalBids = jumpSeq;
                    finalWinnerId = bidderObjectId;
                    finalWinningBidSeq = jumpSeq;
                }
                rivalOutbidId = rivalProxy.bidder.toString();
                nextActiveProxy = {
                    bidder: bidderObjectId,
                    maxAmount: incomingMax,
                    seq: finalWinningBidSeq,
                    createdAt: now,
                };
            }
        } else {
            // Challenger strictly exceeded any existing rival ceiling (or no rival ceiling existed)
            if (maxAutoBidAmount !== undefined) {
                nextActiveProxy = {
                    bidder: bidderObjectId,
                    maxAmount: maxAutoBidAmount,
                    seq: baseSeq,
                    createdAt: now,
                };
            } else {
                nextActiveProxy = undefined;
                clearActiveProxy = true;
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
        clearActiveProxy,
        previousWinnerId: currentWinnerId,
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
    try {
        await requireMongoTransactions();
    } catch (err) {
        if (err instanceof TransactionsUnavailableError) {
            return { ok: false, status: err.httpStatus, error: err.message };
        }
        throw err;
    }

    const { auctionId, bidderId, bidderUsername, buyNow = false, ipAddress = 'unknown' } = input;
    const bidderObjectId = new Types.ObjectId(bidderId);

    for (let attempt = 0; attempt < MAX_CONFLICT_RETRIES; attempt++) {
        const now = new Date();
        let committed: ComputedTransition | null = null;
        const session = await mongoose.startSession();

        try {
            await session.withTransaction(
                async () => {
                    const auction = await Auction.findById(auctionId)
                        .select('+activeProxy')
                        .session(session);
                    if (!auction) {
                        throw new BidValidationAbort({
                            ok: false,
                            status: 404,
                            error: 'Auction not found',
                        });
                    }

                    // Only inspect the current winning Bid if activeProxy is absent (legacy pre-PR lot)
                    let currentWinningLegacyBid: {
                        bidder: Types.ObjectId;
                        maxAutoBidAmount?: number;
                        createdAt?: Date;
                    } | null = null;
                    if (!auction.activeProxy && auction.winner) {
                        currentWinningLegacyBid = await Bid.findOne({
                            auction: auction._id,
                            bidder: auction.winner,
                            isWinning: true,
                        })
                            .select('bidder maxAutoBidAmount createdAt')
                            .session(session)
                            .lean();
                    }

                    const plan = computeBidTransition({
                        auction,
                        currentWinningLegacyBid,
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
                    };
                    const unsetDoc: Record<string, unknown> = {};
                    if (transition.nextActiveProxy) {
                        setDoc.activeProxy = transition.nextActiveProxy;
                    } else if (transition.clearActiveProxy) {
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
                await new Promise((r) => setTimeout(r, 15 + attempt * 10));
                continue;
            }
            throw err;
        } finally {
            await session.endSession();
        }

        if (!committed) {
            continue;
        }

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

    const latest = await Auction.findById(auctionId).select(
        'status endTime startingPrice currentPrice bidIncrement totalBids'
    );
    if (!latest || latest.status !== 'active' || new Date() >= latest.endTime) {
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

export function sanitizeBidForClient(bid: Record<string, unknown>): Record<string, unknown> {
    const clean = { ...bid };
    delete clean.ipAddress;
    delete clean.maxAutoBidAmount;
    return clean;
}
