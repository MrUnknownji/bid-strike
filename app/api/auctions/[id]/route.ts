import { NextRequest, NextResponse } from 'next/server';
import connectDB from '@/lib/db/database';
import Auction from '@/lib/db/Auction';
import { getAuthenticatedUser } from '@/lib/middleware/auth';
import { updateAuctionStatuses } from '@/lib/services/auction-updater';
import { isSafeHttpUrl, isValidObjectId } from '@/lib/utils/security';

const EDIT_BUFFER_MINUTES = 30;

export async function GET(
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const { id } = await params;
        if (!isValidObjectId(id)) {
            return NextResponse.json({ error: 'Invalid auction ID' }, { status: 400 });
        }

        await connectDB();
        await updateAuctionStatuses();

        const auction = await Auction.findByIdAndUpdate(
            id,
            { $inc: { viewCount: 1 } },
            { new: true }
        )
            .populate('seller', 'username avatar rating totalReviews')
            .populate('category', 'name slug parent')
            .populate('winner', 'username avatar')
            .lean();

        if (!auction) {
            return NextResponse.json({ error: 'Auction not found' }, { status: 404 });
        }

        const reserveMet =
            !auction.reservePrice ||
            (auction.totalBids > 0 && auction.currentPrice >= auction.reservePrice);

        // Do not expose secret reservePrice number publicly; only expose boolean reserve state
        const publicAuction = {
            ...auction,
            hasReserve: Boolean(auction.reservePrice),
            reserveMet,
            reservePrice: undefined,
        };

        return NextResponse.json({ auction: publicAuction });
    } catch (error) {
        console.error('Get auction error:', error);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}

export async function PUT(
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
        const body = await request.json().catch(() => null);
        if (!body || typeof body !== 'object') {
            return NextResponse.json({ error: 'Invalid payload' }, { status: 400 });
        }

        const auction = await Auction.findById(id);
        if (!auction) {
            return NextResponse.json({ error: 'Auction not found' }, { status: 404 });
        }

        if (auction.seller.toString() !== auth.user._id.toString() && auth.user.role !== 'admin') {
            return NextResponse.json({ error: 'Not authorized' }, { status: 403 });
        }

        const now = new Date();
        const startTime = new Date(auction.startTime);
        const minutesUntilStart = (startTime.getTime() - now.getTime()) / (1000 * 60);

        if (auction.status === 'ended' || auction.status === 'sold' || auction.status === 'cancelled') {
            return NextResponse.json({ error: 'Cannot edit closed auction' }, { status: 400 });
        }

        if (auction.status === 'active') {
            if (auction.totalBids > 0) {
                return NextResponse.json(
                    { error: 'Cannot edit auction with active bids' },
                    { status: 400 }
                );
            }
            return NextResponse.json(
                { error: 'Cannot edit live auction. Cancel or delete it first if no bids exist.' },
                { status: 400 }
            );
        }

        if (auction.status === 'scheduled' && minutesUntilStart < EDIT_BUFFER_MINUTES) {
            return NextResponse.json(
                { error: `Cannot edit within ${EDIT_BUFFER_MINUTES} minutes of start time` },
                { status: 400 }
            );
        }

        const allowedFields = [
            'title',
            'description',
            'condition',
            'images',
            'category',
            'startingPrice',
            'bidIncrement',
            'startTime',
            'endTime',
            'autoExtend',
        ] as const;

        const updates: Record<string, unknown> = {};
        for (const field of allowedFields) {
            if (body[field] !== undefined) {
                updates[field] = body[field];
            }
        }

        if (updates.category && !isValidObjectId(String(updates.category))) {
            return NextResponse.json({ error: 'Invalid category ID' }, { status: 400 });
        }

        if (Array.isArray(updates.images)) {
            const safeImages = updates.images.filter(
                (url): url is string =>
                    typeof url === 'string' && (isSafeHttpUrl(url) || url.startsWith('/'))
            );
            const thumbIdx =
                typeof body.thumbnailIndex === 'number' ? body.thumbnailIndex : 0;
            if (thumbIdx > 0 && thumbIdx < safeImages.length) {
                const [thumb] = safeImages.splice(thumbIdx, 1);
                safeImages.unshift(thumb);
            }
            updates.images = safeImages;
        }

        if (updates.startTime) {
            const newStart = new Date(updates.startTime as string);
            const bufferTime = new Date(now.getTime() + EDIT_BUFFER_MINUTES * 60 * 1000);
            if (Number.isNaN(newStart.getTime()) || newStart < bufferTime) {
                return NextResponse.json(
                    { error: `Start time must be at least ${EDIT_BUFFER_MINUTES} minutes from now` },
                    { status: 400 }
                );
            }
            updates.startTime = newStart;
        }

        const effectiveStart = (updates.startTime as Date | undefined) || auction.startTime;
        if (updates.endTime) {
            const newEnd = new Date(updates.endTime as string);
            if (Number.isNaN(newEnd.getTime()) || newEnd <= effectiveStart) {
                return NextResponse.json(
                    { error: 'End time must be after start time' },
                    { status: 400 }
                );
            }
            updates.endTime = newEnd;
        }

        if (updates.startingPrice !== undefined) {
            const parsedPrice = Number(updates.startingPrice);
            if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
                return NextResponse.json({ error: 'Invalid starting price' }, { status: 400 });
            }
            updates.startingPrice = Math.round(parsedPrice * 100) / 100;
            updates.currentPrice = updates.startingPrice;
        }

        const updated = await Auction.findByIdAndUpdate(id, updates, { new: true });
        return NextResponse.json({ message: 'Auction updated', auction: updated });
    } catch (error) {
        console.error('Update auction error:', error);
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
        const auction = await Auction.findById(id);
        if (!auction) {
            return NextResponse.json({ error: 'Auction not found' }, { status: 404 });
        }

        if (auction.seller.toString() !== auth.user._id.toString() && auth.user.role !== 'admin') {
            return NextResponse.json({ error: 'Not authorized' }, { status: 403 });
        }

        if ((auction.status === 'active' && auction.totalBids > 0) || auction.status === 'sold') {
            return NextResponse.json(
                { error: 'Cannot delete an auction with active bids or a completed sale' },
                { status: 400 }
            );
        }

        await Auction.findByIdAndDelete(id);
        return NextResponse.json({ message: 'Auction deleted' });
    } catch (error) {
        console.error('Delete auction error:', error);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
