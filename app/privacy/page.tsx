import type { Metadata } from 'next';
import { Card, CardContent } from '@/components/ui/card';
import Link from 'next/link';

export const metadata: Metadata = {
    title: 'Privacy Policy',
    description: 'How BidStrike handles account data, private proxy ceilings, authentication cookies, and telemetry.',
    alternates: { canonical: '/privacy' },
};

export default function PrivacyPage() {
    return (
        <div className="max-w-3xl mx-auto px-4 py-12">
            <h1 className="font-display text-3xl sm:text-4xl font-semibold mb-2">Privacy Policy</h1>
            <p className="text-muted-foreground text-sm mb-8">Last updated: January 2027</p>

            <Card className="border-none shadow-none bg-transparent">
                <CardContent className="p-0 space-y-8">
                    <section>
                        <h2 className="text-xl font-semibold mb-3">1. Information We Collect</h2>
                        <p className="text-muted-foreground leading-relaxed text-sm sm:text-base">
                            We store account details you provide during registration and profile updates (username, email, optional name, phone, and shipping address) along with auction listings, bid records, and order settlement status.
                        </p>
                    </section>

                    <section>
                        <h2 className="text-xl font-semibold mb-3">2. Bid Privacy &amp; Proxy Ceilings</h2>
                        <p className="text-muted-foreground leading-relaxed text-sm sm:text-base">
                            Public bid histories display only usernames, timestamps, and visible bid amounts. Private proxy auto-bid ceilings and request IP metadata are never exposed in public auction API responses.
                        </p>
                    </section>

                    <section>
                        <h2 className="text-xl font-semibold mb-3">3. Authentication &amp; Cookies</h2>
                        <p className="text-muted-foreground leading-relaxed text-sm sm:text-base">
                            BidStrike uses HttpOnly SameSite=Lax authentication cookies and short-lived access tokens to keep signed-in sessions secure. Passwords are hashed using bcrypt before storage.
                        </p>
                    </section>

                    <section>
                        <h2 className="text-xl font-semibold mb-3">4. Third-Party Services</h2>
                        <p className="text-muted-foreground leading-relaxed text-sm sm:text-base">
                            When enabled by the administrator, image uploads use Cloudinary, test payments use Stripe Checkout, and transactional emails use Resend. We do not sell personal data.
                        </p>
                    </section>
                </CardContent>
            </Card>

            <div className="mt-12 pt-8 border-t border-border">
                <p className="text-center text-muted-foreground text-sm">
                    Privacy questions?{' '}
                    <Link href="/contact" className="text-primary font-medium hover:underline">
                        Contact support
                    </Link>
                </p>
            </div>
        </div>
    );
}
