import { NextRequest, NextResponse } from 'next/server';
import connectDB from '@/lib/db/database';
import Transaction from '@/lib/db/Transaction';
import Auction from '@/lib/db/Auction';
import { getAuthenticatedUser } from '@/lib/middleware/auth';
import { getStripe } from '@/lib/services/paymentService';
import { isValidObjectId } from '@/lib/utils/security';

export async function GET(request: NextRequest) {
    try {
        const auth = await getAuthenticatedUser(request);
        if ('error' in auth) return auth.error;

        const { searchParams } = new URL(request.url);
        const sessionId = searchParams.get('session_id');
        const auctionId = searchParams.get('auction_id');

        if (!sessionId || !isValidObjectId(auctionId)) {
            return NextResponse.json({ error: 'Invalid verification parameters' }, { status: 400 });
        }

        await connectDB();

        const tx = await Transaction.findOne({
            auction: auctionId,
            buyer: auth.user._id,
            stripeSessionId: sessionId,
        })
            .populate('auction', 'title currentPrice images')
            .lean();

        if (!tx) {
            return NextResponse.json({ error: 'Transaction not found' }, { status: 404 });
        }

        if (tx.paymentMethod === 'sandbox_test') {
            return NextResponse.json({
                verified: tx.paymentStatus === 'completed',
                mode: 'sandbox_test',
                transaction: tx,
            });
        }

        // Verify Stripe Checkout Session server-side
        const stripe = await getStripe();
        if (!stripe) {
            return NextResponse.json({ error: 'Stripe verification unavailable' }, { status: 503 });
        }

        const session = await stripe.checkout.sessions.retrieve(sessionId);
        const isPaid = session.payment_status === 'paid';

        if (isPaid && tx.paymentStatus !== 'completed') {
            await Transaction.findByIdAndUpdate(tx._id, {
                paymentStatus: 'completed',
                stripePaymentId:
                    typeof session.payment_intent === 'string'
                        ? session.payment_intent
                        : undefined,
            });
            await Auction.findByIdAndUpdate(auctionId, { status: 'sold' });
        }

        return NextResponse.json({
            verified: isPaid,
            mode: 'stripe_test',
            transaction: {
                ...tx,
                paymentStatus: isPaid ? 'completed' : tx.paymentStatus,
            },
        });
    } catch (error) {
        console.error('Payment verify error:', error);
        return NextResponse.json({ error: 'Verification failed' }, { status: 500 });
    }
}
