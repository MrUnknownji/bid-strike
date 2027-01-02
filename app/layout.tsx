import type { Metadata } from 'next';
import { IBM_Plex_Mono, Plus_Jakarta_Sans, Space_Grotesk } from 'next/font/google';
import './globals.css';
import { ThemeProvider } from '@/components/theme-provider';
import { AuthProvider } from '@/context/AuthContext';
import QueryProvider from '@/components/providers/QueryProvider';
import Header from '@/components/layout/Header';
import Footer from '@/components/layout/Footer';

const plusJakartaSans = Plus_Jakarta_Sans({
    weight: ['400', '500', '600', '700'],
    subsets: ['latin'],
    variable: '--font-jakarta',
    display: 'swap',
});

const spaceGrotesk = Space_Grotesk({
    weight: ['500', '600', '700'],
    subsets: ['latin'],
    variable: '--font-space-grotesk',
    display: 'swap',
});

const ibmPlexMono = IBM_Plex_Mono({
    weight: ['400', '500', '600', '700'],
    subsets: ['latin'],
    variable: '--font-ibm-plex-mono',
    display: 'swap',
});

const SITE_URL =
    process.env.NEXT_PUBLIC_APP_URL ||
    (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : 'https://bid-strike.vercel.app');

export const metadata: Metadata = {
    metadataBase: new URL(SITE_URL),
    title: {
        default: 'BidStrike — Timed Online Auctions & Real-Time Bidding Platform',
        template: '%s | BidStrike',
    },
    description:
        'BidStrike is a full-stack online auction marketplace featuring server-authoritative real-time bidding, private proxy auto-bidding, anti-sniping extensions, and verified seller listings.',
    keywords: [
        'BidStrike',
        'online auction platform',
        'real-time bidding',
        'timed auctions',
        'proxy auto-bidding',
        'collectibles auction',
        'electronics auction',
    ],
    authors: [{ name: 'BidStrike' }],
    creator: 'BidStrike',
    publisher: 'BidStrike',
    alternates: {
        canonical: '/',
    },
    openGraph: {
        type: 'website',
        locale: 'en_US',
        url: '/',
        siteName: 'BidStrike',
        title: 'BidStrike — Timed Online Auctions & Real-Time Bidding Platform',
        description:
            'Discover timed auctions with server-authoritative live bidding, private proxy ceilings, and instant outbid alerts.',
    },
    twitter: {
        card: 'summary_large_image',
        title: 'BidStrike — Timed Online Auctions & Real-Time Bidding',
        description:
            'Timed online auction marketplace with atomic bid concurrency, proxy auto-bidding, and live countdowns.',
    },
    robots: {
        index: true,
        follow: true,
    },
};

export default function RootLayout({
    children,
}: Readonly<{
    children: React.ReactNode;
}>) {
    const structuredData = {
        '@context': 'https://schema.org',
        '@graph': [
            {
                '@type': 'Organization',
                '@id': `${SITE_URL}/#organization`,
                name: 'BidStrike',
                url: SITE_URL,
                logo: `${SITE_URL}/icon.svg`,
                description:
                    'Full-stack timed online auction platform with real-time bidding, proxy auto-bidding, and anti-sniping protection.',
            },
            {
                '@type': 'WebSite',
                '@id': `${SITE_URL}/#website`,
                url: SITE_URL,
                name: 'BidStrike',
                publisher: { '@id': `${SITE_URL}/#organization` },
                potentialAction: {
                    '@type': 'SearchAction',
                    target: `${SITE_URL}/auctions?search={search_term_string}`,
                    'query-input': 'required name=search_term_string',
                },
            },
        ],
    };

    return (
        <html
            lang="en"
            suppressHydrationWarning
            className={`${plusJakartaSans.variable} ${spaceGrotesk.variable} ${ibmPlexMono.variable}`}
        >
            <body className="antialiased">
                <script
                    type="application/ld+json"
                    dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
                />
                <ThemeProvider>
                    <AuthProvider>
                        <QueryProvider>
                            <div className="min-h-screen flex flex-col bg-background text-foreground">
                                <a
                                    href="#main-content"
                                    className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:px-4 focus:py-2 focus:rounded-[2px] focus:bg-primary focus:text-primary-foreground focus:text-sm focus:font-semibold"
                                >
                                    Skip to main content
                                </a>
                                <Header />
                                <main id="main-content" className="flex-1">
                                    {children}
                                </main>
                                <Footer />
                            </div>
                        </QueryProvider>
                    </AuthProvider>
                </ThemeProvider>
            </body>
        </html>
    );
}
