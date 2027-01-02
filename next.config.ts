import type { NextConfig } from 'next';

const SECURITY_HEADERS = [
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'X-Frame-Options', value: 'DENY' },
    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    {
        key: 'Permissions-Policy',
        value: 'camera=(), microphone=(), geolocation=()',
    },
];

const NOINDEX_HEADER = [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }];

const PRIVATE_ROUTE_PATTERNS = [
    '/admin/:path*',
    '/dashboard/:path*',
    '/profile/:path*',
    '/checkout/:path*',
    '/users/:path*',
    '/login',
    '/register',
    '/auctions/create',
    '/auctions/:id/edit',
    '/api/:path*',
];

const nextConfig: NextConfig = {
    images: {
        remotePatterns: [
            {
                protocol: 'https',
                hostname: 'res.cloudinary.com',
            },
            {
                protocol: 'https',
                hostname: 'images.unsplash.com',
            },
        ],
    },
    async headers() {
        return [
            {
                source: '/(.*)',
                headers: SECURITY_HEADERS,
            },
            ...PRIVATE_ROUTE_PATTERNS.map((source) => ({
                source,
                headers: NOINDEX_HEADER,
            })),
        ];
    },
};

export default nextConfig;
