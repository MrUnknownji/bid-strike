'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Skeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import BidSection from '@/components/auction/BidSection';
import BidHistory from '@/components/auction/BidHistory';
import { formatCurrency, formatCurrencyCompact, formatLotCode } from '@/lib/utils/formatters';
import {
    Trash2,
    AlertTriangle,
    Pencil,
    Heart,
    Eye,
    RefreshCw,
    ArrowLeft,
    Truck,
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
            <div className="grid grid-cols-1 lg:grid-cols-[1.32fr_0.92fr] gap-6">
                <Skeleton className="aspect-[4/3] rounded-[2px]" />
                <div className="space-y-4">
                    <Skeleton className="h-24 w-full rounded-[2px]" />
                    <Skeleton className="h-64 w-full rounded-[2px]" />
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
                <h1 className="font-display text-3xl font-bold">
                    {error ? 'Unable to load auction' : 'Auction not found'}
                </h1>
                <p className="text-muted-foreground text-sm">
                    {error?.message || 'This lot may have been removed or the URL is invalid.'}
                </p>
                <div className="flex justify-center gap-3">
                    <Link href="/auctions">
                        <Button variant="outline">Back to live floor</Button>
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
    const isWinner = Boolean(user && auction.winner?._id === user.id && effectiveStatus === 'sold');
    const lotCode = formatLotCode(auction._id);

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

    const ownerActions = isOwner ? (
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
                aria-label="Delete auction"
                className="text-destructive hover:bg-destructive hover:text-destructive-foreground"
            >
                <Trash2 className="w-3.5 h-3.5" />
            </Button>
        </div>
    ) : null;

    const watchActions =
        user && !isOwner ? (
            <div className="grid grid-cols-2 gap-2">
                <Button
                    variant={isWatching ? 'navy' : 'outline'}
                    size="sm"
                    onClick={() => toggleWatchlist.mutate(id)}
                    disabled={toggleWatchlist.isPending}
                    className="h-9 gap-1.5"
                >
                    <Eye className="w-3.5 h-3.5" />
                    {isWatching ? 'Watching' : `Watch (${auction.watchCount})`}
                </Button>
                <Button
                    variant={isLiked ? 'navy' : 'outline'}
                    size="sm"
                    onClick={() => toggleLike.mutate(id)}
                    disabled={toggleLike.isPending}
                    className="h-9 gap-1.5"
                >
                    <Heart className={`w-3.5 h-3.5 ${isLiked ? 'fill-current' : ''}`} />
                    {isLiked ? 'Saved' : 'Save lot'}
                </Button>
            </div>
        ) : null;

    return (
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-7">
            {/* Breadcrumb */}
            <div className="mb-4 flex items-center justify-between gap-4 flex-wrap text-xs sm:text-sm">
                <Link
                    href="/auctions"
                    className="inline-flex items-center gap-1.5 font-semibold text-muted-foreground hover:text-foreground transition-colors"
                >
                    <ArrowLeft className="w-4 h-4" />
                    Back to live floor
                </Link>

                <div className="flex items-center gap-2 tabular-price text-xs text-muted-foreground">
                    <span>LOT {lotCode}</span>
                    {auction.category && (
                        <>
                            <span>·</span>
                            <Link href={`/auctions?category=${auction.category._id}`} className="hover:text-foreground">
                                {auction.category.name}
                            </Link>
                        </>
                    )}
                </div>
            </div>

            {isWinner && (
                <div className="mb-5 rounded-[2px] border-[1.5px] border-[var(--success)]/40 bg-[var(--success-soft)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="flex items-start gap-3">
                        <Trophy className="w-5 h-5 text-[var(--success)] shrink-0 mt-0.5" />
                        <div>
                            <p className="font-display font-bold text-foreground">
                                You won this auction at {formatCurrency(effectivePrice)}
                            </p>
                            <p className="text-xs sm:text-sm text-muted-foreground">
                                Complete test or sandbox checkout to finalize your order and notify the seller.
                            </p>
                        </div>
                    </div>
                    <Link href={`/checkout?auction=${auction._id}`}>
                        <Button size="sm" className="shrink-0 font-bold">
                            Proceed to checkout
                        </Button>
                    </Link>
                </div>
            )}

            {/* Mobile-first flex stack with desktop 2-column grid:
                Mobile order: Photo -> Bidding Cockpit -> Inspection -> Bid Ladder -> Seller */}
            <div className="flex flex-col lg:grid lg:grid-cols-[1.32fr_0.92fr] gap-5 lg:gap-6 items-start">
                {/* Left Column Wrapper (display: contents on mobile so cockpit slots cleanly after media) */}
                <div className="contents lg:block lg:space-y-4">
                    {/* Media Stage */}
                    <div className="order-1 w-full bg-card border-[1.5px] border-border rounded-[2px] overflow-hidden">
                        <div className="relative aspect-[4/3] bg-[var(--surface-alt)] flex items-center justify-center">
                            {auction.images[selectedImage] ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                    src={auction.images[selectedImage]}
                                    alt={auction.title}
                                    className="w-full h-full object-contain bg-[var(--surface-alt)]"
                                />
                            ) : (
                                <div className="flex flex-col items-center justify-center text-muted-foreground gap-2">
                                    <ImageOff className="w-8 h-8" />
                                    <span className="text-sm">No image provided</span>
                                </div>
                            )}

                            <div className="absolute bottom-0 inset-x-0 bg-[#11161e]/88 text-slate-50 px-3.5 py-2 flex items-center justify-between gap-2 text-xs">
                                <span className="tabular-price capitalize">
                                    <strong>LOT {lotCode}</strong> · {auction.condition.replace(/-/g, ' ')}
                                </span>
                                <span className="tabular-price hidden sm:inline">
                                    {auction.viewCount} views · {auction.watchCount} watching
                                </span>
                            </div>
                        </div>

                        {auction.images.length > 1 && (
                            <div className="grid grid-cols-4 sm:grid-cols-5 gap-2 p-2.5 border-t border-border bg-card">
                                {auction.images.map((img, i) => (
                                    <button
                                        key={`${img}-${i}`}
                                        type="button"
                                        onClick={() => setSelectedImage(i)}
                                        aria-label={`View image ${i + 1}`}
                                        className={`aspect-[4/3] rounded-[2px] border-2 overflow-hidden bg-[var(--surface-alt)] transition-opacity ${
                                            i === selectedImage
                                                ? 'border-primary opacity-100'
                                                : 'border-transparent opacity-70 hover:opacity-100'
                                        }`}
                                    >
                                        {/* eslint-disable-next-line @next/next/no-img-element */}
                                        <img src={img} alt="" className="w-full h-full object-cover" />
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>

                    {/* Lot Inspection & Shipping Panel */}
                    <section className="order-3 w-full bg-card border-[1.5px] border-border rounded-[2px] overflow-hidden">
                        <div className="px-4 py-3 border-b border-border flex items-center justify-between gap-2 flex-wrap">
                            <h2 className="font-display font-bold text-[15px] text-foreground">
                                Lot inspection &amp; shipping
                            </h2>
                            <div className="flex items-center gap-1.5">
                                {auction.hasReserve && (
                                    <Badge variant={auction.reserveMet ? 'teal' : 'secondary'}>
                                        {auction.reserveMet ? 'Reserve met' : 'Reserve not met'}
                                    </Badge>
                                )}
                                {auction.autoExtend && (
                                    <Badge variant="outline">Anti-sniping (+2m)</Badge>
                                )}
                            </div>
                        </div>

                        <div className="p-4 sm:p-5 space-y-4">
                            <p className="text-sm text-muted-foreground whitespace-pre-wrap leading-relaxed">
                                {auction.description}
                            </p>

                            <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3.5 border-t border-border text-xs">
                                <div>
                                    <dt className="text-muted-foreground">Opening bid</dt>
                                    <dd className="font-bold text-sm text-foreground tabular-price mt-0.5">
                                        {formatCurrencyCompact(auction.startingPrice)}
                                    </dd>
                                </div>
                                <div>
                                    <dt className="text-muted-foreground">Min increment</dt>
                                    <dd className="font-bold text-sm text-foreground tabular-price mt-0.5">
                                        +{formatCurrencyCompact(auction.bidIncrement)}
                                    </dd>
                                </div>
                                <div>
                                    <dt className="text-muted-foreground">Condition</dt>
                                    <dd className="font-bold text-sm text-foreground capitalize mt-0.5">
                                        {auction.condition.replace(/-/g, ' ')}
                                    </dd>
                                </div>
                                <div>
                                    <dt className="text-muted-foreground">Views / Watchers</dt>
                                    <dd className="font-bold text-sm text-foreground tabular-price mt-0.5">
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
                    </section>

                    {/* Order-Book Live Bid Ladder */}
                    <section className="order-4 w-full bg-card border-[1.5px] border-border rounded-[2px] overflow-hidden">
                        <div className="px-4 py-3 border-b border-border flex items-center justify-between gap-2 flex-wrap">
                            <h2 className="font-display font-bold text-[15px] text-foreground">
                                Live bid ladder ({effectiveTotalBids})
                            </h2>
                            <span className="text-xs text-muted-foreground">
                                Proxy ceilings remain private
                            </span>
                        </div>
                        <BidHistory auctionId={auction._id} refreshTrigger={bidRefreshTrigger} />
                    </section>
                </div>

                {/* Right Column: Sticky Cockpit + Seller Panel */}
                <div className="contents lg:block lg:space-y-4 lg:sticky lg:top-[76px]">
                    <div className="order-2 w-full">
                        <BidSection
                            auctionId={auction._id}
                            title={auction.title}
                            currentPrice={effectivePrice}
                            startingPrice={auction.startingPrice}
                            totalBids={effectiveTotalBids}
                            bidIncrement={auction.bidIncrement}
                            buyNowPrice={auction.buyNowPrice}
                            endTime={effectiveEndTime}
                            status={effectiveStatus}
                            hasReserve={auction.hasReserve}
                            reserveMet={auction.reserveMet}
                            isEnded={isEnded}
                            isOwner={isOwner}
                            startTime={auction.startTime}
                            autoExtend={auction.autoExtend}
                            ownerActions={ownerActions}
                            watchActions={watchActions}
                            onCountdownEnd={handleCountdownEnd}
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
                    </div>

                    {/* Seller Box */}
                    <section className="order-5 w-full bg-card border-[1.5px] border-border rounded-[2px] overflow-hidden">
                        <div className="px-4 py-2.5 border-b border-border bg-[var(--surface-alt)] text-xs font-bold text-muted-foreground">
                            SELLER
                        </div>
                        <div className="p-4">
                            <Link
                                href={auction.seller._id ? `/users/${auction.seller._id}` : '#'}
                                className="flex items-center justify-between gap-3 group"
                            >
                                <div className="flex items-center gap-3 min-w-0">
                                    <div className="w-10 h-10 rounded-[2px] flex items-center justify-center overflow-hidden bg-[var(--navy)] text-[var(--navy-foreground)] font-display font-bold shrink-0">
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
                                <span className="text-xs font-bold text-primary shrink-0">
                                    View profile
                                </span>
                            </Link>
                        </div>
                    </section>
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
