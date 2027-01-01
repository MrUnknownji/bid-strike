import { NextRequest, NextResponse } from 'next/server';
import connectDB from '@/lib/db/database';
import User from '@/lib/db/User';
import Auction from '@/lib/db/Auction';
import { requireAdmin } from '@/lib/middleware/auth';
import { updateAuctionStatuses } from '@/lib/services/auction-updater';

export async function GET(request: NextRequest) {
    try {
        const auth = await requireAdmin(request);
        if ('error' in auth) return auth.error;

        await connectDB();
        await updateAuctionStatuses();

        const [totalUsers, totalAuctions, activeAuctions, completedAuctions, recentUsers, recentAuctions] =
            await Promise.all([
                User.countDocuments(),
                Auction.countDocuments(),
                Auction.countDocuments({ status: 'active' }),
                Auction.countDocuments({ status: 'sold' }),
                User.find().sort('-createdAt').limit(5).select('username email createdAt').lean(),
                Auction.find()
                    .sort('-createdAt')
                    .limit(5)
                    .populate('seller', 'username')
                    .select('title currentPrice status createdAt')
                    .lean(),
            ]);

        return NextResponse.json({
            stats: {
                totalUsers,
                totalAuctions,
                activeAuctions,
                completedAuctions,
            },
            recentUsers,
            recentAuctions,
        });
    } catch (error) {
        console.error('Admin stats error:', error);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
