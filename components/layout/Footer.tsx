import Link from 'next/link';
import Image from 'next/image';
import { Separator } from '@/components/ui/separator';

export default function Footer() {
    const currentYear = new Date().getFullYear();

    return (
        <footer className="bg-card border-t border-border mt-auto">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14">
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-10">
                    <div className="sm:col-span-2 md:col-span-1">
                        <Link href="/" className="inline-flex items-center gap-2.5 mb-3">
                            <Image src="/icon.svg" alt="" width={26} height={26} className="rounded-md" />
                            <span className="font-display text-lg font-semibold text-foreground tracking-tight">
                                BidStrike
                            </span>
                        </Link>
                        <p className="text-sm text-muted-foreground leading-relaxed max-w-xs">
                            Timed online auctions built on server-authoritative bidding, private proxy ceilings, and transparent lot histories.
                        </p>
                    </div>

                    <div>
                        <h3 className="text-foreground text-sm font-semibold mb-4">Marketplace</h3>
                        <ul className="space-y-2.5">
                            <li>
                                <Link href="/auctions" className="text-sm text-muted-foreground hover:text-foreground transition-colors">
                                    Browse auctions
                                </Link>
                            </li>
                            <li>
                                <Link href="/auctions?status=scheduled" className="text-sm text-muted-foreground hover:text-foreground transition-colors">
                                    Upcoming lots
                                </Link>
                            </li>
                            <li>
                                <Link href="/auctions/create" className="text-sm text-muted-foreground hover:text-foreground transition-colors">
                                    List an item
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
                        <h3 className="text-foreground text-sm font-semibold mb-4">Guidance</h3>
                        <ul className="space-y-2.5">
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
                        <h3 className="text-foreground text-sm font-semibold mb-4">Policies</h3>
                        <ul className="space-y-2.5">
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

                <Separator className="my-8 bg-border" />

                <div className="flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-muted-foreground">
                    <p>© {currentYear} BidStrike. All rights reserved.</p>
                    <p>Payments run in Stripe test or sandbox mode unless explicitly enabled for production.</p>
                </div>
            </div>
        </footer>
    );
}
