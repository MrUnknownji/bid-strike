import Link from 'next/link';
import { Button } from '@/components/ui/button';
import AuctionGrid from '@/components/auction/AuctionGrid';
import LiveFloorTicker from '@/components/auction/LiveFloorTicker';
import { getHomepageCatalog } from '@/lib/services/publicCatalog';
import {
    formatCurrencyCompact,
    formatLotCode,
    getAuctionTimeState,
} from '@/lib/utils/formatters';
import {
    Gavel,
    ShieldCheck,
    Zap,
    Clock,
    CreditCard,
    ImageOff,
} from 'lucide-react';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
    const catalog = await getHomepageCatalog();
    const { featuredAuction, liveAuctions, recentClosedAuctions, categories, stats } = catalog;

    const activeLots = liveAuctions
        .filter((a) => a.status === 'active')
        .sort((a, b) => new Date(a.endTime).getTime() - new Date(b.endTime).getTime());
    const showcaseLots = liveAuctions.length > 0 ? liveAuctions : recentClosedAuctions;
    const isShowingClosed = liveAuctions.length === 0 && recentClosedAuctions.length > 0;

    // Closing next queue: real active lots sorted soonest-first (fallback to closed archive when none active)
    const queueLots = (activeLots.length > 0 ? activeLots : recentClosedAuctions).slice(0, 4);

    const featured = featuredAuction;
    const featuredTime = featured ? getAuctionTimeState(featured.endTime, featured.status) : null;
    const featuredNextBid = featured
        ? featured.totalBids === 0
            ? featured.startingPrice
            : Number((featured.currentPrice + (featured.bidIncrement || 1)).toFixed(2))
        : 0;

    return (
        <div className="bg-background">
            {/* Live Closing Floor Ticker */}
            <LiveFloorTicker lots={activeLots} />

            {/* Floor Command Stage */}
            <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-5 pb-6">
                <div className="grid grid-cols-1 lg:grid-cols-[1.45fr_1fr] gap-4 items-stretch">
                    {/* Left: Lead Lot Stage Card */}
                    {featured ? (
                        <div className="bg-card border-[1.5px] border-border rounded-[2px] grid grid-cols-1 md:grid-cols-[1.05fr_0.95fr] overflow-hidden">
                            <Link
                                href={`/auctions/${featured._id}`}
                                className="relative bg-[var(--surface-alt)] min-h-[240px] md:min-h-[320px] block group overflow-hidden"
                            >
                                {featured.images[0] ? (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img
                                        src={featured.images[0]}
                                        alt={featured.title}
                                        className="w-full h-full object-cover group-hover:scale-[1.01] transition-transform duration-200"
                                    />
                                ) : (
                                    <div className="w-full h-full flex flex-col items-center justify-center text-muted-foreground gap-2 py-12">
                                        <ImageOff className="w-8 h-8" />
                                        <span className="text-xs">No image provided</span>
                                    </div>
                                )}
                                <div className="absolute bottom-0 inset-x-0 bg-[#11161e]/88 text-slate-50 px-3 py-2 flex items-center justify-between gap-2 text-xs">
                                    <span className="tabular-price truncate">
                                        <strong>LOT {formatLotCode(featured._id)}</strong>
                                        {featured.category?.name ? ` · ${featured.category.name}` : ''}
                                    </span>
                                    <span className="tabular-price shrink-0">
                                        {featured.watchCount} watching
                                    </span>
                                </div>
                            </Link>

                            <div className="p-5 flex flex-col gap-3">
                                <div className="flex flex-wrap items-center gap-1.5">
                                    {featured.hasReserve ? (
                                        <span
                                            className={`px-2 py-0.5 rounded-[2px] text-[11.5px] font-bold ${
                                                featured.reserveMet
                                                    ? 'bg-[var(--success-soft)] text-[var(--success)]'
                                                    : 'bg-[var(--surface-alt)] text-muted-foreground'
                                            }`}
                                        >
                                            {featured.reserveMet ? 'Reserve met' : 'Reserve pending'}
                                        </span>
                                    ) : null}
                                    {featured.autoExtend && (
                                        <span className="px-2 py-0.5 rounded-[2px] text-[11.5px] font-bold bg-[var(--surface-alt)] text-muted-foreground">
                                            Anti-snipe +2m
                                        </span>
                                    )}
                                    {featuredTime?.isEnded && (
                                        <span className="px-2 py-0.5 rounded-[2px] text-[11.5px] font-bold bg-[var(--surface-alt)] text-muted-foreground">
                                            {featured.status === 'sold' ? 'Sold' : 'Ended'}
                                        </span>
                                    )}
                                </div>

                                <h1 className="font-display text-xl sm:text-[22px] font-bold text-foreground leading-tight">
                                    <Link href={`/auctions/${featured._id}`} className="hover:text-primary transition-colors">
                                        {featured.title}
                                    </Link>
                                </h1>

                                <p className="text-[13.5px] text-muted-foreground line-clamp-2 leading-relaxed">
                                    {featured.description}
                                </p>

                                {/* Inverted Regatta Navy Bid Well */}
                                <div className="bg-[var(--navy)] text-[var(--navy-foreground)] px-4 py-3.5 rounded-[2px] flex items-center justify-between gap-3">
                                    <div>
                                        <p className="text-[11px] opacity-75">
                                            {featuredTime?.isEnded
                                                ? 'Final price'
                                                : featured.totalBids > 0
                                                  ? 'Current bid'
                                                  : 'Opening bid'}
                                        </p>
                                        <p className="text-[26px] sm:text-[28px] font-bold tabular-price leading-none mt-1">
                                            {formatCurrencyCompact(featured.currentPrice)}
                                        </p>
                                        <p className="text-[11.5px] opacity-80 mt-1 tabular-price">
                                            {featured.totalBids === 1 ? '1 bid' : `${featured.totalBids} bids`} · Step +
                                            {formatCurrencyCompact(featured.bidIncrement)}
                                        </p>
                                    </div>
                                    <div className="text-right">
                                        <p className="text-[11px] opacity-75">
                                            {featuredTime?.isEnded ? 'Status' : 'Closing in'}
                                        </p>
                                        <p
                                            suppressHydrationWarning
                                            className={`text-lg font-bold tabular-price leading-tight mt-0.5 ${
                                                featuredTime?.isEndingSoon ? 'text-amber-300' : ''
                                            }`}
                                        >
                                            {featuredTime?.isEnded
                                                ? featured.status === 'sold'
                                                    ? 'SOLD'
                                                    : 'CLOSED'
                                                : featuredTime?.clockText}
                                        </p>
                                        {featured.buyNowPrice && !featuredTime?.isEnded ? (
                                            <p className="text-[11.5px] opacity-80 mt-1 tabular-price">
                                                Buy now {formatCurrencyCompact(featured.buyNowPrice)}
                                            </p>
                                        ) : (
                                            <p className="text-[11.5px] opacity-75 mt-1">
                                                by {featured.seller.username}
                                            </p>
                                        )}
                                    </div>
                                </div>

                                <div className="flex gap-2 mt-auto pt-1">
                                    <Link href={`/auctions/${featured._id}`} className="flex-1">
                                        <Button className="w-full h-10 font-bold tabular-price">
                                            {featuredTime?.isEnded
                                                ? 'Inspect result'
                                                : `Bid ${formatCurrencyCompact(featuredNextBid)}`}
                                        </Button>
                                    </Link>
                                    <Link href="/auctions">
                                        <Button variant="outline" className="h-10 px-4">
                                            All lots
                                        </Button>
                                    </Link>
                                </div>
                            </div>
                        </div>
                    ) : (
                        <div className="bg-card border-[1.5px] border-border rounded-[2px] overflow-hidden flex flex-col">
                            <div className="bg-[var(--navy)] text-[var(--navy-foreground)] px-5 py-3 flex items-center justify-between border-b-2 border-primary">
                                <span className="font-display font-bold text-sm">Gavel Floor Standby</span>
                                <span className="tabular-price text-xs opacity-80">0 ACTIVE LOTS</span>
                            </div>
                            <div className="p-6 flex-1 flex flex-col justify-between gap-5">
                                <div className="space-y-2.5">
                                    <h1 className="font-display text-2xl sm:text-3xl font-bold text-foreground">
                                        Real-time timed auctions with server-locked bids.
                                    </h1>
                                    <p className="text-sm text-muted-foreground max-w-xl leading-relaxed">
                                        No active lots are currently open on the floor. List an item with custom increments, reserve pricing, proxy ceilings, and anti-sniping extensions—or inspect closed auction history.
                                    </p>
                                </div>
                                <div className="flex flex-wrap gap-2.5">
                                    <Link href="/auctions/create">
                                        <Button className="h-10 px-5 font-bold gap-2">
                                            <Gavel className="w-4 h-4" />
                                            List the first lot
                                        </Button>
                                    </Link>
                                    <Link href="/auctions?status=all">
                                        <Button variant="outline" className="h-10 px-4">
                                            View auction archive
                                        </Button>
                                    </Link>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* Right Rail: Closing Next Queue */}
                    <aside className="bg-card border-[1.5px] border-border rounded-[2px] flex flex-col">
                        <div className="px-4 py-3 border-b-[1.5px] border-border flex items-center justify-between gap-2">
                            <h2 className="font-display font-bold text-[15px] text-foreground">
                                {activeLots.length > 0 ? 'Closing next' : 'Recent lot results'}
                            </h2>
                            <span className="px-2 py-0.5 rounded-[2px] text-[11px] font-bold tabular-price bg-[var(--primary-soft)] text-primary">
                                {stats.activeLots > 0
                                    ? `${stats.activeLots} ACTIVE`
                                    : `${queueLots.length} CLOSED`}
                            </span>
                        </div>

                        {queueLots.length > 0 ? (
                            <div className="divide-y divide-border flex-1">
                                {queueLots.map((lot) => {
                                    const t = getAuctionTimeState(lot.endTime, lot.status);
                                    return (
                                        <Link
                                            key={lot._id}
                                            href={`/auctions/${lot._id}`}
                                            className="grid grid-cols-[64px_1fr_auto] gap-3 items-center px-3.5 py-2.5 hover:bg-[var(--surface-alt)] transition-colors"
                                        >
                                            <div className="w-16 h-12 bg-[var(--surface-alt)] border border-border overflow-hidden flex items-center justify-center shrink-0">
                                                {lot.images[0] ? (
                                                    // eslint-disable-next-line @next/next/no-img-element
                                                    <img
                                                        src={lot.images[0]}
                                                        alt=""
                                                        className="w-full h-full object-cover"
                                                    />
                                                ) : (
                                                    <ImageOff className="w-4 h-4 text-muted-foreground" />
                                                )}
                                            </div>
                                            <div className="min-w-0">
                                                <p className="font-semibold text-[13.5px] text-foreground truncate leading-snug">
                                                    {lot.title}
                                                </p>
                                                <p className="text-[11.5px] text-muted-foreground mt-0.5 truncate">
                                                    {lot.totalBids === 1 ? '1 bid' : `${lot.totalBids} bids`}
                                                    {lot.hasReserve
                                                        ? lot.reserveMet
                                                            ? ' · Reserve met'
                                                            : ' · Reserve pending'
                                                        : lot.buyNowPrice
                                                          ? ` · Buy now ${formatCurrencyCompact(lot.buyNowPrice)}`
                                                          : ''}
                                                </p>
                                            </div>
                                            <div className="text-right shrink-0">
                                                <p className="tabular-price font-bold text-sm text-foreground">
                                                    {formatCurrencyCompact(lot.currentPrice)}
                                                </p>
                                                <p
                                                    suppressHydrationWarning
                                                    className={`tabular-price text-[11.5px] mt-0.5 ${
                                                        t.isEndingSoon
                                                            ? 'text-destructive font-bold'
                                                            : 'text-muted-foreground'
                                                    }`}
                                                >
                                                    {t.isEnded
                                                        ? lot.status === 'sold'
                                                            ? 'Sold'
                                                            : 'Ended'
                                                        : t.remainingText}
                                                </p>
                                            </div>
                                        </Link>
                                    );
                                })}
                            </div>
                        ) : (
                            <div className="p-6 flex-1 flex flex-col items-center justify-center text-center gap-2 text-muted-foreground">
                                <Clock className="w-5 h-5" />
                                <p className="text-sm font-medium text-foreground">No queued lots yet</p>
                                <p className="text-xs max-w-[240px]">
                                    Active and scheduled auctions appear here ordered by closing time.
                                </p>
                            </div>
                        )}
                    </aside>
                </div>
            </section>

            {/* Filter Strip + Urgency-Coded Marketplace Grid */}
            <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-12">
                <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                    <div className="flex flex-wrap items-center gap-1.5">
                        <Link
                            href="/auctions?status=active"
                            className="px-3 py-1.5 rounded-[2px] text-xs font-semibold bg-[var(--navy)] text-[var(--navy-foreground)] border-[1.5px] border-[var(--navy)]"
                        >
                            {isShowingClosed ? `Recent closed (${showcaseLots.length})` : `Live lots (${stats.activeLots})`}
                        </Link>
                        {stats.upcomingLots > 0 && (
                            <Link
                                href="/auctions?status=scheduled"
                                className="px-3 py-1.5 rounded-[2px] text-xs font-semibold bg-card text-muted-foreground border-[1.5px] border-border hover:border-[var(--border-strong)] hover:text-foreground transition-colors"
                            >
                                Upcoming ({stats.upcomingLots})
                            </Link>
                        )}
                        {categories.slice(0, 5).map((cat) => (
                            <Link
                                key={cat._id}
                                href={`/auctions?category=${cat._id}`}
                                className="px-3 py-1.5 rounded-[2px] text-xs font-semibold bg-card text-muted-foreground border-[1.5px] border-border hover:border-[var(--border-strong)] hover:text-foreground transition-colors"
                            >
                                {cat.name}
                            </Link>
                        ))}
                    </div>

                    <Link href={isShowingClosed ? '/auctions?status=all' : '/auctions'}>
                        <Button variant="outline" size="sm" className="h-8 text-xs font-semibold">
                            Open full marketplace
                        </Button>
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

            {/* Compact Auction Mechanics Strip */}
            <section className="border-t-[1.5px] border-border bg-card">
                <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                        <div className="rounded-[2px] border-[1.5px] border-border bg-background p-4 space-y-1.5">
                            <div className="flex items-center gap-2 text-foreground font-display font-bold text-sm">
                                <ShieldCheck className="w-4 h-4 text-primary shrink-0" />
                                Atomic bid lock
                            </div>
                            <p className="text-xs text-muted-foreground leading-relaxed">
                                Simultaneous bids compete against a conditional database price guard so ties never corrupt lot prices.
                            </p>
                        </div>

                        <div className="rounded-[2px] border-[1.5px] border-border bg-background p-4 space-y-1.5">
                            <div className="flex items-center gap-2 text-foreground font-display font-bold text-sm">
                                <Zap className="w-4 h-4 text-primary shrink-0" />
                                Private proxy ceilings
                            </div>
                            <p className="text-xs text-muted-foreground leading-relaxed">
                                Auto-bids in minimum increments up to your maximum while stripping ceiling amounts from public history.
                            </p>
                        </div>

                        <div className="rounded-[2px] border-[1.5px] border-border bg-background p-4 space-y-1.5">
                            <div className="flex items-center gap-2 text-foreground font-display font-bold text-sm">
                                <Clock className="w-4 h-4 text-primary shrink-0" />
                                Anti-sniping (+2m)
                            </div>
                            <p className="text-xs text-muted-foreground leading-relaxed">
                                Final-2-minute bids on auto-extend lots add two minutes to the closing clock for fair response time.
                            </p>
                        </div>

                        <div className="rounded-[2px] border-[1.5px] border-border bg-background p-4 space-y-1.5">
                            <div className="flex items-center gap-2 text-foreground font-display font-bold text-sm">
                                <CreditCard className="w-4 h-4 text-primary shrink-0" />
                                Sandbox-safe checkout
                            </div>
                            <p className="text-xs text-muted-foreground leading-relaxed">
                                Winner-only order settlement with duplicate-payment protection in Stripe test or isolated sandbox mode.
                            </p>
                        </div>
                    </div>
                </div>
            </section>
        </div>
    );
}
