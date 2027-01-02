import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import connectDB, { checkMongoTransactionSupport } from '@/lib/db/database';
import Transaction from '@/lib/db/Transaction';
import { getAuthenticatedUser } from '@/lib/middleware/auth';
import { initiateCheckout } from '@/lib/services/checkoutService';
import { getStripeConfig, isSandboxPaymentsAllowed } from '@/lib/services/paymentService';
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

        await connectDB();
        const [stripeConfig, txSupport] = await Promise.all([
            getStripeConfig(),
            checkMongoTransactionSupport(),
        ]);
        const sandboxAllowed = isSandboxPaymentsAllowed();
        const liveAllowed = process.env.ALLOW_LIVE_STRIPE === 'true';
        const stripeUsable =
            stripeConfig.configured && (stripeConfig.isTestKey || liveAllowed);
        const transactionsSupported = txSupport.status === 'supported';
        const checkoutAvailable =
            transactionsSupported && (stripeUsable || (!stripeConfig.configured && sandboxAllowed));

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
                transactionsSupported,
                checkoutAvailable,
            });
        }

        if (!isValidObjectId(auctionId)) {
            return NextResponse.json({ error: 'Invalid auction ID' }, { status: 400 });
        }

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
            transactionsSupported,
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

        const result = await initiateCheckout({
            auctionId,
            buyerId: auth.user._id.toString(),
            buyerEmail: auth.user.email,
            baseUrl: getAppBaseUrl(request),
            shippingAddress,
        });

        if (!result.ok) {
            return NextResponse.json(
                {
                    error: result.error,
                    ...(result.transactionId ? { transactionId: result.transactionId } : {}),
                },
                { status: result.status }
            );
        }

        return NextResponse.json(result.body, { status: result.status });
    } catch (error) {
        console.error('Payment error:', error);
        const message = error instanceof Error ? error.message : 'Payment failed';
        return NextResponse.json({ error: message }, { status: 500 });
    }
}
