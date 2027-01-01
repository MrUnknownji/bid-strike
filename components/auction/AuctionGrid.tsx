import AuctionCard, { AuctionCardItem } from './AuctionCard';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { Gavel } from 'lucide-react';

interface AuctionGridProps {
    auctions: AuctionCardItem[];
    isLoading?: boolean;
    emptyAction?: React.ReactNode;
}

export default function AuctionGrid({ auctions, isLoading, emptyAction }: AuctionGridProps) {
    if (isLoading && auctions.length === 0) {
        return (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
                {Array.from({ length: 8 }).map((_, i) => (
                    <div key={i} className="rounded-xl border border-border bg-card overflow-hidden">
                        <Skeleton className="aspect-video w-full rounded-none" />
                        <div className="p-4 space-y-3">
                            <Skeleton className="h-3 w-24" />
                            <Skeleton className="h-5 w-4/5" />
                            <div className="pt-3 border-t border-border/70 flex justify-between">
                                <Skeleton className="h-6 w-24" />
                                <Skeleton className="h-6 w-16" />
                            </div>
                        </div>
                    </div>
                ))}
            </div>
        );
    }

    if (auctions.length === 0 && !isLoading) {
        return (
            <div className="rounded-xl border border-dashed border-border bg-card/50 text-center py-16 px-6">
                <div className="w-11 h-11 rounded-full bg-muted flex items-center justify-center mx-auto mb-4 text-muted-foreground">
                    <Gavel className="w-5 h-5" />
                </div>
                <p className="text-foreground font-semibold text-base">No auctions found</p>
                <p className="text-muted-foreground text-sm mt-1.5 max-w-md mx-auto">
                    Try adjusting your filters or switch status to view upcoming and recently closed lots.
                </p>
                {emptyAction && <div className="mt-5">{emptyAction}</div>}
            </div>
        );
    }

    return (
        <div
            className={cn(
                'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5 transition-opacity duration-200',
                isLoading ? 'opacity-40 pointer-events-none' : 'opacity-100'
            )}
        >
            {auctions.map((auction) => (
                <div key={auction._id} className="h-full">
                    <AuctionCard auction={auction} />
                </div>
            ))}
        </div>
    );
}
