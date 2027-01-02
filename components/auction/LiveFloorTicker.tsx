import Link from 'next/link';
import type { PublicAuctionSummary } from '@/lib/services/publicCatalog';
import {
    formatCurrencyCompact,
    formatLotCode,
    getAuctionTimeState,
} from '@/lib/utils/formatters';

interface LiveFloorTickerProps {
    lots: PublicAuctionSummary[];
}

export default function LiveFloorTicker({ lots }: LiveFloorTickerProps) {
    const activeLots = lots.filter((lot) => lot.status === 'active').slice(0, 6);

    return (
        <div className="bg-[var(--navy)] text-[var(--navy-foreground)] border-b-2 border-primary">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-2 flex items-center gap-4 overflow-x-auto whitespace-nowrap text-xs">
                <span className="inline-flex items-center gap-1.5 bg-primary text-primary-foreground font-bold px-2 py-0.5 rounded-[2px] text-[11px] tracking-wide shrink-0">
                    LIVE FLOOR
                </span>

                {activeLots.length > 0 ? (
                    activeLots.map((lot) => {
                        const { isEndingSoon, remainingText } = getAuctionTimeState(lot.endTime, lot.status);
                        return (
                            <Link
                                key={lot._id}
                                href={`/auctions/${lot._id}`}
                                className="inline-flex items-center gap-2 pr-4 border-r border-white/15 last:border-r-0 opacity-90 hover:opacity-100 hover:underline shrink-0"
                            >
                                <span className="tabular-price opacity-75">{formatLotCode(lot._id)}</span>
                                <span className="max-w-[190px] truncate font-medium">{lot.title}</span>
                                <span
                                    className={`tabular-price ${
                                        isEndingSoon ? 'text-amber-300 font-semibold' : 'opacity-80'
                                    }`}
                                >
                                    {remainingText}
                                </span>
                                <strong className="tabular-price font-bold">
                                    {formatCurrencyCompact(lot.currentPrice)}
                                </strong>
                            </Link>
                        );
                    })
                ) : (
                    <div className="flex items-center gap-3 text-xs opacity-90">
                        <span>No active lots open right now</span>
                        <span className="opacity-40">·</span>
                        <Link href="/auctions?status=all" className="underline hover:opacity-100">
                            Browse archive
                        </Link>
                        <span className="opacity-40">·</span>
                        <Link href="/auctions/create" className="text-amber-300 font-semibold hover:underline">
                            List an item
                        </Link>
                    </div>
                )}
            </div>
        </div>
    );
}
