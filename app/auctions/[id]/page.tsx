import type { Metadata } from 'next';
import AuctionDetailClient from '@/components/auction/AuctionDetailClient';
import { getPublicAuctionById } from '@/lib/services/publicCatalog';

export const dynamic = 'force-dynamic';

const SITE_URL = (
    process.env.NEXT_PUBLIC_APP_URL ||
    (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : 'https://bid-strike.vercel.app')
).replace(/\/$/, '');

export async function generateMetadata({
    params,
}: {
    params: Promise<{ id: string }>;
}): Promise<Metadata> {
    const { id } = await params;
    const auction = await getPublicAuctionById(id);

    if (!auction) {
        return {
            title: 'Auction Lot',
            robots: { index: false, follow: false },
        };
    }

    const description =
        auction.description.length > 155
            ? `${auction.description.slice(0, 152).trim()}...`
            : auction.description;

    return {
        title: auction.title,
        description,
        alternates: {
            canonical: `/auctions/${auction._id}`,
        },
        openGraph: {
            title: `${auction.title} — BidStrike Auction`,
            description,
            url: `/auctions/${auction._id}`,
            images: auction.images[0] ? [{ url: auction.images[0], alt: auction.title }] : undefined,
        },
    };
}

export default async function AuctionDetailPage({
    params,
}: {
    params: Promise<{ id: string }>;
}) {
    const { id } = await params;
    const initialAuction = await getPublicAuctionById(id);

    const productJsonLd = initialAuction
        ? {
              '@context': 'https://schema.org',
              '@type': 'Product',
              name: initialAuction.title,
              description: initialAuction.description,
              image: initialAuction.images.length > 0 ? initialAuction.images : undefined,
              category: initialAuction.category?.name,
              offers: {
                  '@type': 'Offer',
                  url: `${SITE_URL}/auctions/${initialAuction._id}`,
                  priceCurrency: 'USD',
                  price: initialAuction.currentPrice.toFixed(2),
                  availability:
                      initialAuction.status === 'active' || initialAuction.status === 'scheduled'
                          ? 'https://schema.org/InStock'
                          : 'https://schema.org/SoldOut',
                  seller: {
                      '@type': 'Person',
                      name: initialAuction.seller.username,
                  },
              },
          }
        : null;

    return (
        <>
            {productJsonLd && (
                <script
                    type="application/ld+json"
                    dangerouslySetInnerHTML={{ __html: JSON.stringify(productJsonLd) }}
                />
            )}
            <AuctionDetailClient id={id} initialAuction={initialAuction} />
        </>
    );
}
