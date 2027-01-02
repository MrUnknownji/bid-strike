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

        const likedArray = auth.user.likedAuctions || [];
        const alreadyLiked = likedArray.some((id) => id.toString() === auctionId);
        const auctionObjectId = new mongoose.Types.ObjectId(auctionId);

        const updatedUser = await User.findByIdAndUpdate(
            auth.user._id,
            alreadyLiked
                ? { $pull: { likedAuctions: auctionObjectId } }
                : { $addToSet: { likedAuctions: auctionObjectId } },
            { new: true }
        ).select('likedAuctions');

        return NextResponse.json({
            liked: !alreadyLiked,
            likeCount: updatedUser?.likedAuctions?.length || 0,
        });
    } catch (error) {
        console.error('Like toggle error:', error);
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
                path: 'likedAuctions',
                select: 'title images currentPrice endTime status totalBids',
                model: 'Auction',
            })
            .lean();

        const auctions = (user?.likedAuctions || []).filter(Boolean);
        return NextResponse.json({ auctions });
    } catch (error) {
        console.error('Get liked auctions error:', error);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
