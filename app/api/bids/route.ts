import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import connectDB from '@/lib/db/database';
import Bid from '@/lib/db/Bid';
import { getAuthenticatedUser } from '@/lib/middleware/auth';
import { placeServerAuthoritativeBid } from '@/lib/services/bidEngine';
import { checkRateLimit, isValidObjectId } from '@/lib/utils/security';

const placeBidSchema = z.object({
    auctionId: z.string().min(1, 'Auction ID is required'),
    amount: z.coerce.number().finite().positive('Bid amount must be positive').optional(),
    maxAutoBidAmount: z.coerce.number().finite().positive().optional(),
    buyNow: z.boolean().optional(),
});

export async function POST(request: NextRequest) {
    try {
        const rateLimitRes = checkRateLimit(request, 'bids:post', 30, 60_000);
        if (rateLimitRes) return rateLimitRes;

        const auth = await getAuthenticatedUser(request);
        if ('error' in auth) return auth.error;

        const body = await request.json().catch(() => null);
        const parsed = placeBidSchema.safeParse(body);
        if (!parsed.success) {
            return NextResponse.json(
                { error: parsed.error.issues[0]?.message || 'Invalid bid payload' },
                { status: 400 }
            );
        }

        const { auctionId, amount, maxAutoBidAmount, buyNow } = parsed.data;
        if (!isValidObjectId(auctionId)) {
            return NextResponse.json({ error: 'Invalid auction ID' }, { status: 400 });
        }

        if (!buyNow && amount === undefined) {
            return NextResponse.json(
                { error: 'Auction ID and amount are required' },
                { status: 400 }
            );
        }

        await connectDB();

        const ipAddress =
            request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
            request.headers.get('x-real-ip') ||
            'unknown';

        const result = await placeServerAuthoritativeBid({
            auctionId,
            bidderId: auth.user._id.toString(),
            bidderUsername: auth.user.username,
            amount: amount ?? 0,
            maxAutoBidAmount,
            buyNow: Boolean(buyNow),
            ipAddress,
        });

        if (!result.ok) {
            return NextResponse.json(
                {
                    error: result.error,
                    ...(result.currentPrice !== undefined && { currentPrice: result.currentPrice }),
                    ...(result.minimumBid !== undefined && { minimumBid: result.minimumBid }),
                },
                { status: result.status }
            );
        }

        return NextResponse.json(
            {
                message: result.message,
                bid: result.bid,
                outbid: result.outbid,
                currentPrice: result.currentPrice,
                totalBids: result.totalBids,
                status: result.auctionStatus,
                endTime: result.endTime,
                extended: result.extended,
            },
            { status: result.status }
        );
    } catch (error) {
        console.error('Place bid error:', error);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}

export async function GET(request: NextRequest) {
    try {
        const auth = await getAuthenticatedUser(request);
        if ('error' in auth) return auth.error;

        await connectDB();

        const bids = await Bid.find({ bidder: auth.user._id })
            .select('auction amount isAutoBid maxAutoBidAmount timestamp isWinning createdAt')
            .populate('auction', 'title images currentPrice endTime status winner')
            .sort('-createdAt')
            .limit(50)
            .lean();

        return NextResponse.json({ bids });
    } catch (error) {
        console.error('Get my bids error:', error);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
