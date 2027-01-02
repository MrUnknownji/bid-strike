'use client';

import { useState, useCallback, useEffect, useRef } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import CountdownTimer from '@/components/auction/CountdownTimer';
import { formatCurrency, formatCurrencyCompact } from '@/lib/utils/formatters';
import { useSocket, BidUpdate } from '@/hooks/useSocket';
import { useAuth } from '@/context/AuthContext';
import {
    Zap,
    Clock,
    ShieldCheck,
    Radio,
    RefreshCw,
    ShoppingBag,
    AlertCircle,
    CheckCircle2,
} from 'lucide-react';

interface BidSectionProps {
    auctionId: string;
    title: string;
    currentPrice: number;
    startingPrice: number;
    totalBids: number;
    bidIncrement: number;
    buyNowPrice?: number;
    endTime: string;
    status: string;
    hasReserve?: boolean;
    reserveMet?: boolean;
    isEnded: boolean;
    isOwner?: boolean;
    startTime: string;
    autoExtend?: boolean;
    ownerActions?: React.ReactNode;
    watchActions?: React.ReactNode;
    onCountdownEnd?: () => void;
    onBidPlaced?: () => void;
    onPriceUpdate?: (update: { price: number; totalBids?: number; endTime?: string; status?: string }) => void;
}

export default function BidSection({
    auctionId,
    title,
    currentPrice,
    startingPrice,
    totalBids,
    bidIncrement,
    buyNowPrice,
    endTime,
    status,
    hasReserve = false,
    reserveMet = false,
    isEnded,
    isOwner = false,
    startTime,
    autoExtend = false,
    ownerActions,
    watchActions,
    onCountdownEnd,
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
    const highestRevisionRef = useRef(0);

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
            // Drop stale or out-of-order WebSocket broadcasts
            if (bid.revision !== undefined) {
                if (bid.revision < highestRevisionRef.current) {
                    return;
                }
                highestRevisionRef.current = bid.revision;
            } else if (bid.amount < prevPriceRef.current) {
                return;
            }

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

    const quickSteps = [0, bidIncrement, bidIncrement * 3].map((delta) =>
        Number((minBid + delta).toFixed(2))
    );
    const parsedBidAmount = Number.parseFloat(bidAmount);

    const reserveText = hasReserve
        ? reserveMet
            ? ' · Reserve met'
            : ' · Reserve not met'
        : '';

    return (
        <aside
            aria-label="Live bidding cockpit"
            className="bg-card border-2 border-[var(--border-strong)] rounded-[2px] overflow-hidden"
        >
            {/* Inverted Regatta Navy Cockpit Banner */}
            <div className="bg-[var(--navy)] text-[var(--navy-foreground)] px-5 py-4 flex items-center justify-between gap-3">
                <div>
                    <p className="text-[11px] font-semibold tracking-wider uppercase opacity-75">
                        {isEnded
                            ? 'Final price'
                            : bidCount > 0
                              ? 'Current bid'
                              : 'Opening bid'}
                    </p>
                    <p className="text-[28px] sm:text-[32px] font-bold tabular-price leading-none mt-1">
                        {formatCurrency(price)}
                    </p>
                    <p className="text-xs opacity-85 mt-1.5">
                        {bidCount === 1 ? '1 bid placed' : `${bidCount} bids placed`}
                        {reserveText}
                    </p>
                </div>

                <div className="text-right shrink-0">
                    <p className="text-[11px] font-bold tracking-wider uppercase text-amber-300">
                        {isEnded ? 'Status' : !isStarted ? 'Upcoming' : 'Closing in'}
                    </p>
                    <div className="mt-1 flex justify-end">
                        <CountdownTimer
                            endTime={endTime}
                            onEnd={onCountdownEnd}
                            isClosed={isEnded}
                            closedLabel={status === 'sold' ? 'Sold' : 'Ended'}
                            variant="inline"
                        />
                    </div>
                    {isActive && (
                        <div className="mt-1.5 inline-flex items-center justify-end gap-1.5 text-[11px] opacity-85">
                            {mode === 'connected' ? (
                                <>
                                    <Radio className="w-3 h-3 text-teal-300" />
                                    <span>Live WebSocket</span>
                                </>
                            ) : mode === 'reconnecting' ? (
                                <>
                                    <RefreshCw className="w-3 h-3 animate-spin" />
                                    <span>Reconnecting</span>
                                </>
                            ) : (
                                <>
                                    <span className="w-1.5 h-1.5 rounded-full bg-amber-300 animate-pulse-soft" />
                                    <span>Live sync</span>
                                </>
                            )}
                        </div>
                    )}
                </div>
            </div>

            {/* Cockpit Body */}
            <div className="p-5 space-y-4">
                <div className="flex items-start justify-between gap-3">
                    <h1 className="font-display text-xl font-bold text-foreground leading-snug">
                        {title}
                    </h1>
                    {ownerActions}
                </div>

                {error && (
                    <div
                        role="alert"
                        className="flex items-start gap-2 p-3 text-sm text-destructive bg-[var(--danger-soft)] rounded-[2px] border border-destructive/30"
                    >
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>{error}</span>
                    </div>
                )}
                {success && (
                    <div
                        role="status"
                        className="flex items-start gap-2 p-3 text-sm font-medium text-[var(--success)] bg-[var(--success-soft)] rounded-[2px] border border-[var(--success)]/30"
                    >
                        <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>{success}</span>
                    </div>
                )}

                {lastBidder && !isEnded && (
                    <p className="text-xs text-muted-foreground">
                        Latest bid by <span className="font-semibold text-foreground">{lastBidder}</span>
                    </p>
                )}

                {isEnded ? (
                    <div className="rounded-[2px] border border-border bg-background p-4 text-center space-y-1">
                        <p className="font-display font-bold text-foreground">Bidding closed</p>
                        <p className="text-sm text-muted-foreground">
                            Final price:{' '}
                            <span className="tabular-price font-bold text-foreground">
                                {formatCurrency(price)}
                            </span>
                        </p>
                    </div>
                ) : !isStarted ? (
                    <div className="rounded-[2px] border border-border bg-background p-4 space-y-1.5 text-sm text-muted-foreground">
                        <p className="font-semibold text-foreground flex items-center gap-1.5">
                            <Clock className="w-4 h-4 text-primary" />
                            Scheduled lot
                        </p>
                        <p>Bidding opens on {new Date(startTime).toLocaleString()}.</p>
                        <p>
                            Opening bid:{' '}
                            <span className="font-bold text-foreground tabular-price">
                                {formatCurrency(startingPrice)}
                            </span>
                        </p>
                    </div>
                ) : isOwner ? (
                    <div className="rounded-[2px] border border-border bg-background p-4 text-sm text-muted-foreground">
                        You listed this auction. Sellers cannot bid on their own lots.
                    </div>
                ) : !user ? (
                    <div className="rounded-[2px] bg-background border-[1.5px] border-border p-4 space-y-3">
                        <p className="text-sm text-foreground font-bold">
                            Sign in to bid on this lot
                        </p>
                        <p className="text-xs text-muted-foreground">
                            Next valid bid starts at{' '}
                            <span className="tabular-price font-bold text-foreground">
                                {formatCurrency(minBid)}
                            </span>
                            .
                        </p>
                        <div className="grid grid-cols-2 gap-2">
                            <Link href="/login">
                                <Button size="sm" className="w-full h-9 font-bold">
                                    Sign in
                                </Button>
                            </Link>
                            <Link href="/register">
                                <Button size="sm" variant="outline" className="w-full h-9">
                                    Create account
                                </Button>
                            </Link>
                        </div>
                    </div>
                ) : (
                    <form onSubmit={handleSubmit} className="space-y-3.5">
                        <div className="space-y-2">
                            <div className="flex items-center justify-between text-xs">
                                <Label htmlFor="bid-amount" className="text-xs font-bold text-foreground">
                                    Bid amount (USD)
                                </Label>
                                <span className="tabular-price text-muted-foreground">
                                    Min {formatCurrency(minBid)} · +{formatCurrencyCompact(bidIncrement)} step
                                </span>
                            </div>
                            <Input
                                id="bid-amount"
                                type="number"
                                value={bidAmount}
                                onChange={(e) => setBidAmount(e.target.value)}
                                min={minBid}
                                step="0.01"
                                className="tabular-price text-lg font-bold h-11 border-[var(--border-strong)] bg-background"
                                required
                            />
                            <div className="grid grid-cols-3 gap-2">
                                {quickSteps.map((val) => {
                                    const selected =
                                        Number.isFinite(parsedBidAmount) &&
                                        Math.abs(parsedBidAmount - val) < 0.005;
                                    return (
                                        <button
                                            key={val}
                                            type="button"
                                            onClick={() => setBidAmount(val.toFixed(2))}
                                            className={`px-2 py-2 rounded-[2px] border-[1.5px] text-xs font-bold tabular-price transition-colors ${
                                                selected
                                                    ? 'border-primary bg-[var(--primary-soft)] text-primary'
                                                    : 'border-border bg-background hover:border-[var(--border-strong)] text-foreground'
                                            }`}
                                        >
                                            {formatCurrencyCompact(val)}
                                        </button>
                                    );
                                })}
                            </div>
                        </div>

                        <div className="space-y-2.5">
                            <button
                                type="button"
                                onClick={() => setAutoBidEnabled((prev) => !prev)}
                                aria-pressed={autoBidEnabled}
                                className={`w-full flex items-center justify-between p-3 rounded-[2px] border-[1.5px] transition-colors text-left ${
                                    autoBidEnabled
                                        ? 'border-[var(--success)] bg-[var(--success-soft)]'
                                        : 'border-border bg-background hover:border-[var(--border-strong)]'
                                }`}
                            >
                                <div className="flex items-center gap-2">
                                    <Zap
                                        className={`h-4 w-4 shrink-0 ${
                                            autoBidEnabled ? 'text-[var(--success)]' : 'text-muted-foreground'
                                        }`}
                                    />
                                    <div>
                                        <span className="text-xs font-bold text-foreground block">
                                            Private proxy auto-bid
                                        </span>
                                        <span className="text-[11.5px] text-muted-foreground">
                                            Defend lead automatically up to your ceiling
                                        </span>
                                    </div>
                                </div>
                                <span
                                    className={`tabular-price text-xs font-bold ${
                                        autoBidEnabled ? 'text-[var(--success)]' : 'text-muted-foreground'
                                    }`}
                                >
                                    {autoBidEnabled ? 'ON' : 'OFF'}
                                </span>
                            </button>

                            {autoBidEnabled && (
                                <div className="space-y-1.5">
                                    <Label htmlFor="max-auto-bid" className="text-xs font-bold">
                                        Max proxy ceiling (USD)
                                    </Label>
                                    <Input
                                        id="max-auto-bid"
                                        type="number"
                                        value={maxAutoBid}
                                        onChange={(e) => setMaxAutoBid(e.target.value)}
                                        placeholder={(minBid + bidIncrement * 5).toFixed(2)}
                                        min={minBid}
                                        step="0.01"
                                        className="tabular-price h-10 bg-background"
                                        required
                                    />
                                    <p className="text-[11.5px] text-muted-foreground">
                                        Your ceiling stays private. BidStrike bids minimum increments up to this limit.
                                    </p>
                                </div>
                            )}
                        </div>

                        <Button type="submit" disabled={isLoading} className="w-full h-11 text-sm font-bold">
                            {isLoading
                                ? 'Submitting bid...'
                                : autoBidEnabled
                                  ? 'Place bid & set proxy'
                                  : `Place bid — ${formatCurrency(Number.isFinite(parsedBidAmount) ? parsedBidAmount : minBid)}`}
                        </Button>

                        {buyNowPrice && buyNowPrice > price && (
                            <Button
                                type="button"
                                variant="navy"
                                disabled={isLoading}
                                onClick={() => submitBid({ buyNow: true, amount: buyNowPrice })}
                                className="w-full h-10 gap-2 text-sm font-bold"
                            >
                                <ShoppingBag className="w-4 h-4" />
                                Buy now for {formatCurrency(buyNowPrice)}
                            </Button>
                        )}
                    </form>
                )}

                {watchActions}

                <div className="pt-3 border-t border-border flex items-start gap-2 text-[11.5px] text-muted-foreground leading-relaxed">
                    <ShieldCheck className="w-4 h-4 shrink-0 text-primary mt-0.5" />
                    <span>
                        Atomic server-side price lock prevents tie collisions.
                        {autoExtend ? ' Final-2-minute bids auto-extend the clock by +2 minutes.' : ''}
                    </span>
                </div>
            </div>
        </aside>
    );
}
