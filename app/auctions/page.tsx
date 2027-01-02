import type { Metadata } from 'next';
import AuctionsBrowser from '@/components/auction/AuctionsBrowser';
import { getInitialAuctionList, getPublicCategories } from '@/lib/services/publicCatalog';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
    title: 'Browse Live & Upcoming Auctions',
    description:
        'Search and filter active timed auctions by category, condition, price range, and closing time on BidStrike.',
    alternates: {
        canonical: '/auctions',
    },
};

export default async function AuctionsPage({
    searchParams,
}: {
    searchParams: Promise<{ search?: string; category?: string; status?: string; sort?: string }>;
}) {
    const params = await searchParams;
    const [initialList, initialCategories] = await Promise.all([
        getInitialAuctionList(12),
        getPublicCategories(),
    ]);

    return (
        <AuctionsBrowser
            initialAuctions={initialList.auctions}
            initialTotal={initialList.total}
            initialPages={initialList.pages}
            initialCategories={initialCategories}
            initialParams={params}
        />
    );
}
