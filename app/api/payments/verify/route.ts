import { NextRequest, NextResponse } from 'next/server';
import connectDB from '@/lib/db/database';
import { getAuthenticatedUser } from '@/lib/middleware/auth';
import { verifyCheckoutSession } from '@/lib/services/checkoutService';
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

        const result = await verifyCheckoutSession({
            auctionId,
            buyerId: auth.user._id.toString(),
            sessionId,
        });

        if (!result.ok) {
            return NextResponse.json({ error: result.error }, { status: result.status });
        }

        return NextResponse.json(result.body, { status: result.status });
    } catch (error) {
        console.error('Payment verify error:', error);
        return NextResponse.json({ error: 'Verification failed' }, { status: 500 });
    }
}
