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

        const [tx, auction] = await Promise.all([
            Transaction.findOne({
                auction: auctionId,
                buyer: auth.user._id,
                stripeSessionId: sessionId,
            })
                .populate('auction', 'title currentPrice images')
                .lean(),
            Auction.findById(auctionId).select('status winner currentPrice reservePrice').lean(),
        ]);

        if (!tx) {
            return NextResponse.json({ error: 'Transaction not found' }, { status: 404 });
        }

        if (
            !auction ||
            auction.status !== 'sold' ||
            !auction.winner ||
            auction.winner.toString() !== auth.user._id.toString()
        ) {
            return NextResponse.json(
                { error: 'Auction is not eligible for winner settlement verification' },
                { status: 403 }
            );
        }

        if (tx.paymentMethod === 'sandbox_test') {
            return NextResponse.json({
                verified: tx.paymentStatus === 'completed',
                mode: 'sandbox_test',
                simulated: true,
                transaction: tx,
            });
        }

        // Verify Stripe Checkout Session server-side with strict identity, amount, currency & state checks
        const stripe = await getStripe();
        if (!stripe) {
            return NextResponse.json({ error: 'Stripe verification unavailable' }, { status: 503 });
        }

        const session = await stripe.checkout.sessions.retrieve(sessionId);

        const expectedAmountCents = Math.round(tx.amount * 100);
        const expectedCurrency = (tx.currency || 'usd').toLowerCase();

        const identityMatches =
            session.id === tx.stripeSessionId &&
            session.metadata?.auctionId === auctionId &&
            session.metadata?.buyerId === auth.user._id.toString();

        const currencyMatches =
            typeof session.currency === 'string' &&
            session.currency.toLowerCase() === expectedCurrency;

        const amountMatches =
            typeof session.amount_total === 'number' &&
            session.amount_total === expectedAmountCents;

        if (!identityMatches || !currencyMatches || !amountMatches) {
            return NextResponse.json(
                { error: 'Checkout session identity, amount, or currency mismatch' },
                { status: 400 }
            );
        }

        const stateComplete = !session.status || session.status === 'complete';
        const isPaid = session.payment_status === 'paid' && stateComplete;

        if (isPaid && tx.paymentStatus !== 'completed') {
            await Transaction.findOneAndUpdate(
                { _id: tx._id, paymentStatus: { $ne: 'completed' } },
                {
                    $set: {
                        paymentStatus: 'completed',
                        stripePaymentId:
                            typeof session.payment_intent === 'string'
                                ? session.payment_intent
                                : undefined,
                    },
                }
            );
            await Auction.updateOne(
                { _id: auctionId, status: 'sold', winner: auth.user._id },
                { $set: { settlementStatus: 'paid', settlementTransactionId: tx._id } }
            );
        }

        return NextResponse.json({
            verified: isPaid,
            mode: tx.paymentMethod || 'stripe_test',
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
