'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Skeleton } from '@/components/ui/skeleton';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import CountdownTimer from '@/components/auction/CountdownTimer';
import BidSection from '@/components/auction/BidSection';
import BidHistory from '@/components/auction/BidHistory';
import { formatCurrency } from '@/lib/utils/formatters';
import {
    Trash2,
    AlertTriangle,
    Pencil,
    Heart,
    Eye,
    RefreshCw,
    ArrowLeft,
    Truck,
    ShieldCheck,
    Trophy,
    Star,
    ImageOff,
} from 'lucide-react';
import { useAuction, useDeleteAuction } from '@/hooks/api/useAuctions';
import { useToggleLike, useToggleWatchlist, useUserAuctionStatus } from '@/hooks/api/useUser';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/context/AuthContext';
import type { PublicAuctionSummary } from '@/lib/services/publicCatalog';

function PageLoader() {
    return (
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
                <Skeleton className="lg:col-span-7 aspect-[4/3] rounded-xl" />
                <div className="lg:col-span-5 space-y-4">
                    <Skeleton className="h-9 w-3/4" />
                    <Skeleton className="h-20 w-full" />
                    <Skeleton className="h-48 w-full" />
                </div>
            </div>
        </div>
    );
}

interface AuctionDetailClientProps {
    id: string;
    initialAuction: PublicAuctionSummary | null;
}

export default function AuctionDetailClient({ id, initialAuction }: AuctionDetailClientProps) {
    const router = useRouter();
    const queryClient = useQueryClient();
    const { user } = useAuth();

    const { data, isLoading, error, refetch } = useAuction(id);
    const auction: PublicAuctionSummary | null = data?.auction ?? initialAuction;

    const { data: userStatus } = useUserAuctionStatus(id, !!user);
    const isLiked = userStatus?.liked || false;
    const isWatching = userStatus?.watching || false;

    const deleteAuction = useDeleteAuction();
    const toggleLike = useToggleLike();
    const toggleWatchlist = useToggleWatchlist();

    const [selectedImage, setSelectedImage] = useState(0);
    const [showDeleteDialog, setShowDeleteDialog] = useState(false);
    const [bidRefreshTrigger, setBidRefreshTrigger] = useState(0);
    const [liveOverrides, setLiveOverrides] = useState<{
        price?: number;
        totalBids?: number;
        endTime?: string;
        status?: string;
    }>({});

    const handleDelete = async () => {
        try {
            await deleteAuction.mutateAsync(id);
            router.push('/dashboard/my-auctions');
        } catch (err) {
            console.error('Failed to delete auction:', err);
        } finally {
            setShowDeleteDialog(false);
        }
    };

    if (isLoading && !auction) return <PageLoader />;

    if ((error && !auction) || !auction) {
        return (
            <div className="max-w-3xl mx-auto px-4 py-16 text-center space-y-4">
                <h1 className="font-display text-3xl font-semibold">
                    {error ? 'Unable to load auction' : 'Auction not found'}
                </h1>
                <p className="text-muted-foreground text-sm">
                    {error?.message || 'This lot may have been removed or the URL is invalid.'}
                </p>
                <div className="flex justify-center gap-3">
                    <Link href="/auctions">
                        <Button variant="outline">Back to catalog</Button>
                    </Link>
                    <Button onClick={() => refetch()} className="gap-2">
                        <RefreshCw className="w-4 h-4" />
                        Retry
                    </Button>
                </div>
            </div>
        );
    }

    const effectivePrice = Math.max(auction.currentPrice, liveOverrides.price ?? 0);
    const effectiveTotalBids = Math.max(auction.totalBids, liveOverrides.totalBids ?? 0);
    const effectiveEndTime =
        liveOverrides.endTime &&
        new Date(liveOverrides.endTime).getTime() > new Date(auction.endTime).getTime()
            ? liveOverrides.endTime
            : auction.endTime;
    const effectiveStatus =
        auction.status === 'sold' || auction.status === 'ended' || auction.status === 'cancelled'
            ? auction.status
            : (liveOverrides.status ?? auction.status);

    const isEnded =
        new Date(effectiveEndTime) <= new Date() ||
        effectiveStatus === 'ended' ||
        effectiveStatus === 'sold' ||
        effectiveStatus === 'cancelled';

    const isOwner = Boolean(user && auction.seller._id === user.id);
    const isWinner = Boolean(user && auction.winner?._id === user.id && isEnded);

    const handleCountdownEnd = () => {
        setTimeout(() => {
            queryClient.invalidateQueries({ queryKey: ['auction', id] });
            setBidRefreshTrigger((prev) => prev + 1);
        }, 400);
    };

    const canEdit = () => {
        if (!isOwner) return false;
        if (effectiveStatus !== 'scheduled' && effectiveStatus !== 'draft') return false;
        const minutesUntilStart = (new Date(auction.startTime).getTime() - Date.now()) / (1000 * 60);
        return minutesUntilStart >= 30;
    };

    return (
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-10">
            <div className="mb-6 flex items-center justify-between gap-4 flex-wrap">
                <Link
                    href="/auctions"
                    className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"
                >
                    <ArrowLeft className="w-4 h-4" />
                    Back to catalog
                </Link>

                {auction.category && (
                    <Link href={`/auctions?category=${auction.category._id}`}>
                        <Badge variant="secondary" className="font-normal">
                            {auction.category.name}
                        </Badge>
                    </Link>
                )}
            </div>

            {isWinner && (
                <div className="mb-6 rounded-xl border border-[var(--success)]/30 bg-[var(--success)]/10 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="flex items-start gap-3">
                        <Trophy className="w-5 h-5 text-[var(--success)] shrink-0 mt-0.5" />
                        <div>
                            <p className="font-semibold text-foreground">
                                You won this auction at {formatCurrency(effectivePrice)}
                            </p>
                            <p className="text-sm text-muted-foreground">
                                Complete test or sandbox checkout to finalize your order and notify the seller.
                            </p>
                        </div>
                    </div>
                    <Link href={`/checkout?auction=${auction._id}`}>
                        <Button size="sm" className="shrink-0">
                            Proceed to checkout
                        </Button>
                    </Link>
                </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10">
                {/* Left: Photography & Description */}
                <div className="lg:col-span-7 space-y-6">
                    <div className="space-y-3">
                        <div className="aspect-[4/3] bg-card rounded-xl border border-border overflow-hidden flex items-center justify-center">
                            {auction.images[selectedImage] ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                    src={auction.images[selectedImage]}
                                    alt={auction.title}
                                    className="w-full h-full object-contain bg-muted/30"
                                />
                            ) : (
                                <div className="flex flex-col items-center justify-center text-muted-foreground gap-2">
                                    <ImageOff className="w-8 h-8" />
                                    <span className="text-sm">No image provided</span>
                                </div>
                            )}
                        </div>

                        {auction.images.length > 1 && (
                            <div className="flex gap-2.5 overflow-x-auto pb-1">
                                {auction.images.map((img, i) => (
                                    <button
                                        key={`${img}-${i}`}
                                        type="button"
                                        onClick={() => setSelectedImage(i)}
                                        aria-label={`View image ${i + 1}`}
                                        className={`w-20 h-16 flex-shrink-0 rounded-md border-2 overflow-hidden bg-muted transition-colors ${
                                            i === selectedImage
                                                ? 'border-primary'
                                                : 'border-border hover:border-primary/50'
                                        }`}
                                    >
                                        {/* eslint-disable-next-line @next/next/no-img-element */}
                                        <img src={img} alt="" className="w-full h-full object-cover" />
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>

                    <div className="rounded-xl border border-border bg-card p-6 space-y-4">
                        <h2 className="font-display text-xl font-semibold text-foreground">
                            Lot description &amp; details
                        </h2>
                        <p className="text-sm sm:text-base text-muted-foreground whitespace-pre-wrap leading-relaxed">
                            {auction.description}
                        </p>

                        <Separator />

                        <dl className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-sm">
                            <div>
                                <dt className="text-xs text-muted-foreground">Condition</dt>
                                <dd className="font-medium capitalize mt-0.5">
                                    {auction.condition.replace(/-/g, ' ')}
                                </dd>
                            </div>
                            <div>
                                <dt className="text-xs text-muted-foreground">Opening bid</dt>
                                <dd className="font-medium tabular-price mt-0.5">
                                    {formatCurrency(auction.startingPrice)}
                                </dd>
                            </div>
                            <div>
                                <dt className="text-xs text-muted-foreground">Min increment</dt>
                                <dd className="font-medium tabular-price mt-0.5">
                                    {formatCurrency(auction.bidIncrement)}
                                </dd>
                            </div>
                            <div>
                                <dt className="text-xs text-muted-foreground">Views / Watchers</dt>
                                <dd className="font-medium tabular-price mt-0.5">
                                    {auction.viewCount} / {auction.watchCount}
                                </dd>
                            </div>
                        </dl>

                        {auction.shippingInfo && (
                            <div className="pt-2 flex items-center gap-2 text-xs text-muted-foreground">
                                <Truck className="w-4 h-4 text-primary shrink-0" />
                                <span>
                                    {auction.shippingInfo.available
                                        ? `Shipping available${
                                              auction.shippingInfo.cost
                                                  ? ` (${formatCurrency(auction.shippingInfo.cost)})`
                                                  : ' (Free)'
                                          }${
                                              auction.shippingInfo.estimatedDays
                                                  ? ` · Est. ${auction.shippingInfo.estimatedDays} days`
                                                  : ''
                                          }`
                                        : 'Local pickup or buyer-arranged shipping'}
                                </span>
                            </div>
                        )}
                    </div>

                    {/* Bid History */}
                    <div className="space-y-4">
                        <div className="flex items-center justify-between">
                            <h2 className="font-display text-xl font-semibold text-foreground">
                                Bid history ({effectiveTotalBids})
                            </h2>
                            <span className="text-xs text-muted-foreground">
                                Proxy ceilings remain private
                            </span>
                        </div>
                        <BidHistory auctionId={auction._id} refreshTrigger={bidRefreshTrigger} />
                    </div>
                </div>

                {/* Right: Saleroom Bid Column */}
                <div className="lg:col-span-5 space-y-5">
                    <div className="space-y-3">
                        <div className="flex items-start justify-between gap-3">
                            <h1 className="font-display text-2xl sm:text-3xl font-semibold text-foreground leading-tight">
                                {auction.title}
                            </h1>
                            {isOwner && (
                                <div className="flex gap-1.5 shrink-0">
                                    {canEdit() && (
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            onClick={() => router.push(`/auctions/${id}/edit`)}
                                        >
                                            <Pencil className="w-3.5 h-3.5 mr-1" />
                                            Edit
                                        </Button>
                                    )}
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        onClick={() => setShowDeleteDialog(true)}
                                        className="text-destructive hover:bg-destructive hover:text-destructive-foreground"
                                    >
                                        <Trash2 className="w-3.5 h-3.5" />
                                    </Button>
                                </div>
                            )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                            {auction.hasReserve && (
                                <Badge variant={auction.reserveMet ? 'default' : 'secondary'} className="text-xs">
                                    {auction.reserveMet ? 'Reserve met' : 'Reserve not yet met'}
                                </Badge>
                            )}
                            {auction.autoExtend && (
                                <Badge variant="outline" className="text-xs gap-1 font-normal">
                                    <ShieldCheck className="w-3 h-3 text-primary" />
                                    Anti-sniping (+2m)
                                </Badge>
                            )}
                        </div>
                    </div>

                    {/* Price & Countdown Summary Box */}
                    <div className="rounded-xl border border-border bg-card p-5 flex flex-wrap items-center justify-between gap-4">
                        <div>
                            <p className="text-xs text-muted-foreground">
                                {effectiveTotalBids > 0 ? 'Current bid' : 'Opening bid'}
                            </p>
                            <p className="text-3xl font-semibold text-foreground tabular-price mt-0.5">
                                {formatCurrency(effectivePrice)}
                            </p>
                            <p className="text-xs text-muted-foreground mt-1">
                                {effectiveTotalBids === 1
                                    ? '1 bid placed'
                                    : `${effectiveTotalBids} bids placed`}
                            </p>
                        </div>
                        <div className="sm:text-right">
                            <p className="text-xs text-muted-foreground mb-1.5">
                                {isEnded ? 'Status' : 'Time remaining'}
                            </p>
                            <CountdownTimer
                                endTime={effectiveEndTime}
                                onEnd={handleCountdownEnd}
                                isClosed={isEnded}
                                closedLabel={effectiveStatus === 'sold' ? 'Sold' : 'Ended'}
                            />
                        </div>
                    </div>

                    {user && !isOwner && (
                        <div className="flex gap-2">
                            <Button
                                variant={isLiked ? 'default' : 'outline'}
                                size="sm"
                                onClick={() => toggleLike.mutate(id)}
                                disabled={toggleLike.isPending}
                                className="flex-1 gap-1.5"
                            >
                                <Heart className={`w-4 h-4 ${isLiked ? 'fill-current' : ''}`} />
                                {isLiked ? 'Saved' : 'Save'}
                            </Button>
                            <Button
                                variant={isWatching ? 'default' : 'outline'}
                                size="sm"
                                onClick={() => toggleWatchlist.mutate(id)}
                                disabled={toggleWatchlist.isPending}
                                className="flex-1 gap-1.5"
                            >
                                <Eye className="w-4 h-4" />
                                {isWatching ? 'Watching' : 'Watch lot'}
                            </Button>
                        </div>
                    )}

                    <BidSection
                        auctionId={auction._id}
                        currentPrice={effectivePrice}
                        startingPrice={auction.startingPrice}
                        totalBids={effectiveTotalBids}
                        bidIncrement={auction.bidIncrement}
                        buyNowPrice={auction.buyNowPrice}
                        isEnded={isEnded}
                        isOwner={isOwner}
                        startTime={auction.startTime}
                        autoExtend={auction.autoExtend}
                        onPriceUpdate={(u) =>
                            setLiveOverrides((prev) => ({
                                ...prev,
                                price: u.price,
                                ...(u.totalBids !== undefined && { totalBids: u.totalBids }),
                                ...(u.endTime && { endTime: u.endTime }),
                                ...(u.status && { status: u.status }),
                            }))
                        }
                        onBidPlaced={() => {
                            queryClient.invalidateQueries({ queryKey: ['auction', id] });
                            setBidRefreshTrigger((prev) => prev + 1);
                        }}
                    />

                    {/* Seller Card */}
                    <Card className="border-border">
                        <CardHeader className="pb-3">
                            <CardTitle className="text-sm font-semibold">Seller</CardTitle>
                        </CardHeader>
                        <CardContent>
                            <Link
                                href={auction.seller._id ? `/users/${auction.seller._id}` : '#'}
                                className="flex items-center justify-between gap-3 group"
                            >
                                <div className="flex items-center gap-3 min-w-0">
                                    <div className="w-10 h-10 rounded-full flex items-center justify-center overflow-hidden bg-primary text-primary-foreground font-semibold shrink-0">
                                        {auction.seller.avatar &&
                                        !auction.seller.avatar.startsWith('default-') ? (
                                            // eslint-disable-next-line @next/next/no-img-element
                                            <img
                                                src={auction.seller.avatar}
                                                alt=""
                                                className="w-full h-full object-cover"
                                            />
                                        ) : (
                                            <span>{auction.seller.username[0]?.toUpperCase()}</span>
                                        )}
                                    </div>
                                    <div className="min-w-0">
                                        <p className="font-semibold text-sm text-foreground group-hover:text-primary transition-colors truncate">
                                            {auction.seller.username}
                                        </p>
                                        <p className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5">
                                            <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-500" />
                                            {(auction.seller.rating || 0).toFixed(1)} / 5
                                            {auction.seller.totalReviews
                                                ? ` (${auction.seller.totalReviews} reviews)`
                                                : ' (No reviews yet)'}
                                        </p>
                                    </div>
                                </div>
                                <span className="text-xs font-medium text-primary shrink-0">
                                    View profile
                                </span>
                            </Link>
                        </CardContent>
                    </Card>
                </div>
            </div>

            <Dialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle className="flex items-center gap-2">
                            <AlertTriangle className="w-5 h-5 text-destructive" />
                            Delete auction
                        </DialogTitle>
                        <DialogDescription>
                            Are you sure you want to delete &ldquo;{auction.title}&rdquo;? This action cannot be undone.
                        </DialogDescription>
                    </DialogHeader>
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setShowDeleteDialog(false)}>
                            Cancel
                        </Button>
                        <Button variant="destructive" onClick={handleDelete} disabled={deleteAuction.isPending}>
                            {deleteAuction.isPending ? 'Deleting...' : 'Delete auction'}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    );
}
