import connectDB from '@/lib/db/database';
import Auction from '@/lib/db/Auction';
import Category from '@/lib/db/Category';
import Bid from '@/lib/db/Bid';
import { updateAuctionStatuses } from '@/lib/services/auction-updater';
import { isValidObjectId } from '@/lib/utils/security';

export interface PublicAuctionSummary {
    _id: string;
    title: string;
    description: string;
    images: string[];
    startingPrice: number;
    currentPrice: number;
    buyNowPrice?: number;
    bidIncrement: number;
    startTime: string;
    endTime: string;
    status: string;
    condition: string;
    totalBids: number;
    viewCount: number;
    watchCount: number;
    isFeatured: boolean;
    autoExtend: boolean;
    hasReserve: boolean;
    reserveMet: boolean;
    shippingInfo?: {
        available: boolean;
        cost?: number;
        estimatedDays?: number;
    };
    seller: {
        _id: string;
        username: string;
        avatar?: string;
        rating?: number;
        totalReviews?: number;
    };
    category?: {
        _id: string;
        name: string;
        slug: string;
    };
    winner?: {
        _id: string;
        username: string;
        avatar?: string;
    };
}

export interface PublicCategory {
    _id: string;
    name: string;
    slug: string;
    subcategories: { _id: string; name: string; slug: string }[];
}

export interface CatalogSnapshot {
    featuredAuction: PublicAuctionSummary | null;
    liveAuctions: PublicAuctionSummary[];
    recentClosedAuctions: PublicAuctionSummary[];
    categories: PublicCategory[];
    stats: {
        activeLots: number;
        upcomingLots: number;
        totalBids: number;
        categoryCount: number;
    };
}

function serializeAuction(doc: Record<string, unknown>): PublicAuctionSummary {
    const seller = (doc.seller as Record<string, unknown>) || {};
    const category = doc.category as Record<string, unknown> | undefined;
    const winner = doc.winner as Record<string, unknown> | undefined;
    const reservePrice = typeof doc.reservePrice === 'number' ? doc.reservePrice : undefined;
    const currentPrice = Number(doc.currentPrice || 0);
    const totalBids = Number(doc.totalBids || 0);

    return {
        _id: String(doc._id),
        title: String(doc.title || ''),
        description: String(doc.description || ''),
        images: Array.isArray(doc.images) ? doc.images.map(String) : [],
        startingPrice: Number(doc.startingPrice || 0),
        currentPrice,
        buyNowPrice: typeof doc.buyNowPrice === 'number' ? doc.buyNowPrice : undefined,
        bidIncrement: Number(doc.bidIncrement || 1),
        startTime: doc.startTime ? new Date(doc.startTime as string | Date).toISOString() : new Date().toISOString(),
        endTime: doc.endTime ? new Date(doc.endTime as string | Date).toISOString() : new Date().toISOString(),
        status: String(doc.status || 'ended'),
        condition: String(doc.condition || 'good'),
        totalBids,
        viewCount: Number(doc.viewCount || 0),
        watchCount: Number(doc.watchCount || 0),
        isFeatured: Boolean(doc.isFeatured),
        autoExtend: Boolean(doc.autoExtend),
        hasReserve: reservePrice !== undefined && reservePrice > 0,
        reserveMet: !reservePrice || (totalBids > 0 && currentPrice >= reservePrice),
        shippingInfo: doc.shippingInfo
            ? {
                  available: Boolean((doc.shippingInfo as Record<string, unknown>).available),
                  cost: (doc.shippingInfo as Record<string, unknown>).cost as number | undefined,
                  estimatedDays: (doc.shippingInfo as Record<string, unknown>).estimatedDays as number | undefined,
              }
            : undefined,
        seller: {
            _id: seller._id ? String(seller._id) : '',
            username: String(seller.username || 'Seller'),
            avatar: typeof seller.avatar === 'string' ? seller.avatar : undefined,
            rating: typeof seller.rating === 'number' ? seller.rating : 0,
            totalReviews: typeof seller.totalReviews === 'number' ? seller.totalReviews : 0,
        },
        category: category?._id
            ? {
                  _id: String(category._id),
                  name: String(category.name || ''),
                  slug: String(category.slug || ''),
              }
            : undefined,
        winner: winner?._id
            ? {
                  _id: String(winner._id),
                  username: String(winner.username || ''),
                  avatar: typeof winner.avatar === 'string' ? winner.avatar : undefined,
              }
            : undefined,
    };
}

export async function getPublicCategories(): Promise<PublicCategory[]> {
    try {
        if (!process.env.MONGODB_URI) return [];
        await connectDB();

        const categories = await Category.find({ isActive: true })
            .sort({ order: 1, name: 1 })
            .lean();

        const parents = categories.filter((c) => !c.parent);
        return parents.map((parent) => ({
            _id: parent._id.toString(),
            name: parent.name,
            slug: parent.slug,
            subcategories: categories
                .filter((c) => c.parent && c.parent.toString() === parent._id.toString())
                .map((sub) => ({
                    _id: sub._id.toString(),
                    name: sub.name,
                    slug: sub.slug,
                })),
        }));
    } catch {
        return [];
    }
}

export async function getHomepageCatalog(): Promise<CatalogSnapshot> {
    const empty: CatalogSnapshot = {
        featuredAuction: null,
        liveAuctions: [],
        recentClosedAuctions: [],
        categories: [],
        stats: { activeLots: 0, upcomingLots: 0, totalBids: 0, categoryCount: 0 },
    };

    try {
        if (!process.env.MONGODB_URI) return empty;
        await connectDB();
        await updateAuctionStatuses();

        const [liveDocs, closedDocs, categories, activeLots, upcomingLots, totalBids] =
            await Promise.all([
                Auction.find({ status: { $in: ['active', 'scheduled'] } })
                    .populate('seller', 'username avatar rating')
                    .populate('category', 'name slug')
                    .sort({ isFeatured: -1, endTime: 1 })
                    .limit(8)
                    .lean(),
                Auction.find({ status: { $in: ['sold', 'ended'] } })
                    .populate('seller', 'username avatar rating')
                    .populate('category', 'name slug')
                    .sort({ endTime: -1 })
                    .limit(4)
                    .lean(),
                getPublicCategories(),
                Auction.countDocuments({ status: 'active' }),
                Auction.countDocuments({ status: 'scheduled' }),
                Bid.countDocuments(),
            ]);

        const liveAuctions = liveDocs.map((d) =>
            serializeAuction(d as unknown as Record<string, unknown>)
        );
        const recentClosedAuctions = closedDocs.map((d) =>
            serializeAuction(d as unknown as Record<string, unknown>)
        );

        const featuredAuction =
            liveAuctions.find((a) => a.isFeatured && a.status === 'active') ||
            liveAuctions.find((a) => a.status === 'active') ||
            liveAuctions[0] ||
            recentClosedAuctions[0] ||
            null;

        return {
            featuredAuction,
            liveAuctions,
            recentClosedAuctions,
            categories,
            stats: {
                activeLots,
                upcomingLots,
                totalBids,
                categoryCount: categories.length,
            },
        };
    } catch {
        return empty;
    }
}

export async function getPublicAuctionById(id: string): Promise<PublicAuctionSummary | null> {
    if (!isValidObjectId(id) || !process.env.MONGODB_URI) return null;

    try {
        await connectDB();
        await updateAuctionStatuses();

        const doc = await Auction.findById(id)
            .populate('seller', 'username avatar rating totalReviews')
            .populate('category', 'name slug parent')
            .populate('winner', 'username avatar')
            .lean();

        if (!doc) return null;
        return serializeAuction(doc as unknown as Record<string, unknown>);
    } catch {
        return null;
    }
}

export async function getInitialAuctionList(limit = 12): Promise<{
    auctions: PublicAuctionSummary[];
    total: number;
    pages: number;
}> {
    try {
        if (!process.env.MONGODB_URI) {
            return { auctions: [], total: 0, pages: 0 };
        }
        await connectDB();
        await updateAuctionStatuses();

        const query = { status: { $in: ['active', 'scheduled'] } };
        const [total, docs] = await Promise.all([
            Auction.countDocuments(query),
            Auction.find(query)
                .populate('seller', 'username avatar rating')
                .populate('category', 'name slug')
                .sort({ endTime: 1 })
                .limit(limit)
                .lean(),
        ]);

        return {
            auctions: docs.map((d) => serializeAuction(d as unknown as Record<string, unknown>)),
            total,
            pages: Math.ceil(total / limit),
        };
    } catch {
        return { auctions: [], total: 0, pages: 0 };
    }
}
