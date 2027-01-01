import type { Metadata } from 'next';
import { Card, CardContent } from '@/components/ui/card';
import Link from 'next/link';

export const metadata: Metadata = {
    title: 'Terms of Service',
    description: 'Terms governing user accounts, bidding, listings, and sandbox settlements on BidStrike.',
    alternates: { canonical: '/terms' },
};

export default function TermsPage() {
    return (
        <div className="max-w-3xl mx-auto px-4 py-12">
            <h1 className="font-display text-3xl sm:text-4xl font-semibold mb-2">Terms of Service</h1>
            <p className="text-muted-foreground text-sm mb-8">Last updated: January 2027</p>

            <Card className="border-none shadow-none bg-transparent">
                <CardContent className="p-0 space-y-8">
                    <section>
                        <h2 className="text-xl font-semibold mb-3">1. Acceptance of Terms</h2>
                        <p className="text-muted-foreground leading-relaxed text-sm sm:text-base">
                            By accessing or using BidStrike, you agree to be bound by these Terms of Service.
                            If you do not agree to these terms, please do not access or use our services.
                        </p>
                    </section>

                    <section>
                        <h2 className="text-xl font-semibold mb-3">2. User Accounts</h2>
                        <ul className="list-disc pl-5 space-y-2 text-muted-foreground text-sm sm:text-base">
                            <li>You must be at least 18 years old to create an account and bid.</li>
                            <li>You are responsible for maintaining the confidentiality of your credentials.</li>
                            <li>Accounts found engaging in shill bidding, fraud, or abuse may be suspended.</li>
                        </ul>
                    </section>

                    <section>
                        <h2 className="text-xl font-semibold mb-3">3. Bidding &amp; Settlements</h2>
                        <p className="text-muted-foreground leading-relaxed text-sm sm:text-base">
                            Bids accepted by the BidStrike server are recorded in timestamped order under atomic price locking.
                            Unless explicitly configured for production by the deployment owner, BidStrike checkout runs in Stripe test mode or sandbox mode without live charges.
                        </p>
                    </section>

                    <section>
                        <h2 className="text-xl font-semibold mb-3">4. Seller Responsibilities</h2>
                        <p className="text-muted-foreground leading-relaxed text-sm sm:text-base">
                            Sellers must provide accurate item descriptions, condition grades, and lawful items. BidStrike administrators may cancel or remove listings that violate marketplace rules.
                        </p>
                    </section>
                </CardContent>
            </Card>

            <div className="mt-12 pt-8 border-t border-border">
                <p className="text-center text-muted-foreground text-sm">
                    Questions about these terms?{' '}
                    <Link href="/contact" className="text-primary font-medium hover:underline">
                        Contact support
                    </Link>
                </p>
            </div>
        </div>
    );
}
