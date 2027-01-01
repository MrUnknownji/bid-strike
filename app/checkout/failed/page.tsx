import Link from 'next/link';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { XCircle, RefreshCw, ArrowLeft } from 'lucide-react';

export default function CheckoutFailedPage() {
    return (
        <div className="max-w-lg mx-auto px-4 py-16">
            <Card className="border-border text-center">
                <CardContent className="py-12 space-y-5">
                    <div className="mx-auto w-14 h-14 rounded-full bg-destructive/10 flex items-center justify-center">
                        <XCircle className="h-7 w-7 text-destructive" />
                    </div>
                    <div className="space-y-1.5">
                        <h1 className="font-display text-2xl font-semibold">Checkout cancelled</h1>
                        <p className="text-sm text-muted-foreground">
                            Your settlement was not completed. No charges were made and you can retry from your dashboard at any time.
                        </p>
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2.5 justify-center pt-2">
                        <Link href="/dashboard">
                            <Button variant="outline" className="w-full sm:w-auto gap-1.5">
                                <ArrowLeft className="h-4 w-4" />
                                Back to dashboard
                            </Button>
                        </Link>
                        <Link href="/auctions">
                            <Button className="w-full sm:w-auto gap-1.5">
                                <RefreshCw className="h-4 w-4" />
                                Browse auctions
                            </Button>
                        </Link>
                    </div>
                </CardContent>
            </Card>
        </div>
    );
}
