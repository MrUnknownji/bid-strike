import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import AuctionGrid from '@/components/auction/AuctionGrid';
import AuctionCard from '@/components/auction/AuctionCard';
import { getHomepageCatalog } from '@/lib/services/publicCatalog';
import { formatCurrency, formatTimeRemaining } from '@/lib/utils/formatters';
import {
    Gavel,
    ShieldCheck,
    Zap,
    Clock,
    CreditCard,
    Layers,
    ChevronRight,
} from 'lucide-react';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
    const catalog = await getHomepageCatalog();
    const { featuredAuction, liveAuctions, recentClosedAuctions, categories, stats } = catalog;

    const showcaseLots = liveAuctions.length > 0 ? liveAuctions : recentClosedAuctions;
    const isShowingClosed = liveAuctions.length === 0 && recentClosedAuctions.length > 0;

    return (
        <div className="bg-background">
            {/* Editorial Saleroom Hero */}
            <section className="border-b border-border bg-card">
                <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16 lg:py-20">
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
                        <div className="lg:col-span-7 space-y-6">
                            <div className="inline-flex items-center gap-2 text-xs font-medium text-muted-foreground border border-border rounded-full px-3 py-1 bg-background">
                                <span className="w-2 h-2 rounded-full bg-[var(--live)]" />
                                <span>
                                    {stats.activeLots > 0
                                        ? `${stats.activeLots} live ${stats.activeLots === 1 ? 'lot' : 'lots'} open for bidding`
                                        : 'Timed online saleroom'}
                                </span>
                            </div>

                            <h1 className="font-display text-4xl sm:text-5xl lg:text-[3.5rem] font-semibold text-foreground leading-[1.08] tracking-tight max-w-2xl">
                                Timed online auctions with real-time bidding.
                            </h1>

                            <p className="text-base sm:text-lg text-muted-foreground leading-relaxed max-w-xl">
                                Bid on collectibles, electronics, design objects, and specialty gear. Every bid is validated server-side with atomic concurrency locks, private proxy ceilings, and instant outbid alerts.
                            </p>

                            <div className="flex flex-wrap items-center gap-3 pt-1">
                                <Link href="/auctions">
                                    <Button size="lg" className="h-11 px-6 text-sm font-semibold">
                                        Explore auctions
                                    </Button>
                                </Link>
                                <Link href="/auctions/create">
                                    <Button size="lg" variant="outline" className="h-11 px-6 text-sm font-medium gap-2">
                                        <Gavel className="w-4 h-4" />
                                        List an item
                                    </Button>
                                </Link>
                            </div>

                            {/* Live Catalog Telemetry (only real database counts) */}
                            {(stats.activeLots > 0 || stats.upcomingLots > 0 || stats.totalBids > 0 || stats.categoryCount > 0) && (
                                <dl className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-6 border-t border-border max-w-xl">
                                    <div>
                                        <dt className="text-xs text-muted-foreground">Live lots</dt>
                                        <dd className="text-xl font-semibold tabular-price text-foreground mt-0.5">
                                            {stats.activeLots}
                                        </dd>
                                    </div>
                                    <div>
                                        <dt className="text-xs text-muted-foreground">Upcoming</dt>
                                        <dd className="text-xl font-semibold tabular-price text-foreground mt-0.5">
                                            {stats.upcomingLots}
                                        </dd>
                                    </div>
                                    <div>
                                        <dt className="text-xs text-muted-foreground">Bids recorded</dt>
                                        <dd className="text-xl font-semibold tabular-price text-foreground mt-0.5">
                                            {stats.totalBids}
                                        </dd>
                                    </div>
                                    <div>
                                        <dt className="text-xs text-muted-foreground">Categories</dt>
                                        <dd className="text-xl font-semibold tabular-price text-foreground mt-0.5">
                                            {stats.categoryCount}
                                        </dd>
                                    </div>
                                </dl>
                            )}
                        </div>

                        {/* Spotlight Lot Card */}
                        <div className="lg:col-span-5">
                            {featuredAuction ? (
                                <div className="space-y-3">
                                    <div className="flex items-center justify-between text-xs text-muted-foreground px-1">
                                        <span className="font-medium text-foreground">
                                            {featuredAuction.status === 'active'
                                                ? 'Featured live lot'
                                                : featuredAuction.status === 'scheduled'
                                                  ? 'Next scheduled lot'
                                                  : 'Recent lot result'}
                                        </span>
                                        <span className="tabular-price">
                                            {featuredAuction.status === 'active'
                                                ? `Closes in ${formatTimeRemaining(featuredAuction.endTime)}`
                                                : `Hammer ${formatCurrency(featuredAuction.currentPrice)}`}
                                        </span>
                                    </div>
                                    <AuctionCard auction={featuredAuction} className="shadow-md" />
                                </div>
                            ) : (
                                <div className="rounded-xl border border-border bg-background p-8 space-y-5">
                                    <div className="w-11 h-11 rounded-lg bg-primary/10 text-primary flex items-center justify-center">
                                        <Gavel className="w-5 h-5" />
                                    </div>
                                    <div className="space-y-2">
                                        <h2 className="font-display text-2xl font-semibold text-foreground">
                                            Saleroom open for new lots
                                        </h2>
                                        <p className="text-sm text-muted-foreground leading-relaxed">
                                            No active auctions are currently open. Create an account to list the first timed lot with custom bid increments, reserve pricing, and anti-sniping protection.
                                        </p>
                                    </div>
                                    <div className="flex flex-wrap gap-2.5">
                                        <Link href="/auctions/create">
                                            <Button size="sm">Create a listing</Button>
                                        </Link>
                                        <Link href="/auctions?status=all">
                                            <Button size="sm" variant="outline">
                                                View archive
                                            </Button>
                                        </Link>
                                    </div>
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            </section>

            {/* Category Quick Bar */}
            {categories.length > 0 && (
                <section aria-label="Browse by category" className="border-b border-border bg-background">
                    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 flex items-center gap-3 overflow-x-auto">
                        <span className="text-xs font-medium text-muted-foreground shrink-0 flex items-center gap-1.5">
                            <Layers className="w-3.5 h-3.5" />
                            Categories
                        </span>
                        <div className="flex items-center gap-2">
                            {categories.map((cat) => (
                                <Link
                                    key={cat._id}
                                    href={`/auctions?category=${cat._id}`}
                                    className="px-3 py-1.5 rounded-full text-xs font-medium border border-border bg-card text-foreground hover:border-primary/50 hover:text-primary transition-colors whitespace-nowrap"
                                >
                                    {cat.name}
                                </Link>
                            ))}
                        </div>
                    </div>
                </section>
            )}

            {/* Live & Recent Catalog Grid */}
            <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-16">
                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
                    <div>
                        <h2 className="font-display text-2xl sm:text-3xl font-semibold text-foreground">
                            {isShowingClosed ? 'Recently closed lots' : 'Current saleroom catalog'}
                        </h2>
                        <p className="text-sm text-muted-foreground mt-1">
                            {isShowingClosed
                                ? 'Live lots appear here as soon as sellers schedule them.'
                                : 'Sorted by closing time so you never miss an ending lot.'}
                        </p>
                    </div>
                    <Link
                        href={isShowingClosed ? '/auctions?status=all' : '/auctions'}
                        className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline underline-offset-4 shrink-0"
                    >
                        View all lots
                        <ChevronRight className="w-4 h-4" />
                    </Link>
                </div>

                <AuctionGrid
                    auctions={showcaseLots}
                    emptyAction={
                        <Link href="/auctions/create">
                            <Button size="sm">List the first lot</Button>
                        </Link>
                    }
                />
            </section>

            {/* Auction Mechanics Specification Grid */}
            <section className="border-t border-border bg-card">
                <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-16">
                    <div className="max-w-2xl mb-10">
                        <h2 className="font-display text-2xl sm:text-3xl font-semibold text-foreground">
                            Built for fair, verifiable bidding
                        </h2>
                        <p className="text-sm sm:text-base text-muted-foreground mt-2 leading-relaxed">
                            Every auction rule is enforced on the server before a bid is accepted or broadcast.
                        </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
                        <div className="rounded-lg border border-border bg-background p-5 space-y-2.5">
                            <ShieldCheck className="w-5 h-5 text-primary" />
                            <h3 className="font-semibold text-sm text-foreground">
                                Atomic bid concurrency
                            </h3>
                            <p className="text-sm text-muted-foreground leading-relaxed">
                                Simultaneous bids compete against a conditional database price lock so two bidders never tie or overwrite a higher bid.
                            </p>
                        </div>

                        <div className="rounded-lg border border-border bg-background p-5 space-y-2.5">
                            <Zap className="w-5 h-5 text-primary" />
                            <h3 className="font-semibold text-sm text-foreground">
                                Private proxy ceilings
                            </h3>
                            <p className="text-sm text-muted-foreground leading-relaxed">
                                Set a maximum bid once. The engine counter-bids in minimum increments while keeping your ceiling private from public history.
                            </p>
                        </div>

                        <div className="rounded-lg border border-border bg-background p-5 space-y-2.5">
                            <Clock className="w-5 h-5 text-primary" />
                            <h3 className="font-semibold text-sm text-foreground">
                                Anti-sniping extensions
                            </h3>
                            <p className="text-sm text-muted-foreground leading-relaxed">
                                Lots with auto-extend add two minutes whenever a bid lands inside the final 120 seconds, giving every participant a fair response window.
                            </p>
                        </div>

                        <div className="rounded-lg border border-border bg-background p-5 space-y-2.5">
                            <CreditCard className="w-5 h-5 text-primary" />
                            <h3 className="font-semibold text-sm text-foreground">
                                Sandbox-safe settlement
                            </h3>
                            <p className="text-sm text-muted-foreground leading-relaxed">
                                Winning bidders settle via Stripe test mode or isolated sandbox verification with duplicate-payment protection and order records.
                            </p>
                        </div>
                    </div>
                </div>
            </section>

            {/* Transparent Evaluation & Getting Started Banner */}
            <section className="border-t border-border bg-background">
                <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
                    <div className="rounded-xl border border-border bg-card p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
                        <div className="space-y-2 max-w-2xl">
                            <div className="flex items-center gap-2">
                                <Badge variant="secondary" className="text-xs font-medium">
                                    Full-stack marketplace
                                </Badge>
                                <span className="text-xs text-muted-foreground">
                                    Next.js · MongoDB · Socket.io · Stripe Test Mode
                                </span>
                            </div>
                            <h2 className="font-display text-2xl font-semibold text-foreground">
                                Ready to place a bid or list an item?
                            </h2>
                            <p className="text-sm text-muted-foreground leading-relaxed">
                                Create a free account to test real-time bidding, proxy ceilings, watchlists, seller listing tools, and sandbox checkout without live charges.
                            </p>
                        </div>
                        <div className="flex flex-wrap gap-3 shrink-0">
                            <Link href="/register">
                                <Button size="lg" className="h-11 px-6">
                                    Create account
                                </Button>
                            </Link>
                            <Link href="/faq">
                                <Button size="lg" variant="outline" className="h-11 px-6">
                                    Read bidding rules
                                </Button>
                            </Link>
                        </div>
                    </div>
                </div>
            </section>
        </div>
    );
}
