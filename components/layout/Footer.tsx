import Link from 'next/link';
import { Separator } from '@/components/ui/separator';

export default function Footer() {
    const currentYear = new Date().getFullYear();

    return (
        <footer className="bg-card border-t-[1.5px] border-border mt-auto">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-8">
                    <div className="sm:col-span-2 md:col-span-1">
                        <Link href="/" className="inline-flex items-center gap-2.5 mb-3">
                            <span
                                aria-hidden="true"
                                className="w-6 h-6 bg-[var(--navy)] text-[var(--navy-foreground)] border-b-[3px] border-primary flex items-center justify-center font-display text-xs font-bold"
                            >
                                B
                            </span>
                            <span className="font-display text-lg font-bold text-foreground tracking-tight">
                                BidStrike
                            </span>
                        </Link>
                        <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed max-w-xs">
                            Live timed auction floor with server-authoritative bid locking, private proxy ceilings, and transparent lot histories.
                        </p>
                    </div>

                    <div>
                        <h3 className="font-display text-foreground text-sm font-bold mb-3.5">Auction Floor</h3>
                        <ul className="space-y-2">
                            <li>
                                <Link href="/auctions" className="text-sm text-muted-foreground hover:text-foreground transition-colors">
                                    All active lots
                                </Link>
                            </li>
                            <li>
                                <Link href="/auctions?status=scheduled" className="text-sm text-muted-foreground hover:text-foreground transition-colors">
                                    Upcoming lots
                                </Link>
                            </li>
                            <li>
                                <Link href="/auctions/create" className="text-sm text-muted-foreground hover:text-foreground transition-colors">
                                    Sell an item
                                </Link>
                            </li>
                            <li>
                                <Link href="/dashboard" className="text-sm text-muted-foreground hover:text-foreground transition-colors">
                                    Bidder dashboard
                                </Link>
                            </li>
                        </ul>
                    </div>

                    <div>
                        <h3 className="font-display text-foreground text-sm font-bold mb-3.5">Guidance</h3>
                        <ul className="space-y-2">
                            <li>
                                <Link href="/faq" className="text-sm text-muted-foreground hover:text-foreground transition-colors">
                                    How bidding works
                                </Link>
                            </li>
                            <li>
                                <Link href="/contact" className="text-sm text-muted-foreground hover:text-foreground transition-colors">
                                    Contact support
                                </Link>
                            </li>
                        </ul>
                    </div>

                    <div>
                        <h3 className="font-display text-foreground text-sm font-bold mb-3.5">Policies</h3>
                        <ul className="space-y-2">
                            <li>
                                <Link href="/terms" className="text-sm text-muted-foreground hover:text-foreground transition-colors">
                                    Terms of service
                                </Link>
                            </li>
                            <li>
                                <Link href="/privacy" className="text-sm text-muted-foreground hover:text-foreground transition-colors">
                                    Privacy policy
                                </Link>
                            </li>
                        </ul>
                    </div>
                </div>

                <Separator className="my-7 bg-border" />

                <div className="flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-muted-foreground">
                    <p>© {currentYear} BidStrike. All rights reserved.</p>
                    <p>Payments run in Stripe test or sandbox mode unless explicitly enabled for production.</p>
                </div>
            </div>
        </footer>
    );
}
