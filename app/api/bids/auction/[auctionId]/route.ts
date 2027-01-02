import { NextRequest, NextResponse } from 'next/server';
import connectDB from '@/lib/db/database';
import Bid from '@/lib/db/Bid';
import { reconcilePendingBids } from '@/lib/services/bidEngine';
import { isValidObjectId } from '@/lib/utils/security';

export async function GET(
    request: NextRequest,
    { params }: { params: Promise<{ auctionId: string }> }
) {
    try {
        const { auctionId } = await params;
        if (!isValidObjectId(auctionId)) {
            return NextResponse.json({ error: 'Invalid auction ID' }, { status: 400 });
        }

        await connectDB();
        await reconcilePendingBids(auctionId);

        // Strictly exclude private fields (maxAutoBidAmount, ipAddress) from public history
        const bids = await Bid.find({ auction: auctionId })
            .select('auction bidder amount seq isAutoBid timestamp isWinning createdAt')
            .populate('bidder', 'username avatar')
            .sort({ amount: -1, seq: -1, createdAt: 1 })
            .limit(50)
            .lean();

        return NextResponse.json({ bids });
    } catch (error) {
        console.error('Get bid history error:', error);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
