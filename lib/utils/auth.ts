import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { NextResponse } from 'next/server';

const DEV_FALLBACK_SECRET = 'bidstrike-dev-only-secret-do-not-use-in-production';

export function getJwtSecret(): string {
    const secret = process.env.JWT_SECRET;
    if (secret && secret.length >= 16) {
        return secret;
    }
    if (process.env.NODE_ENV === 'production') {
        throw new Error('JWT_SECRET environment variable must be configured with at least 16 characters in production.');
    }
    return secret || DEV_FALLBACK_SECRET;
}

const JWT_EXPIRES_IN = '15m';
const JWT_REFRESH_EXPIRES_IN = '7d';

export const ACCESS_COOKIE_NAME = 'bidstrike_access_token';
export const REFRESH_COOKIE_NAME = 'bidstrike_refresh_token';

export async function hashPassword(password: string): Promise<string> {
    return bcrypt.hash(password, 10);
}

export async function comparePassword(password: string, hash: string): Promise<boolean> {
    return bcrypt.compare(password, hash);
}

export interface TokenPayload {
    userId: string;
    email: string;
    role: string;
    tokenType?: 'access' | 'refresh';
}

export function signAccessToken(payload: Omit<TokenPayload, 'tokenType'>): string {
    return jwt.sign(
        { ...payload, tokenType: 'access' },
        getJwtSecret(),
        { expiresIn: JWT_EXPIRES_IN }
    );
}

export function signRefreshToken(payload: Omit<TokenPayload, 'tokenType'>): string {
    return jwt.sign(
        { ...payload, tokenType: 'refresh' },
        getJwtSecret(),
        { expiresIn: JWT_REFRESH_EXPIRES_IN }
    );
}

export function verifyToken(token: string, expectedType: 'access' | 'refresh' = 'access'): TokenPayload | null {
    try {
        const decoded = jwt.verify(token, getJwtSecret()) as TokenPayload;
        if (decoded.tokenType && decoded.tokenType !== expectedType) {
            return null;
        }
        // Legacy tokens without tokenType are only accepted for access checks
        if (!decoded.tokenType && expectedType === 'refresh') {
            return null;
        }
        return decoded;
    } catch {
        return null;
    }
}

export function setAuthCookies(
    response: NextResponse,
    accessToken: string,
    refreshToken: string
): NextResponse {
    const isProd = process.env.NODE_ENV === 'production';

    response.cookies.set(ACCESS_COOKIE_NAME, accessToken, {
        httpOnly: true,
        sameSite: 'lax',
        secure: isProd,
        path: '/',
        maxAge: 60 * 15, // 15 minutes
    });

    response.cookies.set(REFRESH_COOKIE_NAME, refreshToken, {
        httpOnly: true,
        sameSite: 'lax',
        secure: isProd,
        path: '/',
        maxAge: 60 * 60 * 24 * 7, // 7 days
    });

    return response;
}

export function clearAuthCookies(response: NextResponse): NextResponse {
    const isProd = process.env.NODE_ENV === 'production';

    response.cookies.set(ACCESS_COOKIE_NAME, '', {
        httpOnly: true,
        sameSite: 'lax',
        secure: isProd,
        path: '/',
        maxAge: 0,
    });

    response.cookies.set(REFRESH_COOKIE_NAME, '', {
        httpOnly: true,
        sameSite: 'lax',
        secure: isProd,
        path: '/',
        maxAge: 0,
    });

    return response;
}
