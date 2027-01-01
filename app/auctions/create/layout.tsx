import type { Metadata } from 'next';

export const metadata: Metadata = {
    title: 'Create Auction',
    robots: { index: false, follow: false },
};

export default function CreateAuctionLayout({ children }: { children: React.ReactNode }) {
    return children;
}
