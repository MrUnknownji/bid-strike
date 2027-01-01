import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import connectDB from '@/lib/db/database';
import Review from '@/lib/db/Review';
import User from '@/lib/db/User';
import Auction from '@/lib/db/Auction';
import { getAuthenticatedUser } from '@/lib/middleware/auth';
import { isValidObjectId, parseBoundedInt } from '@/lib/utils/security';

const createReviewSchema = z.object({
    revieweeId: z.string().min(1),
    auctionId: z.string().min(1),
    rating: z.coerce.number().int().min(1).max(5),
    comment: z.string().trim().max(1000).optional(),
});

export async function GET(request: NextRequest) {
    try {
        await connectDB();

        const { searchParams } = new URL(request.url);
        const userId = searchParams.get('userId');
        const page = parseBoundedInt(searchParams.get('page'), 1, 1, 200);
        const limit = parseBoundedInt(searchParams.get('limit'), 10, 1, 50);

        if (!isValidObjectId(userId)) {
            return NextResponse.json({ error: 'Valid User ID is required' }, { status: 400 });
        }

        const [total, reviews, user] = await Promise.all([
            Review.countDocuments({ reviewee: userId }),
            Review.find({ reviewee: userId })
                .populate('reviewer', 'username avatar')
                .populate('auction', 'title images')
                .sort('-createdAt')
                .skip((page - 1) * limit)
                .limit(limit)
                .lean(),
            User.findById(userId).select('rating totalReviews').lean(),
        ]);

        return NextResponse.json({
            reviews,
            averageRating: user?.rating || 0,
            totalReviews: user?.totalReviews || 0,
            pagination: { page, limit, total, pages: Math.ceil(total / limit) },
        });
    } catch (error) {
        console.error('Get reviews error:', error);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}

export async function POST(request: NextRequest) {
    try {
        const auth = await getAuthenticatedUser(request);
        if ('error' in auth) return auth.error;

        const body = await request.json().catch(() => null);
        const parsed = createReviewSchema.safeParse(body);
        if (!parsed.success) {
            return NextResponse.json(
                { error: parsed.error.issues[0]?.message || 'Invalid review data' },
                { status: 400 }
            );
        }

        const { revieweeId, auctionId, rating, comment } = parsed.data;
        if (!isValidObjectId(revieweeId) || !isValidObjectId(auctionId)) {
            return NextResponse.json({ error: 'Invalid user or auction ID' }, { status: 400 });
        }

        const reviewerId = auth.user._id.toString();
        if (reviewerId === revieweeId) {
            return NextResponse.json({ error: 'You cannot review yourself' }, { status: 400 });
        }

        await connectDB();

        const auction = await Auction.findById(auctionId).select('seller winner status');
        if (!auction) {
            return NextResponse.json({ error: 'Auction not found' }, { status: 404 });
        }

        if (auction.status !== 'sold' && auction.status !== 'ended') {
            return NextResponse.json(
                { error: 'Reviews can only be submitted after an auction completes' },
                { status: 400 }
            );
        }

        const sellerId = auction.seller.toString();
        const winnerId = auction.winner?.toString();

        const isValidCounterparty =
            (reviewerId === winnerId && revieweeId === sellerId) ||
            (reviewerId === sellerId && winnerId !== undefined && revieweeId === winnerId);

        if (!isValidCounterparty) {
            return NextResponse.json(
                { error: 'Only the winning bidder and seller can review each other for this auction' },
                { status: 403 }
            );
        }

        const existing = await Review.findOne({
            reviewer: reviewerId,
            auction: auctionId,
        });

        if (existing) {
            return NextResponse.json(
                { error: 'You have already reviewed this transaction' },
                { status: 400 }
            );
        }

        const review = await Review.create({
            reviewer: reviewerId,
            reviewee: revieweeId,
            auction: auctionId,
            rating,
            comment,
        });

        const aggregate = await Review.aggregate([
            { $match: { reviewee: review.reviewee } },
            { $group: { _id: '$reviewee', avgRating: { $avg: '$rating' }, count: { $sum: 1 } } },
        ]);

        const avgRating = aggregate[0]?.avgRating ?? rating;
        const count = aggregate[0]?.count ?? 1;

        await User.findByIdAndUpdate(revieweeId, {
            rating: Math.round(avgRating * 10) / 10,
            totalReviews: count,
        });

        return NextResponse.json({ message: 'Review submitted', review }, { status: 201 });
    } catch (error) {
        console.error('Create review error:', error);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
