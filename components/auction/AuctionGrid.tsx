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
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                {Array.from({ length: 8 }).map((_, i) => (
                    <div key={i} className="rounded-[2px] border-[1.5px] border-border bg-card overflow-hidden">
                        <Skeleton className="h-7 w-full rounded-none" />
                        <Skeleton className="aspect-[4/3] w-full rounded-none" />
                        <div className="p-3.5 space-y-2.5">
                            <Skeleton className="h-3.5 w-24 rounded-[2px]" />
                            <Skeleton className="h-5 w-4/5 rounded-[2px]" />
                            <div className="pt-2.5 border-t border-border flex justify-between">
                                <Skeleton className="h-6 w-20 rounded-[2px]" />
                                <Skeleton className="h-7 w-20 rounded-[2px]" />
                            </div>
                        </div>
                    </div>
                ))}
            </div>
        );
    }

    if (auctions.length === 0 && !isLoading) {
        return (
            <div className="rounded-[2px] border-[1.5px] border-dashed border-border bg-card text-center py-14 px-6">
                <div className="w-10 h-10 rounded-[2px] bg-[var(--surface-alt)] border border-border flex items-center justify-center mx-auto mb-3.5 text-muted-foreground">
                    <Gavel className="w-5 h-5" />
                </div>
                <p className="font-display text-foreground font-bold text-base">No auctions found</p>
                <p className="text-muted-foreground text-sm mt-1 max-w-md mx-auto">
                    Try adjusting your filters or switch status tabs to view upcoming and recently closed lots.
                </p>
                {emptyAction && <div className="mt-5">{emptyAction}</div>}
            </div>
        );
    }

    return (
        <div
            className={cn(
                'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 transition-opacity duration-150',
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
