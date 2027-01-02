import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Gavel } from 'lucide-react';

export default function NotFound() {
    return (
        <div className="max-w-xl mx-auto px-4 py-20 text-center space-y-5">
            <div className="w-12 h-12 rounded-full bg-muted flex items-center justify-center mx-auto text-muted-foreground">
                <Gavel className="w-5 h-5" />
            </div>
            <div className="space-y-2">
                <h1 className="font-display text-3xl sm:text-4xl font-semibold text-foreground">
                    Page not found
                </h1>
                <p className="text-sm text-muted-foreground">
                    The auction lot or page you requested does not exist or may have been removed.
                </p>
            </div>
            <div className="flex justify-center gap-3">
                <Link href="/">
                    <Button variant="outline">Back to home</Button>
                </Link>
                <Link href="/auctions">
                    <Button>Browse auctions</Button>
                </Link>
            </div>
        </div>
    );
}
