import Link from 'next/link';
import {
    formatCurrencyCompact,
    formatLotCode,
    getAuctionTimeState,
} from '@/lib/utils/formatters';
import ImageCarousel from './ImageCarousel';

export interface AuctionCardItem {
    _id: string;
    title: string;
    images: string[];
    currentPrice: number;
    startingPrice?: number;
    bidIncrement?: number;
    endTime: string;
    startTime?: string;
    totalBids: number;
    status: string;
    condition?: string;
    hasReserve?: boolean;
    reserveMet?: boolean;
    category?: { name: string };
    seller: {
        username: string;
    };
}

interface AuctionCardProps {
    auction: AuctionCardItem;
    className?: string;
}

export default function AuctionCard({ auction, className = '' }: AuctionCardProps) {
    const { isEnded, isScheduled, isEndingSoon, remainingText, clockText } = getAuctionTimeState(
        auction.endTime,
        auction.status
    );

    const increment = auction.bidIncrement && auction.bidIncrement > 0 ? auction.bidIncrement : 1;
    const nextBid =
        auction.totalBids === 0
            ? auction.startingPrice ?? auction.currentPrice
            : Number((auction.currentPrice + increment).toFixed(2));

    const lotCode = formatLotCode(auction._id);

    const topRightLabel = isScheduled
        ? 'UPCOMING'
        : auction.status === 'sold'
          ? 'SOLD'
          : isEnded
            ? 'ENDED'
            : isEndingSoon
              ? `CLOSING ${clockText}`
              : remainingText;

    return (
        <Link
            href={`/auctions/${auction._id}`}
            className="block h-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-[2px] group"
        >
            <article
                className={`h-full bg-card text-card-foreground border-[1.5px] border-border rounded-[2px] overflow-hidden flex flex-col transition-colors duration-150 hover:border-[var(--border-strong)] ${className}`}
            >
                {/* Top Urgency / Lot Code Bar */}
                <div
                    className={`px-3 py-1.5 border-b border-border flex items-center justify-between gap-2 text-[11.5px] font-semibold ${
                        isEndingSoon
                            ? 'bg-[var(--danger-soft)] text-destructive'
                            : auction.status === 'sold'
                              ? 'bg-[var(--success-soft)] text-[var(--success)]'
                              : 'bg-[var(--surface-alt)] text-muted-foreground'
                    }`}
                >
                    <span className="tabular-price text-foreground/90">LOT {lotCode}</span>
                    <span className="tabular-price" suppressHydrationWarning>
                        {topRightLabel}
                    </span>
                </div>

                {/* 4:3 Photography Frame */}
                <div className="relative overflow-hidden bg-[var(--surface-alt)]">
                    <ImageCarousel images={auction.images} />
                </div>

                {/* Body */}
                <div className="p-3.5 flex flex-col flex-1 justify-between gap-3">
                    <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                            <div className="flex items-center gap-1.5 flex-wrap">
                                {auction.hasReserve ? (
                                    <span
                                        className={`px-1.5 py-0.5 rounded-[2px] text-[11px] font-bold ${
                                            auction.reserveMet
                                                ? 'bg-[var(--success-soft)] text-[var(--success)]'
                                                : 'bg-[var(--surface-alt)] text-muted-foreground'
                                        }`}
                                    >
                                        {auction.reserveMet ? 'Reserve met' : 'Reserve pending'}
                                    </span>
                                ) : (
                                    <span className="px-1.5 py-0.5 rounded-[2px] text-[11px] font-bold bg-[var(--surface-alt)] text-muted-foreground truncate max-w-[130px]">
                                        {auction.category?.name || 'Timed lot'}
                                    </span>
                                )}
                                <span className="text-[11.5px] text-muted-foreground">
                                    {auction.totalBids === 1 ? '1 bid' : `${auction.totalBids} bids`}
                                </span>
                            </div>
                            <span className="text-[11px] text-muted-foreground truncate max-w-[96px]">
                                {auction.seller?.username || 'Seller'}
                            </span>
                        </div>

                        <h3 className="font-display font-bold text-[15px] text-foreground line-clamp-2 group-hover:text-primary transition-colors leading-snug">
                            {auction.title}
                        </h3>
                    </div>

                    <div className="pt-2.5 border-t border-border flex items-end justify-between gap-2">
                        <div>
                            <p className="text-[11px] text-muted-foreground">
                                {isEnded
                                    ? 'Final price'
                                    : auction.totalBids > 0
                                      ? 'Current bid'
                                      : 'Opening bid'}
                            </p>
                            <p className="text-xl font-bold text-foreground tabular-price leading-none mt-1">
                                {formatCurrencyCompact(auction.currentPrice)}
                            </p>
                        </div>

                        {!isEnded && !isScheduled ? (
                            <span className="px-2.5 py-1.5 rounded-[2px] text-xs font-bold tabular-price bg-[var(--primary-soft)] text-primary border border-primary/35 group-hover:bg-primary group-hover:text-primary-foreground transition-colors shrink-0">
                                Bid {formatCurrencyCompact(nextBid)}
                            </span>
                        ) : (
                            <span className="px-2.5 py-1.5 rounded-[2px] text-xs font-semibold bg-[var(--surface-alt)] text-muted-foreground border border-border shrink-0">
                                {isScheduled ? 'Preview' : 'Result'}
                            </span>
                        )}
                    </div>
                </div>
            </article>
        </Link>
    );
}
