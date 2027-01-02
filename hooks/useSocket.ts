'use client';

import { useEffect, useRef, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import { resolveSafeSocketUrl } from '@/lib/utils/socketUrl';

export interface BidUpdate {
    amount: number;
    bidder: string;
    timestamp: string;
    totalBids?: number;
    endTime?: string;
    status?: string;
    revision?: number;
}

export type RealtimeMode = 'connected' | 'reconnecting' | 'polling';

interface UseSocketOptions {
    auctionId: string;
    enabled?: boolean;
    onBidUpdate?: (bid: BidUpdate) => void;
    onPollRefresh?: () => void;
}

export function useSocket({
    auctionId,
    enabled = true,
    onBidUpdate,
    onPollRefresh,
}: UseSocketOptions) {
    const socketRef = useRef<Socket | null>(null);
    const onBidUpdateRef = useRef(onBidUpdate);
    const onPollRefreshRef = useRef(onPollRefresh);
    const [mode, setMode] = useState<RealtimeMode>('polling');

    useEffect(() => {
        onBidUpdateRef.current = onBidUpdate;
    }, [onBidUpdate]);

    useEffect(() => {
        onPollRefreshRef.current = onPollRefresh;
    }, [onPollRefresh]);

    useEffect(() => {
        if (!enabled || !auctionId) return;

        const safeUrl =
            typeof window !== 'undefined'
                ? resolveSafeSocketUrl(process.env.NEXT_PUBLIC_SOCKET_URL, {
                      hostname: window.location.hostname,
                      protocol: window.location.protocol,
                  })
                : null;

        let socket: Socket | null = null;

        if (safeUrl) {
            socket = io(safeUrl, {
                transports: ['websocket', 'polling'],
                reconnection: true,
                reconnectionAttempts: Infinity,
                reconnectionDelay: 1000,
                reconnectionDelayMax: 8000,
                timeout: 5000,
            });
            socketRef.current = socket;

            socket.on('connect', () => {
                setMode('connected');
                socket?.emit('join-auction', auctionId);
                // Re-sync state immediately after initial connect or reconnect
                onPollRefreshRef.current?.();
            });

            socket.on('bid-update', (bid: BidUpdate) => {
                onBidUpdateRef.current?.(bid);
            });

            socket.io.on('reconnect_attempt', () => {
                setMode('reconnecting');
            });

            socket.on('disconnect', () => {
                setMode('reconnecting');
            });

            socket.on('connect_error', () => {
                setMode('polling');
            });
        }

        // Resilient polling fallback whenever WebSocket is not actively connected
        const pollInterval = setInterval(() => {
            if (!socketRef.current?.connected) {
                onPollRefreshRef.current?.();
            }
        }, 5000);

        return () => {
            clearInterval(pollInterval);
            if (socket) {
                socket.emit('leave-auction', auctionId);
                socket.disconnect();
                socketRef.current = null;
            }
        };
    }, [auctionId, enabled]);

    return {
        mode,
        isConnected: mode === 'connected',
    };
}
