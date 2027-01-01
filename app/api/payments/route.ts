import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import connectDB from '@/lib/db/database';
import Auction from '@/lib/db/Auction';
import Transaction from '@/lib/db/Transaction';
import { getAuthenticatedUser } from '@/lib/middleware/auth';
import { createCheckoutSession, getStripeConfig } from '@/lib/services/paymentService';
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

        if (!auctionId) {
            return NextResponse.json({
                stripeConfigured: stripeConfig.configured,
                stripeMode: stripeConfig.configured
                    ? stripeConfig.isTestKey
                        ? 'test'
                        : 'live'
                    : 'sandbox',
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
            stripeMode: stripeConfig.configured
                ? stripeConfig.isTestKey
                    ? 'test'
                    : 'live'
                : 'sandbox',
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

        const { auctionId, shippingAddress, mode } = parsed.data;
        if (!isValidObjectId(auctionId)) {
            return NextResponse.json({ error: 'Invalid auction ID' }, { status: 400 });
        }

        await connectDB();

        const auction = await Auction.findById(auctionId);
        if (!auction) {
            return NextResponse.json({ error: 'Auction not found' }, { status: 404 });
        }

        if (auction.status !== 'sold' && auction.status !== 'ended') {
            return NextResponse.json(
                { error: 'Auction is not ready for settlement yet' },
                { status: 400 }
            );
        }

        if (!auction.winner || auction.winner.toString() !== auth.user._id.toString()) {
            return NextResponse.json(
                { error: 'Only the winning bidder can complete payment for this auction' },
                { status: 403 }
            );
        }

        // Prevent duplicate payment for an already-settled auction
        const completedTx = await Transaction.findOne({
            auction: auction._id,
            paymentStatus: 'completed',
        });

        if (completedTx) {
            return NextResponse.json(
                { error: 'This auction has already been settled', transactionId: completedTx._id },
                { status: 409 }
            );
        }

        const shippingCost = auction.shippingInfo?.available ? auction.shippingInfo.cost || 0 : 0;
        const totalAmount = Math.round((auction.currentPrice + shippingCost) * 100) / 100;
        const baseUrl = getAppBaseUrl(request);
        const stripeConfig = await getStripeConfig();

        // Explicit Sandbox/Test settlement when Stripe is not configured (or sandbox explicitly chosen with non-live config)
        if (!stripeConfig.configured || (mode === 'sandbox' && !stripeConfig.configured)) {
            const sandboxSessionId = `sandbox_${Date.now()}_${auction._id.toString().slice(-6)}`;
            const tx = await Transaction.create({
                auction: auction._id,
                buyer: auth.user._id,
                seller: auction.seller,
                amount: totalAmount,
                paymentMethod: 'sandbox_test',
                paymentStatus: 'completed',
                stripeSessionId: sandboxSessionId,
                shippingAddress,
                deliveryStatus: 'pending',
            });

            if (auction.status !== 'sold') {
                auction.status = 'sold';
                await auction.save();
            }

            return NextResponse.json({
                mode: 'sandbox',
                transactionId: tx._id.toString(),
                url: `${baseUrl}/checkout/success?session_id=${sandboxSessionId}&auction_id=${auctionId}&mode=sandbox`,
            });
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

        const session = await createCheckoutSession({
            auctionId,
            auctionTitle: auction.title,
            amount: auction.currentPrice,
            shippingCost,
            buyerEmail: auth.user.email,
            buyerId: auth.user._id.toString(),
            successUrl: `${baseUrl}/checkout/success?session_id={CHECKOUT_SESSION_ID}&auction_id=${auctionId}&mode=stripe_test`,
            cancelUrl: `${baseUrl}/checkout/failed?auction_id=${auctionId}`,
        });

        await Transaction.findOneAndUpdate(
            { auction: auction._id, buyer: auth.user._id, paymentStatus: 'pending' },
            {
                auction: auction._id,
                buyer: auth.user._id,
                seller: auction.seller,
                amount: totalAmount,
                paymentMethod: 'stripe_test',
                paymentStatus: 'pending',
                stripeSessionId: session.id,
                shippingAddress,
                deliveryStatus: 'pending',
            },
            { upsert: true, new: true }
        );

        return NextResponse.json({
            mode: 'stripe_test',
            sessionId: session.id,
            url: session.url,
        });
    } catch (error) {
        console.error('Payment error:', error);
        const message = error instanceof Error ? error.message : 'Payment failed';
        return NextResponse.json({ error: message }, { status: 500 });
    }
}
