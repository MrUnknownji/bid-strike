import type { MetadataRoute } from 'next';
import connectDB from '@/lib/db/database';
import Auction from '@/lib/db/Auction';

const SITE_URL = (
    process.env.NEXT_PUBLIC_APP_URL ||
    (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : 'https://bid-strike.vercel.app')
).replace(/\/$/, '');

export const dynamic = 'force-dynamic';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
    const staticRoutes: MetadataRoute.Sitemap = [
        {
            url: `${SITE_URL}/`,
            lastModified: new Date(),
            changeFrequency: 'hourly',
            priority: 1,
        },
        {
            url: `${SITE_URL}/auctions`,
            lastModified: new Date(),
            changeFrequency: 'hourly',
            priority: 0.9,
        },
        {
            url: `${SITE_URL}/faq`,
            lastModified: new Date(),
            changeFrequency: 'monthly',
            priority: 0.6,
        },
        {
            url: `${SITE_URL}/contact`,
            lastModified: new Date(),
            changeFrequency: 'monthly',
            priority: 0.5,
        },
        {
            url: `${SITE_URL}/terms`,
            lastModified: new Date(),
            changeFrequency: 'yearly',
            priority: 0.3,
        },
        {
            url: `${SITE_URL}/privacy`,
            lastModified: new Date(),
            changeFrequency: 'yearly',
            priority: 0.3,
        },
    ];

    try {
        if (!process.env.MONGODB_URI) {
            return staticRoutes;
        }
        await connectDB();
        const auctions = await Auction.find({
            status: { $in: ['active', 'scheduled', 'sold', 'ended'] },
        })
            .select('_id updatedAt status')
            .sort('-updatedAt')
            .limit(200)
            .lean();

        const auctionRoutes: MetadataRoute.Sitemap = auctions.map((auction) => ({
            url: `${SITE_URL}/auctions/${auction._id.toString()}`,
            lastModified: auction.updatedAt || new Date(),
            changeFrequency: auction.status === 'active' ? 'hourly' : 'weekly',
            priority: auction.status === 'active' ? 0.8 : 0.5,
        }));

        return [...staticRoutes, ...auctionRoutes];
    } catch {
        return staticRoutes;
    }
}
