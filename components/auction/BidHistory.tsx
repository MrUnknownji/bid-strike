'use client';

import { useEffect, useState } from 'react';
import { formatCurrency, formatDateTime } from '@/lib/utils/formatters';
import { Skeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
import { Zap } from 'lucide-react';

interface BidItem {
    _id: string;
    bidder?: { username: string };
    amount: number;
    timestamp: string;
    isWinning: boolean;
    isAutoBid?: boolean;
}

interface BidHistoryProps {
    auctionId: string;
    refreshTrigger?: number;
}

export default function BidHistory({ auctionId, refreshTrigger = 0 }: BidHistoryProps) {
    const [bids, setBids] = useState<BidItem[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState('');

    useEffect(() => {
        let cancelled = false;
        const fetchBids = async () => {
            try {
                const res = await fetch(`/api/bids/auction/${auctionId}`);
                if (!res.ok) throw new Error('Failed to load bid history');
                const data = await res.json();
                if (!cancelled) {
                    setBids(data.bids || []);
                    setError('');
                }
            } catch {
                if (!cancelled) setError('Unable to load bid history.');
            } finally {
                if (!cancelled) setIsLoading(false);
            }
        };

        fetchBids();
        return () => {
            cancelled = true;
        };
    }, [auctionId, refreshTrigger]);

    if (isLoading) {
        return (
            <div className="space-y-2">
                {Array.from({ length: 3 }).map((_, i) => (
                    <Skeleton key={i} className="h-14 w-full" />
                ))}
            </div>
        );
    }

    if (error) {
        return <p className="text-sm text-destructive py-4">{error}</p>;
    }

    if (bids.length === 0) {
        return (
            <div className="rounded-lg border border-dashed border-border py-8 text-center">
                <p className="text-sm font-medium text-foreground">No bids recorded yet</p>
                <p className="text-xs text-muted-foreground mt-1">
                    Be the first to place an opening bid on this lot.
                </p>
            </div>
        );
    }

    return (
        <div className="divide-y divide-border rounded-lg border border-border bg-card overflow-hidden">
            {bids.map((bid, index) => (
                <div
                    key={bid._id}
                    className={`flex items-center justify-between gap-4 px-4 py-3 ${
                        index === 0 ? 'bg-primary/5' : ''
                    }`}
                >
                    <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                            <p className="text-sm font-semibold text-foreground truncate">
                                {bid.bidder?.username || 'Bidder'}
                            </p>
                            {index === 0 && (
                                <Badge className="bg-[var(--success)] text-white border-0 text-[11px] h-5">
                                    Leading
                                </Badge>
                            )}
                            {bid.isAutoBid && (
                                <Badge variant="secondary" className="text-[11px] h-5 gap-1">
                                    <Zap className="w-2.5 h-2.5" />
                                    Proxy
                                </Badge>
                            )}
                        </div>
                        <p className="text-xs text-muted-foreground mt-0.5">
                            {formatDateTime(bid.timestamp)}
                        </p>
                    </div>
                    <p
                        className={`text-sm sm:text-base font-semibold tabular-price shrink-0 ${
                            index === 0 ? 'text-primary' : 'text-foreground'
                        }`}
                    >
                        {formatCurrency(bid.amount)}
                    </p>
                </div>
            ))}
        </div>
    );
}
