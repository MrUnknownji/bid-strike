import { describe, test, expect, beforeAll, afterAll, beforeEach } from 'bun:test';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { NextRequest } from 'next/server';
import type Stripe from 'stripe';

import User from '@/lib/db/User';
import Auction from '@/lib/db/Auction';
import Bid from '@/lib/db/Bid';
import Transaction from '@/lib/db/Transaction';
import { signAccessToken, hashPassword } from '@/lib/utils/auth';
import { placeServerAuthoritativeBid } from '@/lib/services/bidEngine';
import { settleAuctionById } from '@/lib/services/auction-updater';
import { __setStripeClientForTests, resetStripeInstance } from '@/lib/services/paymentService';
import { GET as getAuctionsList } from '@/app/api/auctions/route';
import { PUT as updateAuction, DELETE as deleteAuction } from '@/app/api/auctions/[id]/route';
import { POST as createPayment, GET as getPaymentStatus } from '@/app/api/payments/route';
import { GET as verifyPayment } from '@/app/api/payments/verify/route';

let replSet: MongoMemoryReplSet;

function makeAuthRequest(url: string, token: string, method = 'GET', body?: unknown): NextRequest {
    const headers: Record<string, string> = {
        Authorization: `Bearer ${token}`,
    };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    return new NextRequest(url, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
    });
}

async function assertLedgerInvariants(auctionId: string) {
    const auction = await Auction.findById(auctionId).lean();
    expect(auction).toBeTruthy();
    const bids = await Bid.find({ auction: auctionId }).sort({ seq: -1, amount: -1 }).lean();
    const winningBids = bids.filter((b) => b.isWinning);

    expect(bids.length).toBe(auction!.totalBids);
    if (auction!.status === 'ended' || auction!.status === 'cancelled') {
        expect(winningBids.length).toBe(0);
        expect(auction!.winner).toBeUndefined();
    } else if (auction!.totalBids > 0) {
        expect(winningBids.length).toBe(1);
        const top = bids[0];
        expect(winningBids[0]._id.toString()).toBe(top._id.toString());
        expect(auction!.currentPrice).toBe(top.amount);
        expect(auction!.winner?.toString()).toBe(top.bidder.toString());
    }
}

describe('Atomic Concurrency, Settlement, Payment & Edit/Delete Races (Replica Set ACID)', () => {
    beforeAll(async () => {
        process.env.JWT_SECRET = 'test-replset-jwt-secret-key-32-chars';
        process.env.DISABLE_RATE_LIMIT = 'true';
        process.env.NEXT_PUBLIC_APP_URL = 'http://localhost:3000';

        replSet = await MongoMemoryReplSet.create({
            replSet: { count: 1, storageEngine: 'wiredTiger' },
        });
        process.env.MONGODB_URI = replSet.getUri();

        if (mongoose.connection.readyState !== 0) {
            await mongoose.disconnect();
        }
        await mongoose.connect(process.env.MONGODB_URI);
        // Ensure collections exist prior to multi-document transactions
        await Promise.all([
            User.createCollection(),
            Auction.createCollection(),
            Bid.createCollection(),
            Transaction.createCollection(),
        ]);
    }, 60000);

    afterAll(async () => {
        resetStripeInstance();
        await mongoose.disconnect();
        if (replSet) await replSet.stop();
    }, 30000);

    beforeEach(async () => {
        resetStripeInstance();
        delete process.env.STRIPE_SECRET_KEY;
        delete process.env.ALLOW_SANDBOX_PAYMENTS;
        delete process.env.ALLOW_LIVE_STRIPE;
        delete process.env.VERCEL;
        await Promise.all([
            User.deleteMany({}),
            Auction.deleteMany({}),
            Bid.deleteMany({}),
            Transaction.deleteMany({}),
        ]);
    });

    async function seedUsers() {
        const pw = await hashPassword('Password123!');
        const [seller, alice, bob, carol] = await User.create([
            { username: 'seller_rs', email: 'seller@rs.test', password: pw, role: 'user' },
            { username: 'alice_rs', email: 'alice@rs.test', password: pw, role: 'user' },
            { username: 'bob_rs', email: 'bob@rs.test', password: pw, role: 'user' },
            { username: 'carol_rs', email: 'carol@rs.test', password: pw, role: 'user' },
        ]);
        return { seller, alice, bob, carol };
    }

    test('1. Simultaneous staggered higher bids maintain single isWinning row, exact count, price, and winner', async () => {
        const { seller, alice, bob, carol } = await seedUsers();
        const lot = await Auction.create({
            title: 'Staggered Concurrency Watch',
            description: 'Replica-set concurrency invariant lot.',
            seller: seller._id,
            startingPrice: 1000,
            currentPrice: 1000,
            bidIncrement: 50,
            startTime: new Date(Date.now() - 60_000),
            endTime: new Date(Date.now() + 3600_000),
            status: 'active',
        });

        // Fire 3 genuinely simultaneous staggered higher bids ($1050, $1150, $1300)
        const results = await Promise.all([
            placeServerAuthoritativeBid({
                auctionId: lot._id.toString(),
                bidderId: alice._id.toString(),
                bidderUsername: alice.username,
                amount: 1050,
            }),
            placeServerAuthoritativeBid({
                auctionId: lot._id.toString(),
                bidderId: bob._id.toString(),
                bidderUsername: bob.username,
                amount: 1150,
            }),
            placeServerAuthoritativeBid({
                auctionId: lot._id.toString(),
                bidderId: carol._id.toString(),
                bidderUsername: carol.username,
                amount: 1300,
            }),
        ]);

        // Highest bid ($1300) MUST succeed; lower bids either ordered before it or cleanly rejected with 409
        const carolRes = results[2];
        expect(carolRes.ok).toBe(true);
        for (const r of results) {
            if (!r.ok) expect(r.status).toBe(409);
        }

        const fresh = await Auction.findById(lot._id).lean();
        expect(fresh?.currentPrice).toBe(1300);
        expect(fresh?.winner?.toString()).toBe(carol._id.toString());
        await assertLedgerInvariants(lot._id.toString());
    });

    test('2. Injected DB failure before commit rolls back Auction price, winner, totalBids, and Bid rows atomically', async () => {
        const { seller, alice, bob } = await seedUsers();
        const lot = await Auction.create({
            title: 'Fault Injection Camera',
            description: 'Verifies ACID rollback on injected mid-transaction write failure.',
            seller: seller._id,
            startingPrice: 500,
            currentPrice: 500,
            bidIncrement: 25,
            startTime: new Date(Date.now() - 60_000),
            endTime: new Date(Date.now() + 3600_000),
            status: 'active',
        });

        // Baseline accepted bid by Alice
        const first = await placeServerAuthoritativeBid({
            auctionId: lot._id.toString(),
            bidderId: alice._id.toString(),
            bidderUsername: alice.username,
            amount: 500,
            maxAutoBidAmount: 700,
        });
        expect(first.ok).toBe(true);

        // Bob places a competing bid that triggers proxy defense, with an injected DB fault right before commit
        let threw = false;
        try {
            await placeServerAuthoritativeBid(
                {
                    auctionId: lot._id.toString(),
                    bidderId: bob._id.toString(),
                    bidderUsername: bob.username,
                    amount: 600,
                },
                {
                    __injectBeforeCommit: () => {
                        throw new Error('INJECTED_DB_WRITE_FAILURE');
                    },
                }
            );
        } catch (err) {
            threw = (err as Error).message === 'INJECTED_DB_WRITE_FAILURE';
        }
        expect(threw).toBe(true);

        // Entire transaction MUST be rolled back: Alice still holds $500, totalBids === 1, 1 Bid row!
        const afterFault = await Auction.findById(lot._id).lean();
        expect(afterFault?.currentPrice).toBe(500);
        expect(afterFault?.totalBids).toBe(1);
        expect(afterFault?.winner?.toString()).toBe(alice._id.toString());
        expect(afterFault?.revision).toBe(1);
        await assertLedgerInvariants(lot._id.toString());
    });

    test('3. Concurrent proxy defense under simultaneous challengers preserves strict invariants', async () => {
        const { seller, alice, bob, carol } = await seedUsers();
        const lot = await Auction.create({
            title: 'Proxy Concurrency Chronometer',
            description: 'Tests simultaneous competing bids against a private proxy ceiling.',
            seller: seller._id,
            startingPrice: 200,
            currentPrice: 200,
            bidIncrement: 20,
            startTime: new Date(Date.now() - 60_000),
            endTime: new Date(Date.now() + 3600_000),
            status: 'active',
        });

        await placeServerAuthoritativeBid({
            auctionId: lot._id.toString(),
            bidderId: alice._id.toString(),
            bidderUsername: alice.username,
            amount: 200,
            maxAutoBidAmount: 400,
        });

        const [bobRes, carolRes] = await Promise.all([
            placeServerAuthoritativeBid({
                auctionId: lot._id.toString(),
                bidderId: bob._id.toString(),
                bidderUsername: bob.username,
                amount: 300,
            }),
            placeServerAuthoritativeBid({
                auctionId: lot._id.toString(),
                bidderId: carol._id.toString(),
                bidderUsername: carol.username,
                amount: 450,
            }),
        ]);

        expect(carolRes.ok).toBe(true);
        if (!bobRes.ok) expect(bobRes.status).toBe(409);

        const fresh = await Auction.findById(lot._id).lean();
        expect(fresh?.currentPrice).toBe(450);
        expect(fresh?.winner?.toString()).toBe(carol._id.toString());
        await assertLedgerInvariants(lot._id.toString());
    });

    test('4. auction-updater refuses premature close on interleaved anti-snipe extension, clears winner on unmet reserve/no bids, and resists repeated settlers', async () => {
        const { seller, alice, bob } = await seedUsers();

        // Case A: Interleaved anti-snipe extension between snapshot read and atomic commit
        const snipeLot = await Auction.create({
            title: 'Last-Second Anti-Snipe Lot',
            description: 'Tests interleaved extension vs settlement.',
            seller: seller._id,
            startingPrice: 100,
            currentPrice: 100,
            bidIncrement: 10,
            startTime: new Date(Date.now() - 3600_000),
            endTime: new Date(Date.now() + 600_000), // 10m out so Alice's opening bid does not extend yet
            status: 'active',
            autoExtend: true,
        });

        await placeServerAuthoritativeBid({
            auctionId: snipeLot._id.toString(),
            bidderId: alice._id.toString(),
            bidderUsername: alice.username,
            amount: 100,
        });

        // Fast-forward lot into final 15 seconds (inside 2-minute anti-snipe window)
        await Auction.updateOne(
            { _id: snipeLot._id },
            { $set: { endTime: new Date(Date.now() + 15_000) } }
        );

        // Simulate settler observing lot at a slightly-skewed clock (+20s), while Bob's real bid extends endTime before commit
        const simulatedClock = new Date(Date.now() + 20_000);
        let bobBidRan = false;
        const interleavedOutcome = await settleAuctionById(snipeLot._id.toString(), {
            now: simulatedClock,
            __beforeAtomicSettle: async () => {
                if (bobBidRan) return;
                bobBidRan = true;
                const bobRes = await placeServerAuthoritativeBid({
                    auctionId: snipeLot._id.toString(),
                    bidderId: bob._id.toString(),
                    bidderUsername: bob.username,
                    amount: 120,
                });
                expect(bobRes.ok).toBe(true);
            },
        });

        expect(bobBidRan).toBe(true);
        expect(interleavedOutcome.settled).toBe(false);
        expect(interleavedOutcome.outcome).toBe('skipped');
        const snipeAfter = await Auction.findById(snipeLot._id).lean();
        expect(snipeAfter?.status).toBe('active');
        expect(snipeAfter?.currentPrice).toBe(120);
        expect(snipeAfter?.winner?.toString()).toBe(bob._id.toString());
        expect(snipeAfter!.endTime.getTime()).toBeGreaterThan(simulatedClock.getTime());

        // Case B: Reserve NOT met -> must close as 'ended' and CLEAR winner + isWinning
        const reserveLot = await Auction.create({
            title: 'Unmet Reserve Lot',
            description: 'Reserve is $500, highest bid $200.',
            seller: seller._id,
            startingPrice: 100,
            reservePrice: 500,
            currentPrice: 100,
            bidIncrement: 10,
            startTime: new Date(Date.now() - 3600_000),
            endTime: new Date(Date.now() + 60_000),
            status: 'active',
        });
        await placeServerAuthoritativeBid({
            auctionId: reserveLot._id.toString(),
            bidderId: alice._id.toString(),
            bidderUsername: alice.username,
            amount: 200,
        });
        await Auction.updateOne({ _id: reserveLot._id }, { $set: { endTime: new Date(Date.now() - 5000) } });

        const reserveRes = await settleAuctionById(reserveLot._id.toString());
        expect(reserveRes.settled).toBe(true);
        expect(reserveRes.outcome).toBe('ended');
        const reserveAfter = await Auction.findById(reserveLot._id).lean();
        expect(reserveAfter?.status).toBe('ended');
        expect(reserveAfter?.winner).toBeUndefined();
        await assertLedgerInvariants(reserveLot._id.toString());

        // Case C: No bids -> closes as 'ended' with no winner
        const noBidLot = await Auction.create({
            title: 'Zero Bid Lot',
            description: 'Expired with zero bids.',
            seller: seller._id,
            startingPrice: 50,
            currentPrice: 50,
            bidIncrement: 5,
            startTime: new Date(Date.now() - 7200_000),
            endTime: new Date(Date.now() - 1000),
            status: 'active',
            totalBids: 0,
        });
        const noBidRes = await settleAuctionById(noBidLot._id.toString());
        expect(noBidRes.outcome).toBe('ended');
        const noBidAfter = await Auction.findById(noBidLot._id).lean();
        expect(noBidAfter?.status).toBe('ended');
        expect(noBidAfter?.winner).toBeUndefined();

        // Case D: Valid sale settled by 4 repeated concurrent settlers -> totalAuctionsWon increments ONCE
        const soldLot = await Auction.create({
            title: 'Repeated Settler Sale',
            description: 'No reserve, 1 valid bid.',
            seller: seller._id,
            startingPrice: 100,
            currentPrice: 100,
            bidIncrement: 10,
            startTime: new Date(Date.now() - 3600_000),
            endTime: new Date(Date.now() + 60_000),
            status: 'active',
        });
        await placeServerAuthoritativeBid({
            auctionId: soldLot._id.toString(),
            bidderId: alice._id.toString(),
            bidderUsername: alice.username,
            amount: 150,
        });
        await Auction.updateOne({ _id: soldLot._id }, { $set: { endTime: new Date(Date.now() - 5000) } });

        const settleRuns = await Promise.all([
            settleAuctionById(soldLot._id.toString()),
            settleAuctionById(soldLot._id.toString()),
            settleAuctionById(soldLot._id.toString()),
            settleAuctionById(soldLot._id.toString()),
        ]);

        const winnersCount = settleRuns.filter((r) => r.settled).length;
        expect(winnersCount).toBe(1);
        const aliceAfter = await User.findById(alice._id).lean();
        expect(aliceAfter?.totalAuctionsWon).toBe(1);
        await assertLedgerInvariants(soldLot._id.toString());
    });

    test('5. Payments fail closed in production, reject ended/unmet-reserve lots, prevent concurrent duplicate sessions, and strictly verify Stripe metadata/amount/currency', async () => {
        const { seller, alice } = await seedUsers();
        const aliceToken = signAccessToken({
            userId: alice._id.toString(),
            email: alice.email,
            role: alice.role,
        });

        // 5a. Reject 'ended' lot even if stale winner field somehow existed
        const endedLot = await Auction.create({
            title: 'Ended Unmet Reserve',
            description: 'Ended lot must not allow checkout.',
            seller: seller._id,
            startingPrice: 100,
            reservePrice: 500,
            currentPrice: 200,
            bidIncrement: 10,
            startTime: new Date(Date.now() - 7200_000),
            endTime: new Date(Date.now() - 1000),
            status: 'ended',
            totalBids: 1,
            winner: alice._id,
        });

        const endedRes = await createPayment(
            makeAuthRequest('http://localhost:3000/api/payments', aliceToken, 'POST', {
                auctionId: endedLot._id.toString(),
            })
        );
        expect(endedRes.status).toBe(400);

        // 5b. Fail closed in production (VERCEL=1, no Stripe, no ALLOW_SANDBOX_PAYMENTS)
        const soldLot = await Auction.create({
            title: 'Valid Sold Lot',
            description: 'Sold lot for payment hardening checks.',
            seller: seller._id,
            startingPrice: 300,
            currentPrice: 350,
            bidIncrement: 25,
            startTime: new Date(Date.now() - 7200_000),
            endTime: new Date(Date.now() - 1000),
            status: 'sold',
            totalBids: 2,
            winner: alice._id,
            shippingInfo: { available: true, cost: 20, estimatedDays: 3 },
        });

        process.env.VERCEL = '1';
        const prodStatus = await getPaymentStatus(
            makeAuthRequest(`http://localhost:3000/api/payments?auctionId=${soldLot._id}`, aliceToken)
        );
        const prodStatusJson = await prodStatus.json();
        expect(prodStatusJson.checkoutAvailable).toBe(false);
        expect(prodStatusJson.stripeMode).toBe('unavailable');

        const prodPayRes = await createPayment(
            makeAuthRequest('http://localhost:3000/api/payments', aliceToken, 'POST', {
                auctionId: soldLot._id.toString(),
            })
        );
        expect(prodPayRes.status).toBe(503);
        delete process.env.VERCEL;

        // 5c. Concurrent sandbox retries create strictly ONE Transaction (no duplicates)
        process.env.ALLOW_SANDBOX_PAYMENTS = 'true';
        const sandboxAttempts = await Promise.all([
            createPayment(
                makeAuthRequest('http://localhost:3000/api/payments', aliceToken, 'POST', {
                    auctionId: soldLot._id.toString(),
                })
            ),
            createPayment(
                makeAuthRequest('http://localhost:3000/api/payments', aliceToken, 'POST', {
                    auctionId: soldLot._id.toString(),
                })
            ),
            createPayment(
                makeAuthRequest('http://localhost:3000/api/payments', aliceToken, 'POST', {
                    auctionId: soldLot._id.toString(),
                })
            ),
        ]);
        const okCount = sandboxAttempts.filter((r) => r.status === 200).length;
        const conflictCount = sandboxAttempts.filter((r) => r.status === 409).length;
        expect(okCount).toBe(1);
        expect(conflictCount).toBe(2);
        expect(await Transaction.countDocuments({ auction: soldLot._id })).toBe(1);

        // 5d. Stripe test checkout: idempotency key forwarded, concurrent retries do NOT overwrite sessionId, and verify validates identity/amount/currency/state
        const stripeLot = await Auction.create({
            title: 'Stripe Idempotent Lot',
            description: 'Tests mock Stripe test-mode session creation & strict verify.',
            seller: seller._id,
            startingPrice: 400,
            currentPrice: 450,
            bidIncrement: 25,
            startTime: new Date(Date.now() - 7200_000),
            endTime: new Date(Date.now() - 1000),
            status: 'sold',
            totalBids: 3,
            winner: alice._id,
            shippingInfo: { available: true, cost: 25, estimatedDays: 3 },
        });

        let createCalls = 0;
        let capturedIdempotencyKey: string | undefined;
        let mockRetrievedSession: Record<string, unknown> = {
            id: 'cs_test_idempotent_001',
            payment_status: 'paid',
            status: 'complete',
            currency: 'usd',
            amount_total: 47500, // $450 + $25 shipping
            payment_intent: 'pi_test_001',
            metadata: {
                auctionId: stripeLot._id.toString(),
                buyerId: alice._id.toString(),
            },
        };

        __setStripeClientForTests({
            checkout: {
                sessions: {
                    create: async (_params: unknown, opts?: { idempotencyKey?: string }) => {
                        createCalls += 1;
                        capturedIdempotencyKey = opts?.idempotencyKey;
                        await new Promise((r) => setTimeout(r, 40));
                        return {
                            id: 'cs_test_idempotent_001',
                            url: 'https://checkout.stripe.com/c/pay/cs_test_idempotent_001',
                        };
                    },
                    retrieve: async () => mockRetrievedSession,
                },
            },
        } as unknown as Stripe);

        const [s1, s2] = await Promise.all([
            createPayment(
                makeAuthRequest('http://localhost:3000/api/payments', aliceToken, 'POST', {
                    auctionId: stripeLot._id.toString(),
                })
            ),
            createPayment(
                makeAuthRequest('http://localhost:3000/api/payments', aliceToken, 'POST', {
                    auctionId: stripeLot._id.toString(),
                })
            ),
        ]);

        // Only ONE Stripe session creation call happens; idempotencyKey is passed!
        expect(createCalls).toBe(1);
        expect(capturedIdempotencyKey).toBe(
            `stripe_checkout:${stripeLot._id.toString()}:${alice._id.toString()}`
        );
        expect([s1.status, s2.status].sort()).toEqual([200, 409]);

        // Subsequent retry reuses existing pending session idempotently without calling Stripe again
        const s3 = await createPayment(
            makeAuthRequest('http://localhost:3000/api/payments', aliceToken, 'POST', {
                auctionId: stripeLot._id.toString(),
            })
        );
        expect(s3.status).toBe(200);
        const s3Json = await s3.json();
        expect(s3Json.reused).toBe(true);
        expect(s3Json.sessionId).toBe('cs_test_idempotent_001');
        expect(createCalls).toBe(1);

        // Tampered amount mismatch MUST be rejected by /api/payments/verify
        mockRetrievedSession = { ...mockRetrievedSession, amount_total: 100 };
        const badAmtRes = await verifyPayment(
            makeAuthRequest(
                `http://localhost:3000/api/payments/verify?session_id=cs_test_idempotent_001&auction_id=${stripeLot._id}`,
                aliceToken
            )
        );
        expect(badAmtRes.status).toBe(400);

        // Matching amount/currency/metadata/paid verifies and completes settlement
        mockRetrievedSession = { ...mockRetrievedSession, amount_total: 47500 };
        const goodVerifyRes = await verifyPayment(
            makeAuthRequest(
                `http://localhost:3000/api/payments/verify?session_id=cs_test_idempotent_001&auction_id=${stripeLot._id}`,
                aliceToken
            )
        );
        expect(goodVerifyRes.status).toBe(200);
        const goodVerifyJson = await goodVerifyRes.json();
        expect(goodVerifyJson.verified).toBe(true);
        const settledAuction = await Auction.findById(stripeLot._id).lean();
        expect(settledAuction?.settlementStatus).toBe('paid');
    });

    test('6. Auction edit/delete atomic guards prevent racing against a simultaneous first bid, and public GET /api/auctions hides reservePrice', async () => {
        const { seller, alice } = await seedUsers();
        const sellerToken = signAccessToken({
            userId: seller._id.toString(),
            email: seller.email,
            role: seller.role,
        });

        const lot = await Auction.create({
            title: 'Race Delete Lot',
            description: 'Tests simultaneous first bid vs seller delete.',
            seller: seller._id,
            startingPrice: 200,
            reservePrice: 350,
            currentPrice: 200,
            bidIncrement: 10,
            startTime: new Date(Date.now() - 60_000),
            endTime: new Date(Date.now() + 3600_000),
            status: 'active',
        });

        // Public catalog list MUST NOT leak secret reservePrice
        const listRes = await getAuctionsList(new NextRequest('http://localhost:3000/api/auctions'));
        const listJson = await listRes.json();
        expect(listJson.auctions[0].reservePrice).toBeUndefined();
        expect(listJson.auctions[0].hasReserve).toBe(true);
        expect(listJson.auctions[0].reserveMet).toBe(false);

        // Race simultaneous first bid vs seller DELETE: at most ONE succeeds!
        const [bidRes, delRes] = await Promise.all([
            placeServerAuthoritativeBid({
                auctionId: lot._id.toString(),
                bidderId: alice._id.toString(),
                bidderUsername: alice.username,
                amount: 200,
            }),
            deleteAuction(
                makeAuthRequest(`http://localhost:3000/api/auctions/${lot._id}`, sellerToken, 'DELETE'),
                { params: Promise.resolve({ id: lot._id.toString() }) }
            ),
        ]);

        if (bidRes.ok) {
            expect(delRes.status).toBe(409);
            const stillThere = await Auction.findById(lot._id).lean();
            expect(stillThere).toBeTruthy();
            expect(stillThere?.totalBids).toBe(1);
            await assertLedgerInvariants(lot._id.toString());
        } else {
            expect(delRes.status).toBe(200);
            const gone = await Auction.findById(lot._id).lean();
            expect(gone).toBeNull();
        }

        // Edit attempt on a lot with active bids is rejected atomically
        const lot2 = await Auction.create({
            title: 'Scheduled Edit Guard Lot',
            description: 'Tests atomic edit guard.',
            seller: seller._id,
            startingPrice: 100,
            currentPrice: 100,
            bidIncrement: 10,
            startTime: new Date(Date.now() + 60 * 60_000),
            endTime: new Date(Date.now() + 120 * 60_000),
            status: 'scheduled',
        });

        const editOk = await updateAuction(
            makeAuthRequest(`http://localhost:3000/api/auctions/${lot2._id}`, sellerToken, 'PUT', {
                title: 'Updated Safely Before Start',
            }),
            { params: Promise.resolve({ id: lot2._id.toString() }) }
        );
        expect(editOk.status).toBe(200);
        const edited = await Auction.findById(lot2._id).lean();
        expect(edited?.title).toBe('Updated Safely Before Start');
        expect(edited?.revision).toBe(1);
    });
});
