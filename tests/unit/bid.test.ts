import { expect, test, describe } from 'bun:test';
import { getMinimumBid, sanitizeBidForClient } from '@/lib/services/bidEngine';
import { signAccessToken, signRefreshToken, verifyToken } from '@/lib/utils/auth';
import {
    escapeRegex,
    isSafeHttpUrl,
    isValidObjectId,
    parseBoundedInt,
    resolveSafeSocketUrl,
} from '@/lib/utils/security';

describe('Bid Engine Helpers', () => {
    test('getMinimumBid allows startingPrice on first bid and adds increment afterward', () => {
        expect(
            getMinimumBid({
                startingPrice: 100,
                currentPrice: 100,
                bidIncrement: 10,
                totalBids: 0,
            })
        ).toBe(100);

        expect(
            getMinimumBid({
                startingPrice: 100,
                currentPrice: 100,
                bidIncrement: 10,
                totalBids: 1,
            })
        ).toBe(110);

        expect(
            getMinimumBid({
                startingPrice: 50,
                currentPrice: 125.5,
                bidIncrement: 5,
                totalBids: 4,
            })
        ).toBe(130.5);
    });

    test('sanitizeBidForClient strips private maxAutoBidAmount and ipAddress fields', () => {
        const sanitized = sanitizeBidForClient({
            _id: 'bid-1',
            amount: 150,
            isAutoBid: false,
            isWinning: true,
            maxAutoBidAmount: 500,
            ipAddress: '203.0.113.10',
        });

        expect(sanitized.amount).toBe(150);
        expect(sanitized.isWinning).toBe(true);
        expect(sanitized.maxAutoBidAmount).toBeUndefined();
        expect(sanitized.ipAddress).toBeUndefined();
    });
});

describe('Auth & Security Utilities', () => {
    test('access and refresh tokens cannot be substituted for one another', () => {
        const payload = { userId: '507f1f77bcf86cd799439011', email: 'test@example.com', role: 'user' };
        const accessToken = signAccessToken(payload);
        const refreshToken = signRefreshToken(payload);

        expect(verifyToken(accessToken, 'access')?.userId).toBe(payload.userId);
        expect(verifyToken(accessToken, 'refresh')).toBeNull();

        expect(verifyToken(refreshToken, 'refresh')?.userId).toBe(payload.userId);
        expect(verifyToken(refreshToken, 'access')).toBeNull();
    });

    test('security validators sanitize regex, objectIds, bounds, and URLs', () => {
        expect(escapeRegex('camera (v2).*+$')).toBe('camera \\(v2\\)\\.\\*\\+\\$');
        expect(isValidObjectId('507f1f77bcf86cd799439011')).toBe(true);
        expect(isValidObjectId('not-an-id')).toBe(false);
        expect(parseBoundedInt('999', 12, 1, 48)).toBe(48);
        expect(parseBoundedInt('-5', 12, 1, 48)).toBe(1);
        expect(parseBoundedInt('abc', 12, 1, 48)).toBe(12);
        expect(isSafeHttpUrl('https://res.cloudinary.com/demo/image.jpg')).toBe(true);
        expect(isSafeHttpUrl('javascript:alert(1)')).toBe(false);
    });

    test('resolveSafeSocketUrl blocks localhost and insecure sockets on public HTTPS origins', () => {
        const prodOrigin = { hostname: 'bid-strike.vercel.app', protocol: 'https:' };
        const localOrigin = { hostname: 'localhost', protocol: 'http:' };

        expect(resolveSafeSocketUrl(undefined, prodOrigin)).toBeNull();
        expect(resolveSafeSocketUrl('', prodOrigin)).toBeNull();
        expect(resolveSafeSocketUrl('http://localhost:3001', prodOrigin)).toBeNull();
        expect(resolveSafeSocketUrl('http://127.0.0.1:3001', prodOrigin)).toBeNull();
        expect(resolveSafeSocketUrl('http://ws.example.com', prodOrigin)).toBeNull();
        expect(resolveSafeSocketUrl('https://ws.example.com/', prodOrigin)).toBe('https://ws.example.com');

        expect(resolveSafeSocketUrl('http://localhost:3001', localOrigin)).toBe('http://localhost:3001');
    });
});
