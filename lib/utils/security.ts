import { NextRequest, NextResponse } from 'next/server';

interface RateLimitEntry {
    count: number;
    resetAt: number;
}

const buckets = new Map<string, RateLimitEntry>();
const MAX_BUCKETS = 10_000;

export function getClientKey(request: NextRequest, scope: string): string {
    const forwarded = request.headers.get('x-forwarded-for');
    const ip = forwarded ? forwarded.split(',')[0].trim() : request.headers.get('x-real-ip') || 'local';
    return `${scope}:${ip}`;
}

export function checkRateLimit(
    request: NextRequest,
    scope: string,
    limit: number,
    windowMs: number
): NextResponse | null {
    // Skip in test environments so automated tests are never flaky
    if (process.env.NODE_ENV === 'test' || process.env.DISABLE_RATE_LIMIT === 'true') {
        return null;
    }

    const now = Date.now();
    const key = getClientKey(request, scope);

    if (buckets.size > MAX_BUCKETS) {
        for (const [k, v] of buckets.entries()) {
            if (v.resetAt <= now) buckets.delete(k);
        }
    }

    const existing = buckets.get(key);
    if (!existing || existing.resetAt <= now) {
        buckets.set(key, { count: 1, resetAt: now + windowMs });
        return null;
    }

    if (existing.count >= limit) {
        const retryAfter = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
        return NextResponse.json(
            { error: 'Too many requests. Please wait a moment and try again.' },
            {
                status: 429,
                headers: { 'Retry-After': String(retryAfter) },
            }
        );
    }

    existing.count += 1;
    return null;
}

export function escapeRegex(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function isValidObjectId(id: string | undefined | null): id is string {
    return typeof id === 'string' && /^[a-f\d]{24}$/i.test(id);
}

export function parseBoundedInt(
    raw: string | null,
    defaultValue: number,
    min: number,
    max: number
): number {
    if (!raw) return defaultValue;
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed)) return defaultValue;
    return Math.min(max, Math.max(min, parsed));
}

export function isSafeHttpUrl(value: string): boolean {
    try {
        const parsed = new URL(value);
        return parsed.protocol === 'https:' || parsed.protocol === 'http:';
    } catch {
        return false;
    }
}

export function isLocalhostHost(hostname: string): boolean {
    const normalized = hostname.toLowerCase().replace(/^\[|\]$/g, '');
    return (
        normalized === 'localhost' ||
        normalized === '127.0.0.1' ||
        normalized === '0.0.0.0' ||
        normalized === '::1'
    );
}

/**
 * Resolves a safe browser WebSocket URL.
 * Never falls back to localhost, and blocks localhost/insecure URLs when running on a non-local HTTPS origin.
 */
export function resolveSafeSocketUrl(
    rawUrl: string | undefined | null,
    pageOrigin?: { hostname: string; protocol: string }
): string | null {
    const trimmed = rawUrl?.trim();
    if (!trimmed) return null;

    let parsed: URL;
    try {
        parsed = new URL(trimmed);
    } catch {
        return null;
    }

    if (!['http:', 'https:', 'ws:', 'wss:'].includes(parsed.protocol)) {
        return null;
    }

    if (pageOrigin) {
        const pageIsLocal = isLocalhostHost(pageOrigin.hostname);
        const targetIsLocal = isLocalhostHost(parsed.hostname);

        // Block localhost socket URLs when the app is served from a public domain (e.g., Vercel)
        if (!pageIsLocal && targetIsLocal) {
            return null;
        }

        // Prevent mixed-content blocking on HTTPS origins
        if (pageOrigin.protocol === 'https:' && (parsed.protocol === 'http:' || parsed.protocol === 'ws:')) {
            return null;
        }
    }

    return parsed.toString().replace(/\/$/, '');
}

export function getAppBaseUrl(request?: NextRequest): string {
    const configured = process.env.NEXT_PUBLIC_APP_URL || process.env.CLIENT_URL;
    if (configured && isSafeHttpUrl(configured)) {
        return configured.replace(/\/$/, '');
    }

    if (process.env.VERCEL_URL) {
        return `https://${process.env.VERCEL_URL.replace(/\/$/, '')}`;
    }

    if (request) {
        try {
            const url = new URL(request.url);
            return `${url.protocol}//${url.host}`;
        } catch {
            // fallback below
        }
    }

    return 'http://localhost:3000';
}
