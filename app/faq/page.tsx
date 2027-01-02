import type { Metadata } from 'next';
import Link from 'next/link';
import {
    Accordion,
    AccordionContent,
    AccordionItem,
    AccordionTrigger,
} from '@/components/ui/accordion';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';

export const metadata: Metadata = {
    title: 'Frequently Asked Questions & Bidding Rules',
    description:
        'Learn how server-authoritative bidding, private proxy ceilings, anti-sniping extensions, reserve pricing, and test checkout work on BidStrike.',
    alternates: { canonical: '/faq' },
};

const FAQ_ITEMS = [
    {
        q: 'How does server-authoritative bidding work?',
        a: 'Every bid is validated against MongoDB using an atomic conditional price lock. If two bidders submit at the exact same millisecond, only the strictly higher valid bid wins the lock while the competing request receives a fresh price update.',
    },
    {
        q: 'How does proxy auto-bidding protect my maximum bid?',
        a: 'When you enable Proxy Auto-Bid and enter a ceiling, BidStrike stores your maximum privately on the server and automatically defends your lead in minimum increments. Your maximum amount is never returned in public bid history.',
    },
    {
        q: 'What is anti-sniping auto-extension?',
        a: 'When a seller enables anti-sniping on a lot, any bid placed within the final 2 minutes automatically extends the closing clock by 2 minutes so other bidders have a fair opportunity to respond.',
    },
    {
        q: 'What happens if an auction has a reserve price?',
        a: 'A reserve price is the minimum amount a seller will accept. BidStrike shows whether the reserve has been met without revealing the exact dollar threshold. If bidding closes below reserve, the lot closes as unsold.',
    },
    {
        q: 'How are payments handled right now?',
        a: 'BidStrike operates in Stripe test mode or sandbox settlement mode by default so evaluators and testers can verify the complete checkout flow without charging live cards. Live payment keys are blocked unless explicitly enabled by the platform owner.',
    },
    {
        q: 'Can I edit or cancel an auction after listing it?',
        a: 'Scheduled auctions can be edited up to 30 minutes before their start time. Live auctions with active bids and completed sales cannot be altered or deleted to preserve bid integrity.',
    },
];

export default function FAQPage() {
    const faqJsonLd = {
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        mainEntity: FAQ_ITEMS.map((item) => ({
            '@type': 'Question',
            name: item.q,
            acceptedAnswer: {
                '@type': 'Answer',
                text: item.a,
            },
        })),
    };

    return (
        <div className="max-w-3xl mx-auto px-4 py-12">
            <script
                type="application/ld+json"
                dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd) }}
            />
            <div className="mb-10">
                <h1 className="font-display text-3xl sm:text-4xl font-semibold mb-2">
                    Frequently asked questions
                </h1>
                <p className="text-muted-foreground text-sm sm:text-base">
                    Rules and mechanics for buying, selling, and testing on BidStrike.
                </p>
            </div>

            <Card className="border-border">
                <CardHeader>
                    <CardTitle className="text-lg">Bidding &amp; platform mechanics</CardTitle>
                    <CardDescription>How BidStrike enforces fair timed auctions</CardDescription>
                </CardHeader>
                <CardContent>
                    <Accordion type="single" collapsible className="w-full">
                        {FAQ_ITEMS.map((item, idx) => (
                            <AccordionItem key={item.q} value={`item-${idx}`}>
                                <AccordionTrigger className="text-left font-medium">
                                    {item.q}
                                </AccordionTrigger>
                                <AccordionContent className="text-muted-foreground leading-relaxed">
                                    {item.a}
                                </AccordionContent>
                            </AccordionItem>
                        ))}
                    </Accordion>
                </CardContent>
            </Card>

            <div className="mt-8 text-center text-sm text-muted-foreground">
                Have another question?{' '}
                <Link href="/contact" className="text-primary font-medium hover:underline">
                    Contact support
                </Link>
            </div>
        </div>
    );
}
