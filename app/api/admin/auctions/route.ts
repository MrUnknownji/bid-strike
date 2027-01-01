import { NextRequest, NextResponse } from 'next/server';
import connectDB from '@/lib/db/database';
import Auction from '@/lib/db/Auction';
import { requireAdmin } from '@/lib/middleware/auth';
import { escapeRegex, isValidObjectId, parseBoundedInt } from '@/lib/utils/security';

const ALLOWED_STATUSES = new Set(['draft', 'scheduled', 'active', 'ended', 'sold', 'cancelled']);

export async function GET(request: NextRequest) {
    try {
        const auth = await requireAdmin(request);
        if ('error' in auth) return auth.error;

        await connectDB();

        const { searchParams } = new URL(request.url);
        const page = parseBoundedInt(searchParams.get('page'), 1, 1, 500);
        const limit = parseBoundedInt(searchParams.get('limit'), 20, 1, 100);
        const status = searchParams.get('status') || '';
        const search = (searchParams.get('search') || '').trim().slice(0, 80);

        const query: Record<string, unknown> = {};
        if (status && ALLOWED_STATUSES.has(status)) query.status = status;
        if (search) query.title = { $regex: escapeRegex(search), $options: 'i' };

        const [total, auctions] = await Promise.all([
            Auction.countDocuments(query),
            Auction.find(query)
                .populate('seller', 'username')
                .populate('category', 'name')
                .select('title currentPrice status isFeatured startTime endTime createdAt images')
                .sort('-createdAt')
                .skip((page - 1) * limit)
                .limit(limit)
                .lean(),
        ]);

        return NextResponse.json({
            auctions,
            pagination: {
                page,
                limit,
                total,
                pages: Math.ceil(total / limit),
            },
        });
    } catch (error) {
        console.error('Admin get auctions error:', error);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}

export async function PUT(request: NextRequest) {
    try {
        const auth = await requireAdmin(request);
        if ('error' in auth) return auth.error;

        await connectDB();
        const body = await request.json().catch(() => null);
        const auctionId = body?.auctionId;
        const action = body?.action;

        if (!isValidObjectId(auctionId) || typeof action !== 'string') {
            return NextResponse.json({ error: 'Valid Auction ID and action are required' }, { status: 400 });
        }

        let update: Record<string, unknown> = {};
        switch (action) {
            case 'feature':
                update = { isFeatured: true };
                break;
            case 'unfeature':
                update = { isFeatured: false };
                break;
            case 'cancel':
                update = { status: 'cancelled' };
                break;
            default:
                return NextResponse.json({ error: 'Invalid action' }, { status: 400 });
        }

        const auction = await Auction.findByIdAndUpdate(auctionId, update, { new: true })
            .select('title status isFeatured');

        if (!auction) {
            return NextResponse.json({ error: 'Auction not found' }, { status: 404 });
        }

        return NextResponse.json({ message: 'Auction updated', auction });
    } catch (error) {
        console.error('Admin update auction error:', error);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}

export async function DELETE(request: NextRequest) {
    try {
        const auth = await requireAdmin(request);
        if ('error' in auth) return auth.error;

        await connectDB();
        const { searchParams } = new URL(request.url);
        const auctionId = searchParams.get('id');

        if (!isValidObjectId(auctionId)) {
            return NextResponse.json({ error: 'Valid Auction ID is required' }, { status: 400 });
        }

        const auction = await Auction.findByIdAndDelete(auctionId);
        if (!auction) {
            return NextResponse.json({ error: 'Auction not found' }, { status: 404 });
        }

        return NextResponse.json({ message: 'Auction deleted' });
    } catch (error) {
        console.error('Admin delete auction error:', error);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
