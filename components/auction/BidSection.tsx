'use client';

import { useState, useCallback, useEffect, useRef } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { formatCurrency } from '@/lib/utils/formatters';
import { useSocket, BidUpdate } from '@/hooks/useSocket';
import { useAuth } from '@/context/AuthContext';
import { Zap, Clock, ShieldCheck, Radio, RefreshCw, ShoppingBag, AlertCircle, CheckCircle2 } from 'lucide-react';

interface BidSectionProps {
    auctionId: string;
    currentPrice: number;
    startingPrice: number;
    totalBids: number;
    bidIncrement: number;
    buyNowPrice?: number;
    isEnded: boolean;
    isOwner?: boolean;
    startTime: string;
    autoExtend?: boolean;
    onBidPlaced?: () => void;
    onPriceUpdate?: (update: { price: number; totalBids?: number; endTime?: string; status?: string }) => void;
}

export default function BidSection({
    auctionId,
    currentPrice,
    startingPrice,
    totalBids,
    bidIncrement,
    buyNowPrice,
    isEnded,
    isOwner = false,
    startTime,
    autoExtend = false,
    onBidPlaced,
    onPriceUpdate,
}: BidSectionProps) {
    const { user } = useAuth();
    const [price, setPrice] = useState(currentPrice);
    const [bidCount, setBidCount] = useState(totalBids);
    const minBid = bidCount === 0 ? startingPrice : Number((price + bidIncrement).toFixed(2));
    const [bidAmount, setBidAmount] = useState(minBid.toFixed(2));
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState('');
    const [success, setSuccess] = useState('');
    const [lastBidder, setLastBidder] = useState<string | null>(null);
    const [autoBidEnabled, setAutoBidEnabled] = useState(false);
    const [maxAutoBid, setMaxAutoBid] = useState('');
    const prevPriceRef = useRef(currentPrice);

    useEffect(() => {
        if (currentPrice > prevPriceRef.current) {
            setSuccess('');
            setLastBidder(null);
        }
        prevPriceRef.current = currentPrice;
        setPrice(currentPrice);
        setBidCount(totalBids);
        const nextMin = totalBids === 0 ? startingPrice : Number((currentPrice + bidIncrement).toFixed(2));
        setBidAmount((prev) => {
            const parsed = Number.parseFloat(prev);
            return Number.isNaN(parsed) || parsed < nextMin ? nextMin.toFixed(2) : prev;
        });
    }, [currentPrice, startingPrice, totalBids, bidIncrement]);

    const isStarted = new Date(startTime) <= new Date();
    const isActive = isStarted && !isEnded;

    const handleBidUpdate = useCallback(
        (bid: BidUpdate) => {
            prevPriceRef.current = Math.max(prevPriceRef.current, bid.amount);
            setPrice(bid.amount);
            if (bid.totalBids !== undefined) {
                setBidCount(bid.totalBids);
            } else {
                setBidCount((c) => c + 1);
            }
            const nextMin = Number((bid.amount + bidIncrement).toFixed(2));
            setBidAmount(nextMin.toFixed(2));
            setLastBidder(bid.bidder);
            onPriceUpdate?.({
                price: bid.amount,
                totalBids: bid.totalBids,
                endTime: bid.endTime,
                status: bid.status,
            });
            onBidPlaced?.();

            if (user && bid.bidder !== user.username) {
                setSuccess('');
                setError(`Outbid — ${bid.bidder} is now leading at ${formatCurrency(bid.amount)}.`);
            }
        },
        [bidIncrement, onPriceUpdate, onBidPlaced, user]
    );

    const handlePollRefresh = useCallback(() => {
        onBidPlaced?.();
    }, [onBidPlaced]);

    const { mode } = useSocket({
        auctionId,
        enabled: isActive,
        onBidUpdate: handleBidUpdate,
        onPollRefresh: handlePollRefresh,
    });

    const submitBid = async (payload: { amount?: number; maxAutoBidAmount?: number; buyNow?: boolean }) => {
        setError('');
        setSuccess('');

        const token = localStorage.getItem('accessToken');
        if (!user && !token) {
            setError('Sign in to place a bid on this lot.');
            return;
        }

        setIsLoading(true);
        try {
            const res = await fetch('/api/bids', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    ...(token && { Authorization: `Bearer ${token}` }),
                },
                credentials: 'same-origin',
                body: JSON.stringify({ auctionId, ...payload }),
            });

            const data = await res.json();

            if (!res.ok) {
                if (data.currentPrice !== undefined) {
                    setPrice(data.currentPrice);
                    if (data.minimumBid !== undefined) {
                        setBidAmount(Number(data.minimumBid).toFixed(2));
                    }
                    onPriceUpdate?.({ price: data.currentPrice });
                }
                setError(data.error || 'Could not place bid');
                return;
            }

            const updatedPrice = Number(data.currentPrice ?? payload.amount ?? price);
            const updatedTotal = Number(data.totalBids ?? bidCount + 1);
            prevPriceRef.current = Math.max(prevPriceRef.current, updatedPrice);
            setPrice(updatedPrice);
            setBidCount(updatedTotal);
            setBidAmount((updatedPrice + bidIncrement).toFixed(2));

            onPriceUpdate?.({
                price: updatedPrice,
                totalBids: updatedTotal,
                endTime: data.endTime,
                status: data.status,
            });

            if (data.outbid) {
                setError(data.message || 'Another bidder holds a higher automatic ceiling.');
            } else {
                setSuccess(data.message || 'Bid placed successfully.');
                setMaxAutoBid('');
            }

            onBidPlaced?.();
        } catch {
            setError('Network error while submitting bid. Check your connection and retry.');
        } finally {
            setIsLoading(false);
        }
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!isStarted) {
            setError('Bidding has not opened yet for this lot.');
            return;
        }

        const amount = Number.parseFloat(bidAmount);
        if (!Number.isFinite(amount) || amount < minBid) {
            setError(`Minimum valid bid is ${formatCurrency(minBid)}.`);
            return;
        }

        const maxAmount = autoBidEnabled ? Number.parseFloat(maxAutoBid) : undefined;
        if (autoBidEnabled && (!maxAmount || !Number.isFinite(maxAmount) || maxAmount < amount)) {
            setError('Proxy ceiling must be greater than or equal to your bid.');
            return;
        }

        await submitBid({ amount, maxAutoBidAmount: maxAmount });
    };

    if (isEnded) {
        return (
            <Card className="border-border">
                <CardContent className="p-5 text-center space-y-1">
                    <p className="font-semibold text-foreground">Bidding closed</p>
                    <p className="text-sm text-muted-foreground">
                        Final price: <span className="tabular-price font-medium text-foreground">{formatCurrency(price)}</span>
                    </p>
                </CardContent>
            </Card>
        );
    }

    if (!isStarted) {
        return (
            <Card className="border-border">
                <CardHeader className="pb-3">
                    <div className="flex items-center justify-between">
                        <CardTitle className="text-base">Scheduled lot</CardTitle>
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                            <Clock className="h-3.5 w-3.5" />
                            Upcoming
                        </span>
                    </div>
                </CardHeader>
                <CardContent className="space-y-2 text-sm text-muted-foreground">
                    <p>Bidding opens on {new Date(startTime).toLocaleString()}.</p>
                    <p>
                        Opening bid: <span className="font-semibold text-foreground tabular-price">{formatCurrency(startingPrice)}</span>
                    </p>
                </CardContent>
            </Card>
        );
    }

    if (isOwner) {
        return (
            <Card className="border-border">
                <CardContent className="p-5 text-sm text-muted-foreground">
                    You listed this auction. Sellers cannot bid on their own lots.
                </CardContent>
            </Card>
        );
    }

    const quickSteps = [0, bidIncrement, bidIncrement * 3].map((delta) =>
        Number((minBid + delta).toFixed(2))
    );

    return (
        <Card className="border-border shadow-xs">
            <CardHeader className="pb-3">
                <div className="flex items-center justify-between gap-2">
                    <CardTitle className="text-base">Place a bid</CardTitle>
                    <div className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                        {mode === 'connected' ? (
                            <>
                                <Radio className="w-3.5 h-3.5 text-[var(--success)]" />
                                <span>Live WebSocket</span>
                            </>
                        ) : mode === 'reconnecting' ? (
                            <>
                                <RefreshCw className="w-3.5 h-3.5 animate-spin text-muted-foreground" />
                                <span>Reconnecting</span>
                            </>
                        ) : (
                            <>
                                <span className="w-2 h-2 rounded-full bg-[var(--live)] animate-pulse-soft" />
                                <span>Live sync</span>
                            </>
                        )}
                    </div>
                </div>
            </CardHeader>
            <CardContent className="space-y-4">
                {error && (
                    <div role="alert" className="flex items-start gap-2 p-3 text-sm text-destructive bg-destructive/10 rounded-md border border-destructive/20">
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>{error}</span>
                    </div>
                )}
                {success && (
                    <div role="status" className="flex items-start gap-2 p-3 text-sm text-[var(--success)] bg-[var(--success)]/10 rounded-md border border-[var(--success)]/20">
                        <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>{success}</span>
                    </div>
                )}

                {lastBidder && (
                    <p className="text-xs text-muted-foreground">
                        Latest bid by <span className="font-semibold text-foreground">{lastBidder}</span>
                    </p>
                )}

                {!user ? (
                    <div className="rounded-lg bg-muted/60 border border-border p-4 space-y-3">
                        <p className="text-sm text-foreground font-medium">
                            Sign in to bid on this lot
                        </p>
                        <p className="text-xs text-muted-foreground">
                            Next valid bid starts at{' '}
                            <span className="tabular-price font-semibold text-foreground">
                                {formatCurrency(minBid)}
                            </span>
                            .
                        </p>
                        <div className="flex gap-2">
                            <Link href="/login" className="flex-1">
                                <Button size="sm" className="w-full">Sign in</Button>
                            </Link>
                            <Link href="/register" className="flex-1">
                                <Button size="sm" variant="outline" className="w-full">Create account</Button>
                            </Link>
                        </div>
                    </div>
                ) : (
                    <form onSubmit={handleSubmit} className="space-y-4">
                        <div className="space-y-2">
                            <div className="flex items-center justify-between text-xs text-muted-foreground">
                                <Label htmlFor="bid-amount" className="text-xs font-medium text-foreground">
                                    Your bid (USD)
                                </Label>
                                <span className="tabular-price">
                                    Min {formatCurrency(minBid)} · Step +{formatCurrency(bidIncrement)}
                                </span>
                            </div>
                            <Input
                                id="bid-amount"
                                type="number"
                                value={bidAmount}
                                onChange={(e) => setBidAmount(e.target.value)}
                                min={minBid}
                                step="0.01"
                                className="tabular-price text-base font-medium h-11"
                                required
                            />
                            <div className="grid grid-cols-3 gap-2">
                                {quickSteps.map((val) => (
                                    <button
                                        key={val}
                                        type="button"
                                        onClick={() => setBidAmount(val.toFixed(2))}
                                        className="px-2 py-1.5 rounded-md border border-border bg-muted/40 hover:bg-muted text-xs font-medium tabular-price transition-colors"
                                    >
                                        {formatCurrency(val)}
                                    </button>
                                ))}
                            </div>
                        </div>

                        <div className="space-y-3">
                            <button
                                type="button"
                                onClick={() => setAutoBidEnabled((prev) => !prev)}
                                aria-pressed={autoBidEnabled}
                                className={`w-full flex items-center justify-between p-3 rounded-md border transition-colors text-left ${
                                    autoBidEnabled
                                        ? 'border-primary bg-primary/5'
                                        : 'border-border hover:border-primary/40'
                                }`}
                            >
                                <div className="flex items-center gap-2">
                                    <Zap className={`h-4 w-4 ${autoBidEnabled ? 'text-primary' : 'text-muted-foreground'}`} />
                                    <div>
                                        <span className="text-sm font-medium block">Proxy auto-bid</span>
                                        <span className="text-xs text-muted-foreground">
                                            Private ceiling hidden from other bidders
                                        </span>
                                    </div>
                                </div>
                                <div className={`w-9 h-5 rounded-full transition-colors p-0.5 ${autoBidEnabled ? 'bg-primary' : 'bg-muted-foreground/30'}`}>
                                    <div className={`w-4 h-4 rounded-full bg-white transition-transform ${autoBidEnabled ? 'translate-x-4' : ''}`} />
                                </div>
                            </button>

                            {autoBidEnabled && (
                                <div className="space-y-1.5">
                                    <Label htmlFor="max-auto-bid" className="text-xs">
                                        Maximum proxy ceiling (USD)
                                    </Label>
                                    <Input
                                        id="max-auto-bid"
                                        type="number"
                                        value={maxAutoBid}
                                        onChange={(e) => setMaxAutoBid(e.target.value)}
                                        placeholder={(minBid + bidIncrement * 5).toFixed(2)}
                                        min={minBid}
                                        step="0.01"
                                        className="tabular-price"
                                        required
                                    />
                                    <p className="text-xs text-muted-foreground">
                                        BidStrike automatically bids the minimum increment needed to keep you ahead up to this ceiling.
                                    </p>
                                </div>
                            )}
                        </div>

                        <Button type="submit" disabled={isLoading} className="w-full h-11 text-sm font-semibold">
                            {isLoading
                                ? 'Submitting bid...'
                                : autoBidEnabled
                                  ? `Place bid & set proxy`
                                  : `Place bid of ${formatCurrency(Number.parseFloat(bidAmount) || minBid)}`}
                        </Button>

                        {buyNowPrice && buyNowPrice > price && (
                            <Button
                                type="button"
                                variant="outline"
                                disabled={isLoading}
                                onClick={() => submitBid({ buyNow: true, amount: buyNowPrice })}
                                className="w-full h-10 gap-2 text-sm"
                            >
                                <ShoppingBag className="w-4 h-4" />
                                Buy now for {formatCurrency(buyNowPrice)}
                            </Button>
                        )}
                    </form>
                )}

                <div className="pt-2 border-t border-border/70 flex items-start gap-2 text-xs text-muted-foreground">
                    <ShieldCheck className="w-4 h-4 shrink-0 text-primary mt-0.5" />
                    <span>
                        Server-authoritative bid lock prevents tie collisions.
                        {autoExtend ? ' Bids in the final 2 minutes extend the clock by 2 minutes.' : ''}
                    </span>
                </div>
            </CardContent>
        </Card>
    );
}
