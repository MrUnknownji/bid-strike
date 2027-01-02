import type { MetadataRoute } from 'next';

const SITE_URL =
    process.env.NEXT_PUBLIC_APP_URL ||
    (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : 'https://bid-strike.vercel.app');

export default function robots(): MetadataRoute.Robots {
    return {
        rules: [
            {
                userAgent: '*',
                allow: ['/', '/auctions', '/auctions/', '/faq', '/contact', '/terms', '/privacy'],
                disallow: [
                    '/api/',
                    '/admin',
                    '/admin/',
                    '/dashboard',
                    '/dashboard/',
                    '/profile',
                    '/checkout',
                    '/checkout/',
                    '/users',
                    '/users/',
                    '/login',
                    '/register',
                    '/auctions/create',
                    '/auctions/*/edit',
                ],
            },
        ],
        sitemap: `${SITE_URL.replace(/\/$/, '')}/sitemap.xml`,
    };
}
