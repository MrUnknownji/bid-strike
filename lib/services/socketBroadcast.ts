import { getJwtSecret } from '@/lib/utils/auth';
import { isLocalhostHost } from '@/lib/utils/socketUrl';
import crypto from 'crypto';

export interface BidBroadcastPayload {
    auctionId: string;
    bid: {
        amount: number;
        bidder: string;
        timestamp: string;
        totalBids?: number;
        endTime?: string;
        status?: string;
        revision?: number;
    };
}

export function signBroadcastPayload(rawBody: string): string {
    const secret = process.env.SOCKET_INTERNAL_SECRET || getJwtSecret();
    return crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
}

export async function broadcastBidUpdate(payload: BidBroadcastPayload): Promise<void> {
    const socketUrl = (process.env.SOCKET_INTERNAL_URL || process.env.NEXT_PUBLIC_SOCKET_URL)?.trim();
    if (!socketUrl) return;

    let parsed: URL;
    try {
        parsed = new URL(socketUrl);
    } catch {
        return;
    }

    // Never attempt localhost socket broadcasts from Vercel serverless functions
    if (process.env.VERCEL === '1' && isLocalhostHost(parsed.hostname)) {
        return;
    }

    try {
        const rawBody = JSON.stringify(payload);
        const signature = signBroadcastPayload(rawBody);
        const endpoint = `${parsed.toString().replace(/\/$/, '')}/internal/broadcast`;

        await fetch(endpoint, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'x-bidstrike-signature': signature,
            },
            body: rawBody,
            signal: AbortSignal.timeout(2000),
        });
    } catch {
        // Non-fatal: clients fall back to polling if the WebSocket service is offline
    }
}
