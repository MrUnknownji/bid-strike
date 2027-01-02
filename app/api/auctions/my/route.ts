import { NextRequest, NextResponse } from 'next/server';
import connectDB from '@/lib/db/database';
import Auction from '@/lib/db/Auction';
import { getAuthenticatedUser } from '@/lib/middleware/auth';
import { updateAuctionStatuses } from '@/lib/services/auction-updater';
import { parseBoundedInt } from '@/lib/utils/security';

const ALLOWED_STATUSES = new Set(['draft', 'scheduled', 'active', 'ended', 'sold', 'cancelled']);

export async function GET(request: NextRequest) {
    try {
        const auth = await getAuthenticatedUser(request);
        if ('error' in auth) return auth.error;

        await connectDB();

        const { searchParams } = new URL(request.url);
        const status = searchParams.get('status');
        const limit = parseBoundedInt(searchParams.get('limit'), 50, 1, 100);

        await updateAuctionStatuses({ sellerId: auth.user._id.toString() });

        const query: Record<string, unknown> = { seller: auth.user._id };
        if (status && status !== 'all' && ALLOWED_STATUSES.has(status)) {
            query.status = status;
        }

        const [total, auctions] = await Promise.all([
            Auction.countDocuments({ seller: auth.user._id }),
            Auction.find(query)
                .populate('category', 'name slug')
                .populate('winner', 'username')
                .sort('-createdAt')
                .limit(limit)
                .lean(),
        ]);

        return NextResponse.json({ auctions, total });
    } catch (error) {
        console.error('Get my auctions error:', error);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
