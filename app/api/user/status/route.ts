import { NextRequest, NextResponse } from 'next/server';
import connectDB from '@/lib/db/database';
import User from '@/lib/db/User';
import { getTokenFromRequest } from '@/lib/middleware/auth';
import { isValidObjectId } from '@/lib/utils/security';

export async function GET(request: NextRequest) {
    try {
        const payload = getTokenFromRequest(request);
        if (!payload) {
            return NextResponse.json({ liked: false, watching: false });
        }

        const { searchParams } = new URL(request.url);
        const auctionId = searchParams.get('auctionId');

        if (!isValidObjectId(auctionId)) {
            return NextResponse.json({ error: 'Valid Auction ID required' }, { status: 400 });
        }

        await connectDB();

        const user = await User.findById(payload.userId).select('likedAuctions watchlist').lean();
        if (!user) {
            return NextResponse.json({ liked: false, watching: false });
        }

        const liked = (user.likedAuctions || []).some((id) => id.toString() === auctionId);
        const watching = (user.watchlist || []).some((id) => id.toString() === auctionId);

        return NextResponse.json({ liked, watching });
    } catch (error) {
        console.error('Check status error:', error);
        return NextResponse.json({ liked: false, watching: false });
    }
}
