import Link from 'next/link';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { formatCurrency, getAuctionTimeState } from '@/lib/utils/formatters';
import ImageCarousel from './ImageCarousel';
import { Clock, Gavel } from 'lucide-react';

export interface AuctionCardItem {
    _id: string;
    title: string;
    images: string[];
    currentPrice: number;
    startingPrice?: number;
    endTime: string;
    startTime?: string;
    totalBids: number;
    status: string;
    condition?: string;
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
    const { isEnded, isScheduled, isEndingSoon, remainingText } = getAuctionTimeState(
        auction.endTime,
        auction.status
    );

    return (
        <Link
            href={`/auctions/${auction._id}`}
            className="block h-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xl"
        >
            <Card
                className={`h-full p-0 gap-0 overflow-hidden cursor-pointer group border-border bg-card hover-lift flex flex-col ${className}`}
            >
                <div className="relative overflow-hidden bg-muted">
                    <ImageCarousel images={auction.images} />

                    <div className="absolute top-3 left-3 z-20 flex items-center gap-1.5">
                        {isScheduled ? (
                            <Badge className="bg-card/95 text-foreground border border-border/80 backdrop-blur-sm text-xs font-medium shadow-xs">
                                Upcoming
                            </Badge>
                        ) : auction.status === 'sold' ? (
                            <Badge className="bg-[var(--success)] text-white border-0 text-xs font-medium shadow-xs">
                                Sold
                            </Badge>
                        ) : isEnded ? (
                            <Badge variant="secondary" className="bg-card/95 text-muted-foreground border border-border/80 text-xs font-medium">
                                Closed
                            </Badge>
                        ) : (
                            <Badge
                                className={`text-xs font-medium border-0 shadow-xs ${
                                    isEndingSoon
                                        ? 'bg-[var(--live)] text-white'
                                        : 'bg-card/95 text-foreground border border-border/80 backdrop-blur-sm'
                                }`}
                            >
                                <span
                                    className={`inline-block w-1.5 h-1.5 rounded-full mr-1.5 ${
                                        isEndingSoon ? 'bg-white animate-pulse-soft' : 'bg-[var(--live)]'
                                    }`}
                                />
                                {isEndingSoon ? 'Ending soon' : 'Live'}
                            </Badge>
                        )}
                    </div>

                    <div className="absolute top-3 right-3 z-20">
                        <Badge
                            variant="secondary"
                            className="text-xs bg-card/95 text-foreground border border-border/80 backdrop-blur-sm font-mono tabular-nums shadow-xs"
                        >
                            <Clock className="w-3 h-3 mr-1 text-muted-foreground" />
                            {remainingText}
                        </Badge>
                    </div>
                </div>

                <CardContent className="p-4 flex flex-col flex-1 justify-between gap-4">
                    <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                            <span className="truncate">
                                {auction.category?.name || 'Marketplace lot'}
                            </span>
                            {auction.condition && (
                                <span className="capitalize shrink-0">
                                    {auction.condition.replace(/-/g, ' ')}
                                </span>
                            )}
                        </div>
                        <h3 className="font-semibold text-[15px] text-foreground line-clamp-2 group-hover:text-primary transition-colors leading-snug">
                            {auction.title}
                        </h3>
                    </div>

                    <div className="pt-3 border-t border-border/70 flex items-end justify-between gap-2">
                        <div>
                            <p className="text-xs text-muted-foreground">
                                {auction.totalBids > 0 ? 'Current bid' : 'Opening bid'}
                            </p>
                            <p className="text-lg font-semibold text-foreground tabular-price leading-tight mt-0.5">
                                {formatCurrency(auction.currentPrice)}
                            </p>
                        </div>

                        <div className="text-right">
                            <p className="text-xs text-muted-foreground flex items-center justify-end gap-1">
                                <Gavel className="w-3 h-3" />
                                {auction.totalBids === 1 ? '1 bid' : `${auction.totalBids} bids`}
                            </p>
                            <p className="text-xs font-medium text-foreground/80 truncate max-w-[110px] mt-0.5">
                                {auction.seller?.username || 'Seller'}
                            </p>
                        </div>
                    </div>
                </CardContent>
            </Card>
        </Link>
    );
}
