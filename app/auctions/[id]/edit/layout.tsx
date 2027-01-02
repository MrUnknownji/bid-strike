import type { Metadata } from 'next';

export const metadata: Metadata = {
    title: 'Edit Auction',
    robots: { index: false, follow: false },
};

export default function EditAuctionLayout({ children }: { children: React.ReactNode }) {
    return children;
}
