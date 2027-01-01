import type { Metadata } from 'next';

export const metadata: Metadata = {
    title: 'Contact Support',
    description: 'Reach out to the BidStrike team with questions, bug reports, or marketplace feedback.',
    alternates: { canonical: '/contact' },
};

export default function ContactLayout({ children }: { children: React.ReactNode }) {
    return children;
}
