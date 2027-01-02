import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import connectDB from '@/lib/db/database';
import Auction from '@/lib/db/Auction';
import Category from '@/lib/db/Category';
import User from '@/lib/db/User';
import { getAuthenticatedUser } from '@/lib/middleware/auth';
import { updateAuctionStatuses } from '@/lib/services/auction-updater';
import {
    checkRateLimit,
    escapeRegex,
    isSafeHttpUrl,
    isValidObjectId,
    parseBoundedInt,
} from '@/lib/utils/security';

const ALLOWED_SORTS: Record<string, string> = {
    '-createdAt': '-createdAt',
    createdAt: 'createdAt',
    currentPrice: 'currentPrice',
    '-currentPrice': '-currentPrice',
    '-totalBids': '-totalBids',
    endTime: 'endTime',
    '-endTime': '-endTime',
};

const ALLOWED_STATUSES = new Set(['active', 'scheduled', 'ended', 'sold', 'all']);
const ALLOWED_CONDITIONS = new Set(['new', 'like-new', 'good', 'fair', 'poor']);

const createAuctionSchema = z.object({
    title: z.string().trim().min(3, 'Title must be at least 3 characters').max(140, 'Title is too long'),
    description: z.string().trim().min(10, 'Description must be at least 10 characters').max(5000),
    category: z.string().optional(),
    condition: z.enum(['new', 'like-new', 'good', 'fair', 'poor']).default('good'),
    images: z
        .array(z.string().refine((url) => isSafeHttpUrl(url) || url.startsWith('/'), 'Invalid image URL'))
        .max(10)
        .default([]),
    thumbnailIndex: z.coerce.number().int().min(0).max(9).optional(),
    startingPrice: z.coerce.number().finite().positive('Starting price must be greater than 0'),
    reservePrice: z.coerce.number().finite().positive().optional(),
    buyNowPrice: z.coerce.number().finite().positive().optional(),
    bidIncrement: z.coerce.number().finite().min(1, 'Bid increment must be at least $1').default(1),
    startTime: z.union([z.string(), z.date()]),
    endTime: z.union([z.string(), z.date()]),
    tags: z.array(z.string().trim().max(32)).max(10).default([]),
    location: z
        .object({
            city: z.string().trim().max(80).optional(),
            state: z.string().trim().max(80).optional(),
            country: z.string().trim().max(80).optional(),
        })
        .optional(),
    shippingInfo: z
        .object({
            available: z.boolean().default(false),
            cost: z.coerce.number().finite().min(0).optional(),
            estimatedDays: z.coerce.number().int().min(1).max(60).optional(),
        })
        .optional(),
    autoExtend: z.boolean().default(true),
});

export async function GET(request: NextRequest) {
    try {
        await connectDB();
        await updateAuctionStatuses();

        const { searchParams } = new URL(request.url);
        const page = parseBoundedInt(searchParams.get('page'), 1, 1, 500);
        const limit = parseBoundedInt(searchParams.get('limit'), 12, 1, 48);
        const status = searchParams.get('status');
        const category = searchParams.get('category');
        const subcategory = searchParams.get('subcategory');
        const search = searchParams.get('search')?.trim();
        const rawSort = searchParams.get('sort') || 'endTime';
        const sort = ALLOWED_SORTS[rawSort] || '-createdAt';
        const minPrice = searchParams.get('minPrice');
        const maxPrice = searchParams.get('maxPrice');
        const condition = searchParams.get('condition');
        const featured = searchParams.get('featured');

        const query: Record<string, unknown> = {};

        if (status && ALLOWED_STATUSES.has(status)) {
            if (status === 'all') {
                query.status = { $in: ['active', 'scheduled', 'ended', 'sold'] };
            } else {
                query.status = status;
            }
        } else {
            query.status = { $in: ['active', 'scheduled'] };
        }

        if (featured === 'true') {
            query.isFeatured = true;
        }

        if (subcategory && isValidObjectId(subcategory)) {
            query.category = subcategory;
        } else if (category && isValidObjectId(category)) {
            const subcategories = await Category.find({ parent: category }).select('_id').lean();
            const categoryIds = [category, ...subcategories.map((s) => s._id)];
            query.category = { $in: categoryIds };
        }

        if (minPrice || maxPrice) {
            const priceFilter: Record<string, number> = {};
            if (minPrice !== null && minPrice !== '') {
                const parsedMin = Number.parseFloat(minPrice);
                if (Number.isFinite(parsedMin) && parsedMin >= 0) priceFilter.$gte = parsedMin;
            }
            if (maxPrice !== null && maxPrice !== '') {
                const parsedMax = Number.parseFloat(maxPrice);
                if (Number.isFinite(parsedMax) && parsedMax >= 0) priceFilter.$lte = parsedMax;
            }
            if (Object.keys(priceFilter).length > 0) {
                query.currentPrice = priceFilter;
            }
        }

        if (condition && ALLOWED_CONDITIONS.has(condition)) {
            query.condition = condition;
        }

        if (search) {
            const safePattern = escapeRegex(search.slice(0, 80));
            const categoryMatches = await Category.find({
                $or: [
                    { name: { $regex: safePattern, $options: 'i' } },
                    { slug: { $regex: safePattern, $options: 'i' } },
                ],
            })
                .select('_id')
                .lean();

            const orConditions: Record<string, unknown>[] = [
                { title: { $regex: safePattern, $options: 'i' } },
                { description: { $regex: safePattern, $options: 'i' } },
                { tags: { $regex: safePattern, $options: 'i' } },
            ];

            if (categoryMatches.length > 0) {
                orConditions.push({ category: { $in: categoryMatches.map((c) => c._id) } });
            }

            query.$or = orConditions;
        }

        const [total, rawAuctions] = await Promise.all([
            Auction.countDocuments(query),
            Auction.find(query)
                .populate('seller', 'username avatar rating')
                .populate('category', 'name slug parent')
                .sort(sort)
                .skip((page - 1) * limit)
                .limit(limit)
                .lean(),
        ]);

        // Strip secret reservePrice and internal fields from public catalog responses
        const auctions = rawAuctions.map((doc) => {
            const record = doc as unknown as Record<string, unknown>;
            const reservePrice =
                typeof record.reservePrice === 'number' ? record.reservePrice : undefined;
            const totalBids = Number(record.totalBids || 0);
            const currentPrice = Number(record.currentPrice || 0);
            const safe = { ...record };
            delete safe.reservePrice;
            delete safe.activeProxy;
            delete safe.settlementGeneration;
            delete safe.settlementKey;
            delete safe.settlementLeaseExpiresAt;
            delete safe.settlementSessionId;
            delete safe.settlementSessionUrl;
            return {
                ...safe,
                hasReserve: Boolean(reservePrice),
                reserveMet: !reservePrice || (totalBids > 0 && currentPrice >= reservePrice),
            };
        });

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
        console.error('Get auctions error:', error);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}

export async function POST(request: NextRequest) {
    try {
        const rateLimitRes = checkRateLimit(request, 'auctions:create', 20, 60_000);
        if (rateLimitRes) return rateLimitRes;

        const auth = await getAuthenticatedUser(request);
        if ('error' in auth) return auth.error;

        const body = await request.json().catch(() => null);
        const parsed = createAuctionSchema.safeParse(body);
        if (!parsed.success) {
            return NextResponse.json(
                { error: parsed.error.issues[0]?.message || 'Invalid auction data' },
                { status: 400 }
            );
        }

        const data = parsed.data;
        if (data.category && !isValidObjectId(data.category)) {
            return NextResponse.json({ error: 'Invalid category selected' }, { status: 400 });
        }

        const now = new Date();
        const start = new Date(data.startTime);
        const end = new Date(data.endTime);

        if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
            return NextResponse.json({ error: 'Invalid start or end time' }, { status: 400 });
        }

        if (end <= start) {
            return NextResponse.json(
                { error: 'End time must be after start time' },
                { status: 400 }
            );
        }

        if (end <= now) {
            return NextResponse.json(
                { error: 'End time must be in the future' },
                { status: 400 }
            );
        }

        if (data.reservePrice !== undefined && data.reservePrice < data.startingPrice) {
            return NextResponse.json(
                { error: 'Reserve price must be greater than or equal to starting price' },
                { status: 400 }
            );
        }

        if (data.buyNowPrice !== undefined && data.buyNowPrice <= data.startingPrice) {
            return NextResponse.json(
                { error: 'Buy Now price must be higher than starting price' },
                { status: 400 }
            );
        }

        if (
            data.buyNowPrice !== undefined &&
            data.reservePrice !== undefined &&
            data.buyNowPrice < data.reservePrice
        ) {
            return NextResponse.json(
                { error: 'Buy Now price must be greater than or equal to reserve price' },
                { status: 400 }
            );
        }

        const orderedImages = [...data.images];
        if (
            data.thumbnailIndex !== undefined &&
            data.thumbnailIndex > 0 &&
            data.thumbnailIndex < orderedImages.length
        ) {
            const [thumb] = orderedImages.splice(data.thumbnailIndex, 1);
            orderedImages.unshift(thumb);
        }

        const status = start <= now ? 'active' : 'scheduled';

        await connectDB();

        const auction = await Auction.create({
            title: data.title,
            description: data.description,
            category: data.category || undefined,
            condition: data.condition,
            images: orderedImages,
            seller: auth.user._id,
            startingPrice: Math.round(data.startingPrice * 100) / 100,
            reservePrice:
                data.reservePrice !== undefined
                    ? Math.round(data.reservePrice * 100) / 100
                    : undefined,
            currentPrice: Math.round(data.startingPrice * 100) / 100,
            buyNowPrice:
                data.buyNowPrice !== undefined
                    ? Math.round(data.buyNowPrice * 100) / 100
                    : undefined,
            bidIncrement: Math.round(data.bidIncrement * 100) / 100,
            startTime: start,
            endTime: end,
            status,
            tags: data.tags,
            location: data.location,
            shippingInfo: data.shippingInfo,
            autoExtend: data.autoExtend,
        });

        await User.findByIdAndUpdate(auth.user._id, { $inc: { totalAuctionsListed: 1 } }).catch(() => {});

        return NextResponse.json({ message: 'Auction created', auction }, { status: 201 });
    } catch (error) {
        console.error('Create auction error:', error);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
