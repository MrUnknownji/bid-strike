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
            <div className="p-4 space-y-2">
                {Array.from({ length: 3 }).map((_, i) => (
                    <Skeleton key={i} className="h-10 w-full rounded-[2px]" />
                ))}
            </div>
        );
    }

    if (error) {
        return <p className="text-sm text-destructive px-4 py-5">{error}</p>;
    }

    if (bids.length === 0) {
        return (
            <div className="py-10 px-4 text-center">
                <p className="text-sm font-semibold text-foreground">No bids recorded yet</p>
                <p className="text-xs text-muted-foreground mt-1">
                    Be the first to place an opening bid on this lot.
                </p>
            </div>
        );
    }

    return (
        <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
                <thead>
                    <tr className="bg-[var(--surface-alt)] border-b border-border text-left text-[11.5px] font-semibold text-muted-foreground">
                        <th className="py-2.5 px-4">Bidder</th>
                        <th className="py-2.5 px-3">Type</th>
                        <th className="py-2.5 px-3 hidden sm:table-cell">Timestamp</th>
                        <th className="py-2.5 px-4 text-right">Amount</th>
                    </tr>
                </thead>
                <tbody className="divide-y divide-border">
                    {bids.map((bid, index) => (
                        <tr
                            key={bid._id}
                            className={index === 0 ? 'bg-[var(--success-soft)]' : 'hover:bg-[var(--surface-alt)]/50'}
                        >
                            <td className="py-2.5 px-4">
                                <div className="flex items-center gap-2 flex-wrap">
                                    <span className={`truncate max-w-[140px] ${index === 0 ? 'font-bold text-foreground' : 'font-medium text-foreground'}`}>
                                        {bid.bidder?.username || 'Bidder'}
                                    </span>
                                    {index === 0 && (
                                        <Badge variant="teal" className="h-5 text-[10.5px]">
                                            Leading
                                        </Badge>
                                    )}
                                </div>
                                <p className="text-[11px] text-muted-foreground sm:hidden mt-0.5 tabular-price">
                                    {formatDateTime(bid.timestamp)}
                                </p>
                            </td>
                            <td className="py-2.5 px-3">
                                {bid.isAutoBid ? (
                                    <Badge variant="secondary" className="h-5 text-[10.5px] gap-1">
                                        <Zap className="w-2.5 h-2.5" />
                                        Proxy
                                    </Badge>
                                ) : (
                                    <span className="text-xs text-muted-foreground">Manual</span>
                                )}
                            </td>
                            <td className="py-2.5 px-3 hidden sm:table-cell text-xs text-muted-foreground tabular-price whitespace-nowrap">
                                {formatDateTime(bid.timestamp)}
                            </td>
                            <td className="py-2.5 px-4 text-right whitespace-nowrap">
                                <span
                                    className={`tabular-price ${
                                        index === 0 ? 'font-bold text-foreground' : 'font-medium text-foreground'
                                    }`}
                                >
                                    {formatCurrency(bid.amount)}
                                </span>
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}
