import { NextRequest, NextResponse } from 'next/server';
import mongoose from 'mongoose';
import connectDB from '@/lib/db/database';
import User from '@/lib/db/User';
import Auction from '@/lib/db/Auction';
import { getAuthenticatedUser } from '@/lib/middleware/auth';
import { isValidObjectId } from '@/lib/utils/security';

export async function POST(request: NextRequest) {
    try {
        const auth = await getAuthenticatedUser(request);
        if ('error' in auth) return auth.error;

        const body = await request.json().catch(() => null);
        const auctionId = body?.auctionId;

        if (!isValidObjectId(auctionId)) {
            return NextResponse.json({ error: 'Valid Auction ID required' }, { status: 400 });
        }

        await connectDB();

        const auctionExists = await Auction.exists({ _id: auctionId });
        if (!auctionExists) {
            return NextResponse.json({ error: 'Auction not found' }, { status: 404 });
        }

        const watchlistArray = auth.user.watchlist || [];
        const alreadyWatching = watchlistArray.some((id) => id.toString() === auctionId);
        const auctionObjectId = new mongoose.Types.ObjectId(auctionId);

        const [updatedUser] = await Promise.all([
            User.findByIdAndUpdate(
                auth.user._id,
                alreadyWatching
                    ? { $pull: { watchlist: auctionObjectId } }
                    : { $addToSet: { watchlist: auctionObjectId } },
                { new: true }
            ).select('watchlist'),
            Auction.findByIdAndUpdate(auctionId, {
                $inc: { watchCount: alreadyWatching ? -1 : 1 },
            }),
        ]);

        return NextResponse.json({
            watching: !alreadyWatching,
            watchlistCount: updatedUser?.watchlist?.length || 0,
        });
    } catch (error) {
        console.error('Watchlist toggle error:', error);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}

export async function GET(request: NextRequest) {
    try {
        const auth = await getAuthenticatedUser(request);
        if ('error' in auth) return auth.error;

        await connectDB();

        const user = await User.findById(auth.user._id)
            .populate({
                path: 'watchlist',
                select: 'title images currentPrice endTime status totalBids',
                model: 'Auction',
            })
            .lean();

        const auctions = (user?.watchlist || []).filter(Boolean);
        return NextResponse.json({ auctions });
    } catch (error) {
        console.error('Get watchlist error:', error);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
