import { NextRequest, NextResponse } from 'next/server';
import mongoose from 'mongoose';
import connectDB from '@/lib/db/database';
import User from '@/lib/db/User';
import Auction from '@/lib/db/Auction';
import { getAuthenticatedUser } from '@/lib/middleware/auth';
import { isValidObjectId } from '@/lib/utils/security';

export async function POST(
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const auth = await getAuthenticatedUser(request);
        if ('error' in auth) return auth.error;

        const { id } = await params;
        if (!isValidObjectId(id)) {
            return NextResponse.json({ error: 'Invalid auction ID' }, { status: 400 });
        }

        await connectDB();

        const auctionExists = await Auction.exists({ _id: id });
        if (!auctionExists) {
            return NextResponse.json({ error: 'Auction not found' }, { status: 404 });
        }

        const alreadyWatching = (auth.user.watchlist || []).some((w) => w.toString() === id);
        if (alreadyWatching) {
            return NextResponse.json({ message: 'Already in watchlist', watching: true });
        }

        await Promise.all([
            User.findByIdAndUpdate(auth.user._id, {
                $addToSet: { watchlist: new mongoose.Types.ObjectId(id) },
            }),
            Auction.findByIdAndUpdate(id, { $inc: { watchCount: 1 } }),
        ]);

        return NextResponse.json({ message: 'Added to watchlist', watching: true }, { status: 201 });
    } catch (error) {
        console.error('Add to watchlist error:', error);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}

export async function DELETE(
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const auth = await getAuthenticatedUser(request);
        if ('error' in auth) return auth.error;

        const { id } = await params;
        if (!isValidObjectId(id)) {
            return NextResponse.json({ error: 'Invalid auction ID' }, { status: 400 });
        }

        await connectDB();

        const wasWatching = (auth.user.watchlist || []).some((w) => w.toString() === id);
        if (wasWatching) {
            await Promise.all([
                User.findByIdAndUpdate(auth.user._id, {
                    $pull: { watchlist: new mongoose.Types.ObjectId(id) },
                }),
                Auction.findByIdAndUpdate(id, { $inc: { watchCount: -1 } }),
            ]);
        }

        return NextResponse.json({ message: 'Removed from watchlist', watching: false });
    } catch (error) {
        console.error('Remove from watchlist error:', error);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
