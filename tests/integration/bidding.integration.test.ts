import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { NextRequest } from 'next/server';
import User from '@/lib/db/User';
import Auction from '@/lib/db/Auction';
import Bid from '@/lib/db/Bid';
import Transaction from '@/lib/db/Transaction';
import Review from '@/lib/db/Review';
import { placeServerAuthoritativeBid } from '@/lib/services/bidEngine';
import { updateAuctionStatuses } from '@/lib/services/auction-updater';
import { hashPassword, signAccessToken } from '@/lib/utils/auth';
import { GET as getAuctionBidHistory } from '@/app/api/bids/auction/[auctionId]/route';
import { POST as createPayment } from '@/app/api/payments/route';
import { POST as createReview } from '@/app/api/reviews/route';

describe('Server-Authoritative Bidding, Privacy, Settlement & Reviews (MongoDB)', () => {
    let mongoServer: MongoMemoryServer;
    let seller: { _id: mongoose.Types.ObjectId; username: string; email: string };
    let bidderA: { _id: mongoose.Types.ObjectId; username: string; email: string };
    let bidderB: { _id: mongoose.Types.ObjectId; username: string; email: string };
    let bystander: { _id: mongoose.Types.ObjectId; username: string; email: string };

    beforeAll(async () => {
        process.env.DISABLE_RATE_LIMIT = 'true';
        mongoServer = await MongoMemoryServer.create();
        const uri = mongoServer.getUri();
        if (mongoose.connection.readyState !== 0) {
            await mongoose.disconnect();
        }
        await mongoose.connect(uri);
        global.mongoose = { conn: mongoose, promise: Promise.resolve(mongoose) };
    });

    afterAll(async () => {
        if (mongoose.connection.readyState !== 0) {
            await mongoose.disconnect();
        }
        await mongoServer?.stop();
    });

    beforeEach(async () => {
        await Promise.all([
            User.deleteMany({}),
            Auction.deleteMany({}),
            Bid.deleteMany({}),
            Transaction.deleteMany({}),
            Review.deleteMany({}),
        ]);

        const password = await hashPassword('Password123!');
        const [s, a, b, c] = await User.create([
            { username: 'seller_one', email: 'seller@example.com', password, role: 'user' },
            { username: 'bidder_alpha', email: 'alpha@example.com', password, role: 'user' },
            { username: 'bidder_beta', email: 'beta@example.com', password, role: 'user' },
            { username: 'bystander_u', email: 'bystander@example.com', password, role: 'user' },
        ]);
        seller = s;
        bidderA = a;
        bidderB = b;
        bystander = c;
    });

    test('concurrent bids for the same amount allow strictly one winner and return 409 conflicts for losers', async () => {
        const auction = await Auction.create({
            title: 'Leica M6 Rangefinder',
            description: 'Clean 35mm body with original strap and box.',
            condition: 'like-new',
            seller: seller._id,
            startingPrice: 1000,
            currentPrice: 1000,
            bidIncrement: 50,
            startTime: new Date(Date.now() - 60_000),
            endTime: new Date(Date.now() + 3_600_000),
            status: 'active',
        });

        const results = await Promise.all([
            placeServerAuthoritativeBid({
                auctionId: auction._id.toString(),
                bidderId: bidderA._id.toString(),
                bidderUsername: bidderA.username,
                amount: 1000,
            }),
            placeServerAuthoritativeBid({
                auctionId: auction._id.toString(),
                bidderId: bidderB._id.toString(),
                bidderUsername: bidderB.username,
                amount: 1000,
            }),
            placeServerAuthoritativeBid({
                auctionId: auction._id.toString(),
                bidderId: bystander._id.toString(),
                bidderUsername: bystander.username,
                amount: 1000,
            }),
        ]);

        const successes = results.filter((r) => r.ok);
        const conflicts = results.filter((r) => !r.ok && r.status === 409);

        expect(successes).toHaveLength(1);
        expect(conflicts).toHaveLength(2);

        const refreshed = await Auction.findById(auction._id).lean();
        expect(refreshed?.currentPrice).toBe(1000);
        expect(refreshed?.totalBids).toBe(1);
    });

    test('rejects seller bidding on own auction', async () => {
        const auction = await Auction.create({
            title: 'Vintage Watch',
            description: 'Mechanical chronograph in excellent shape.',
            condition: 'good',
            seller: seller._id,
            startingPrice: 200,
            currentPrice: 200,
            bidIncrement: 10,
            startTime: new Date(Date.now() - 60_000),
            endTime: new Date(Date.now() + 3_600_000),
            status: 'active',
        });

        const res = await placeServerAuthoritativeBid({
            auctionId: auction._id.toString(),
            bidderId: seller._id.toString(),
            bidderUsername: seller.username,
            amount: 250,
        });

        expect(res.ok).toBe(false);
        if (!res.ok) expect(res.status).toBe(400);
    });

    test('proxy auto-bidding defends ceiling and public bid history redacts maxAutoBidAmount & ipAddress', async () => {
        const auction = await Auction.create({
            title: 'Studio Monitor Pair',
            description: 'Matched pair of active nearfield studio monitors.',
            condition: 'like-new',
            seller: seller._id,
            startingPrice: 100,
            currentPrice: 100,
            bidIncrement: 10,
            startTime: new Date(Date.now() - 60_000),
            endTime: new Date(Date.now() + 3_600_000),
            status: 'active',
        });

        // Bidder A bids $100 with a private proxy ceiling of $300
        const first = await placeServerAuthoritativeBid({
            auctionId: auction._id.toString(),
            bidderId: bidderA._id.toString(),
            bidderUsername: bidderA.username,
            amount: 100,
            maxAutoBidAmount: 300,
            ipAddress: '198.51.100.42',
        });
        expect(first.ok).toBe(true);

        // Bidder B places $150 with no higher ceiling -> Bidder A auto-defends to $160
        const second = await placeServerAuthoritativeBid({
            auctionId: auction._id.toString(),
            bidderId: bidderB._id.toString(),
            bidderUsername: bidderB.username,
            amount: 150,
            ipAddress: '198.51.100.99',
        });
        expect(second.ok).toBe(true);
        if (second.ok) {
            expect(second.outbid).toBe(true);
            expect(second.currentPrice).toBe(160);
            expect(second.winnerId).toBe(bidderA._id.toString());
        }

        // Public bid history endpoint must NOT leak maxAutoBidAmount or ipAddress
        const req = new NextRequest(`http://localhost:3000/api/bids/auction/${auction._id}`);
        const res = await getAuctionBidHistory(req, {
            params: Promise.resolve({ auctionId: auction._id.toString() }),
        });
        expect(res.status).toBe(200);
        const json = await res.json();
        expect(json.bids.length).toBeGreaterThanOrEqual(3);
        for (const bid of json.bids) {
            expect(bid.maxAutoBidAmount).toBeUndefined();
            expect(bid.ipAddress).toBeUndefined();
        }
    });

    test('anti-sniping autoExtend extends endTime by 2 minutes on late bids', async () => {
        const soonEnd = new Date(Date.now() + 30_000); // 30s left
        const auction = await Auction.create({
            title: 'Signed Lithograph',
            description: 'Numbered print with gallery certificate.',
            condition: 'new',
            seller: seller._id,
            startingPrice: 50,
            currentPrice: 50,
            bidIncrement: 5,
            startTime: new Date(Date.now() - 60_000),
            endTime: soonEnd,
            status: 'active',
            autoExtend: true,
        });

        const res = await placeServerAuthoritativeBid({
            auctionId: auction._id.toString(),
            bidderId: bidderA._id.toString(),
            bidderUsername: bidderA.username,
            amount: 50,
        });

        expect(res.ok).toBe(true);
        if (res.ok) {
            expect(res.extended).toBe(true);
            expect(res.endTime.getTime()).toBeGreaterThan(soonEnd.getTime() + 60_000);
        }
    });

    test('settlement enforces winner-only checkout, idempotency, and counterparty-only reviews', async () => {
        const auction = await Auction.create({
            title: 'Analog Synthesizer',
            description: 'Fully serviced 6-voice polyphonic synthesizer.',
            condition: 'good',
            seller: seller._id,
            startingPrice: 400,
            currentPrice: 400,
            bidIncrement: 25,
            startTime: new Date(Date.now() - 120_000),
            endTime: new Date(Date.now() - 10_000), // already past endTime
            status: 'active',
        });

        await Bid.create({
            auction: auction._id,
            bidder: bidderA._id,
            amount: 450,
            isWinning: true,
        });

        await updateAuctionStatuses({ force: true });

        const settledAuction = await Auction.findById(auction._id).lean();
        expect(settledAuction?.status).toBe('sold');
        expect(settledAuction?.winner?.toString()).toBe(bidderA._id.toString());

        // Non-winner cannot pay
        const bystanderToken = signAccessToken({
            userId: bystander._id.toString(),
            email: bystander.email,
            role: 'user',
        });
        const forbiddenPay = await createPayment(
            new NextRequest('http://localhost:3000/api/payments', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${bystanderToken}`,
                },
                body: JSON.stringify({ auctionId: auction._id.toString() }),
            })
        );
        expect(forbiddenPay.status).toBe(403);

        // Winner completes sandbox settlement
        const winnerToken = signAccessToken({
            userId: bidderA._id.toString(),
            email: bidderA.email,
            role: 'user',
        });
        const firstPay = await createPayment(
            new NextRequest('http://localhost:3000/api/payments', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${winnerToken}`,
                },
                body: JSON.stringify({ auctionId: auction._id.toString() }),
            })
        );
        expect(firstPay.status).toBe(200);

        // Duplicate payment blocked with 409 Conflict
        const duplicatePay = await createPayment(
            new NextRequest('http://localhost:3000/api/payments', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${winnerToken}`,
                },
                body: JSON.stringify({ auctionId: auction._id.toString() }),
            })
        );
        expect(duplicatePay.status).toBe(409);

        // Bystander cannot submit review for this auction
        const fakeReview = await createReview(
            new NextRequest('http://localhost:3000/api/reviews', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${bystanderToken}`,
                },
                body: JSON.stringify({
                    revieweeId: seller._id.toString(),
                    auctionId: auction._id.toString(),
                    rating: 1,
                    comment: 'Unauthorized review',
                }),
            })
        );
        expect(fakeReview.status).toBe(403);

        // Winner can review seller
        const validReview = await createReview(
            new NextRequest('http://localhost:3000/api/reviews', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${winnerToken}`,
                },
                body: JSON.stringify({
                    revieweeId: seller._id.toString(),
                    auctionId: auction._id.toString(),
                    rating: 5,
                    comment: 'Fast dispatch and well packaged.',
                }),
            })
        );
        expect(validReview.status).toBe(201);
    });

    test('standalone single-document journal recovers missing Bid projection on next read', async () => {
        const auction = await Auction.create({
            title: 'Standalone Recovery Chronometer',
            description: 'Verifies durable pendingBids reconciliation on standalone MongoDB.',
            condition: 'like-new',
            seller: seller._id,
            startingPrice: 300,
            currentPrice: 300,
            bidIncrement: 25,
            startTime: new Date(Date.now() - 60_000),
            endTime: new Date(Date.now() + 3600_000),
            status: 'active',
        });

        const res = await placeServerAuthoritativeBid(
            {
                auctionId: auction._id.toString(),
                bidderId: bidderA._id.toString(),
                bidderUsername: bidderA.username,
                amount: 325,
            },
            { __failStandaloneMaterialize: true }
        );
        expect(res.ok).toBe(true);

        // Bid collection has 0 rows right after simulated post-commit crash, while Auction holds pendingBids
        expect(await Bid.countDocuments({ auction: auction._id })).toBe(0);

        // Next public history read reconciles pendingBids idempotently into Bid collection
        const historyRes = await getAuctionBidHistory(
            new NextRequest(`http://localhost:3000/api/bids/auction/${auction._id}`),
            { params: Promise.resolve({ auctionId: auction._id.toString() }) }
        );
        expect(historyRes.status).toBe(200);
        const historyJson = await historyRes.json();
        expect(historyJson.bids.length).toBe(1);
        expect(historyJson.bids[0].amount).toBe(325);
        expect(historyJson.bids[0].isWinning).toBe(true);

        const healedAuction = await Auction.findById(auction._id).select('+pendingBids').lean();
        expect(healedAuction?.pendingBids?.length || 0).toBe(0);
    });
});
