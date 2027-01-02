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
