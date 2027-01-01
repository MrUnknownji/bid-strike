'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
import {
    Gavel,
    Eye,
    Trophy,
    Package,
    Plus,
    ArrowRight,
    Clock,
    Heart,
    RefreshCw,
    CreditCard,
    CheckCircle2,
} from 'lucide-react';
import { useMyAuctions } from '@/hooks/api/useAuctions';
import {
    useLikedAuctions,
    useUserBids,
    useUserWonAuctions,
    useWatchlist,
} from '@/hooks/api/useUser';
import { useAuth } from '@/context/AuthContext';
import { formatCurrency } from '@/lib/utils/formatters';

interface ListedAuction {
    _id: string;
    title: string;
    status: string;
    currentPrice: number;
    endTime: string;
    totalBids: number;
}

interface UserBidRecord {
    _id: string;
    amount: number;
    isWinning: boolean;
    isAutoBid?: boolean;
    createdAt: string;
    auction?: {
        _id: string;
        title: string;
        currentPrice: number;
        status: string;
        endTime: string;
    };
}

interface WonAuctionRecord {
    _id: string;
    title: string;
    currentPrice: number;
    endTime: string;
    status: string;
    paymentStatus?: string;
    seller?: { username: string };
}

export default function DashboardPage() {
    const router = useRouter();
    const { user, isLoading: authLoading } = useAuth();
    const isAuthenticated = Boolean(user);

    const {
        data: myAuctionsData,
        isLoading: auctionsLoading,
        error: auctionsError,
        refetch: refetchAuctions,
    } = useMyAuctions({ limit: 5 }, isAuthenticated);
    const { data: likedData, isLoading: likedLoading } = useLikedAuctions(isAuthenticated);
    const { data: watchlistData, isLoading: watchlistLoading } = useWatchlist(isAuthenticated);
    const { data: userBidsData, isLoading: bidsLoading } = useUserBids(isAuthenticated);
    const { data: wonAuctionsData, isLoading: wonLoading } = useUserWonAuctions(isAuthenticated);

    const isLoading =
        authLoading || auctionsLoading || likedLoading || watchlistLoading || bidsLoading || wonLoading;

    useEffect(() => {
        const token = localStorage.getItem('accessToken');
        if (!authLoading && !user && !token) {
            router.push('/login');
        }
    }, [authLoading, user, router]);

    const getStatusBadge = (status: string) => {
        const variants: Record<string, 'default' | 'secondary' | 'destructive' | 'outline'> = {
            active: 'default',
            scheduled: 'secondary',
            sold: 'default',
            ended: 'outline',
            cancelled: 'destructive',
        };
        return (
            <Badge variant={variants[status] || 'outline'} className="capitalize">
                {status}
            </Badge>
        );
    };

    if (isLoading) {
        return (
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
                <Skeleton className="h-10 w-56 mb-8" />
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
                    {Array.from({ length: 4 }).map((_, i) => (
                        <Skeleton key={i} className="h-24" />
                    ))}
                </div>
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <Skeleton className="h-64" />
                    <Skeleton className="h-64" />
                </div>
            </div>
        );
    }

    if (!user) return null;

    const recentAuctions: ListedAuction[] = myAuctionsData?.auctions || [];
    const totalListed: number = myAuctionsData?.total ?? recentAuctions.length;
    const myBids: UserBidRecord[] = userBidsData?.bids || [];
    const wonAuctions: WonAuctionRecord[] = wonAuctionsData?.auctions || [];

    // Deduplicate recent bids per auction for cleaner activity view
    const latestBidByAuction = Array.from(
        new Map(
            myBids
                .filter((b) => b.auction?._id)
                .map((b) => [b.auction!._id, b])
        ).values()
    ).slice(0, 5);

    const statCards = [
        {
            label: 'Listed lots',
            value: totalListed,
            icon: Package,
            href: '/dashboard/my-auctions',
        },
        {
            label: 'Lots won',
            value: wonAuctions.length,
            icon: Trophy,
            href: '#won-lots',
        },
        {
            label: 'Watchlist',
            value: watchlistData?.auctions?.length || 0,
            icon: Eye,
            href: '/dashboard/watchlist',
        },
        {
            label: 'Saved lots',
            value: likedData?.auctions?.length || 0,
            icon: Heart,
            href: '/dashboard/liked',
        },
    ];

    return (
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10 space-y-8">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                    <h1 className="font-display text-3xl font-semibold tracking-tight">
                        Welcome back, {user.username}
                    </h1>
                    <p className="text-muted-foreground text-sm mt-1">
                        Track active bids, manage your listings, and settle won auctions.
                    </p>
                </div>
                <div className="flex items-center gap-2">
                    <Link href="/auctions">
                        <Button variant="outline" size="sm">
                            Browse catalog
                        </Button>
                    </Link>
                    <Link href="/auctions/create">
                        <Button size="sm" className="gap-1.5">
                            <Plus className="w-4 h-4" />
                            List an item
                        </Button>
                    </Link>
                </div>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                {statCards.map((stat) => (
                    <Link key={stat.label} href={stat.href}>
                        <Card className="hover-lift cursor-pointer border-border">
                            <CardContent className="p-5">
                                <div className="flex items-center justify-between gap-3">
                                    <div>
                                        <p className="text-xs text-muted-foreground">{stat.label}</p>
                                        <p className="text-2xl font-semibold tabular-price mt-1">
                                            {stat.value}
                                        </p>
                                    </div>
                                    <div className="p-2.5 rounded-lg bg-primary/10 text-primary">
                                        <stat.icon className="w-4 h-4" />
                                    </div>
                                </div>
                            </CardContent>
                        </Card>
                    </Link>
                ))}
            </div>

            {/* Won Auctions Settlement Panel */}
            <section id="won-lots">
                <Card className="border-border">
                    <CardHeader className="flex flex-row items-center justify-between pb-3">
                        <CardTitle className="flex items-center gap-2 text-base">
                            <Trophy className="w-4 h-4 text-primary" />
                            Won auctions ({wonAuctions.length})
                        </CardTitle>
                    </CardHeader>
                    <CardContent>
                        {wonAuctions.length === 0 ? (
                            <p className="text-sm text-muted-foreground py-4">
                                Auctions you win will appear here with checkout and settlement status.
                            </p>
                        ) : (
                            <div className="divide-y divide-border">
                                {wonAuctions.map((lot) => (
                                    <div
                                        key={lot._id}
                                        className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                                    >
                                        <div className="min-w-0">
                                            <Link
                                                href={`/auctions/${lot._id}`}
                                                className="font-medium text-foreground hover:text-primary transition-colors truncate block"
                                            >
                                                {lot.title}
                                            </Link>
                                            <p className="text-xs text-muted-foreground mt-0.5">
                                                Winning bid{' '}
                                                <span className="tabular-price font-semibold text-foreground">
                                                    {formatCurrency(lot.currentPrice)}
                                                </span>
                                                {lot.seller?.username ? ` · Seller: ${lot.seller.username}` : ''}
                                            </p>
                                        </div>
                                        <div className="flex items-center gap-2 shrink-0">
                                            {lot.paymentStatus === 'completed' ? (
                                                <Badge className="bg-[var(--success)] text-white border-0 gap-1">
                                                    <CheckCircle2 className="w-3 h-3" />
                                                    Settled
                                                </Badge>
                                            ) : (
                                                <Link href={`/checkout?auction=${lot._id}`}>
                                                    <Button size="sm" className="gap-1.5">
                                                        <CreditCard className="w-3.5 h-3.5" />
                                                        Checkout
                                                    </Button>
                                                </Link>
                                            )}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </CardContent>
                </Card>
            </section>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Active Bids */}
                <Card className="border-border">
                    <CardHeader className="flex flex-row items-center justify-between pb-3">
                        <CardTitle className="flex items-center gap-2 text-base">
                            <Gavel className="w-4 h-4 text-primary" />
                            Recent bidding activity
                        </CardTitle>
                        <Link href="/auctions">
                            <Button variant="ghost" size="sm" className="gap-1 text-xs">
                                Explore <ArrowRight className="w-3.5 h-3.5" />
                            </Button>
                        </Link>
                    </CardHeader>
                    <CardContent>
                        {latestBidByAuction.length === 0 ? (
                            <div className="text-center py-8 space-y-2">
                                <p className="text-sm text-muted-foreground">No bids placed yet</p>
                                <Link href="/auctions">
                                    <Button variant="outline" size="sm">
                                        Browse live auctions
                                    </Button>
                                </Link>
                            </div>
                        ) : (
                            <div className="space-y-2.5">
                                {latestBidByAuction.map((bid) => (
                                    <Link
                                        key={bid._id}
                                        href={`/auctions/${bid.auction!._id}`}
                                        className="flex items-center justify-between gap-3 p-3 rounded-lg bg-muted/50 hover:bg-muted transition-colors"
                                    >
                                        <div className="min-w-0">
                                            <p className="text-sm font-medium truncate">
                                                {bid.auction!.title}
                                            </p>
                                            <p className="text-xs text-muted-foreground mt-0.5">
                                                Your bid{' '}
                                                <span className="tabular-price font-medium text-foreground">
                                                    {formatCurrency(bid.amount)}
                                                </span>{' '}
                                                · Current{' '}
                                                <span className="tabular-price">
                                                    {formatCurrency(bid.auction!.currentPrice)}
                                                </span>
                                            </p>
                                        </div>
                                        <Badge
                                            variant={bid.isWinning ? 'default' : 'secondary'}
                                            className={
                                                bid.isWinning
                                                    ? 'bg-[var(--success)] text-white border-0 shrink-0'
                                                    : 'shrink-0'
                                            }
                                        >
                                            {bid.isWinning ? 'Leading' : 'Outbid'}
                                        </Badge>
                                    </Link>
                                ))}
                            </div>
                        )}
                    </CardContent>
                </Card>

                {/* Seller Listings */}
                <Card className="border-border">
                    <CardHeader className="flex flex-row items-center justify-between pb-3">
                        <CardTitle className="flex items-center gap-2 text-base">
                            <Package className="w-4 h-4 text-primary" />
                            My listings ({totalListed})
                        </CardTitle>
                        <div className="flex items-center gap-1">
                            {auctionsError && (
                                <Button variant="ghost" size="sm" onClick={() => refetchAuctions()}>
                                    <RefreshCw className="w-4 h-4" />
                                </Button>
                            )}
                            <Link href="/dashboard/my-auctions">
                                <Button variant="ghost" size="sm" className="gap-1 text-xs">
                                    Manage all <ArrowRight className="w-3.5 h-3.5" />
                                </Button>
                            </Link>
                        </div>
                    </CardHeader>
                    <CardContent>
                        {auctionsError ? (
                            <div className="text-center py-8 space-y-3">
                                <p className="text-sm text-muted-foreground">Failed to load your listings</p>
                                <Button variant="outline" size="sm" onClick={() => refetchAuctions()} className="gap-1.5">
                                    <RefreshCw className="w-3.5 h-3.5" />
                                    Retry
                                </Button>
                            </div>
                        ) : recentAuctions.length > 0 ? (
                            <div className="space-y-2.5">
                                {recentAuctions.map((auction) => (
                                    <Link
                                        key={auction._id}
                                        href={`/auctions/${auction._id}`}
                                        className="flex items-center justify-between gap-3 p-3 rounded-lg bg-muted/50 hover:bg-muted transition-colors"
                                    >
                                        <div className="flex-1 min-w-0">
                                            <p className="text-sm font-medium truncate">{auction.title}</p>
                                            <p className="text-xs text-muted-foreground flex items-center gap-2 mt-0.5">
                                                <span className="tabular-price font-medium text-foreground">
                                                    {formatCurrency(auction.currentPrice)}
                                                </span>
                                                <span className="flex items-center gap-1">
                                                    <Clock className="w-3 h-3" />
                                                    {new Date(auction.endTime).toLocaleDateString()}
                                                </span>
                                            </p>
                                        </div>
                                        {getStatusBadge(auction.status)}
                                    </Link>
                                ))}
                            </div>
                        ) : (
                            <div className="text-center py-8 space-y-2">
                                <p className="text-sm text-muted-foreground">You have not listed any auctions yet</p>
                                <Link href="/auctions/create">
                                    <Button variant="outline" size="sm">
                                        Create your first listing
                                    </Button>
                                </Link>
                            </div>
                        )}
                    </CardContent>
                </Card>
            </div>
        </div>
    );
}
