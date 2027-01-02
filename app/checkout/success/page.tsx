'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { CheckCircle2, Package, ArrowRight, AlertCircle, Loader2 } from 'lucide-react';
import { formatCurrency } from '@/lib/utils/formatters';

interface VerifiedTransaction {
    _id: string;
    amount: number;
    paymentStatus: string;
    paymentMethod?: string;
    auction?: { title: string };
}

function CheckoutSuccessContent() {
    const searchParams = useSearchParams();
    const sessionId = searchParams.get('session_id');
    const auctionId = searchParams.get('auction_id');
    const [status, setStatus] = useState<'loading' | 'verified' | 'error'>(
        !sessionId || !auctionId ? 'error' : 'loading'
    );
    const [mode, setMode] = useState<string>('sandbox_test');
    const [tx, setTx] = useState<VerifiedTransaction | null>(null);

    useEffect(() => {
        if (!sessionId || !auctionId) {
            return;
        }

        const verify = async () => {
            try {
                const token = localStorage.getItem('accessToken');
                const res = await fetch(
                    `/api/payments/verify?session_id=${encodeURIComponent(sessionId)}&auction_id=${encodeURIComponent(auctionId)}`,
                    {
                        headers: token ? { Authorization: `Bearer ${token}` } : {},
                        credentials: 'same-origin',
                    }
                );
                if (!res.ok) {
                    setStatus('error');
                    return;
                }
                const data = await res.json();
                setTx(data.transaction || null);
                setMode(data.mode || 'sandbox_test');
                setStatus(data.verified ? 'verified' : 'error');
            } catch {
                setStatus('error');
            }
        };

        verify();
    }, [sessionId, auctionId]);

    return (
        <div className="max-w-lg mx-auto px-4 py-16">
            <Card className="border-border text-center">
                <CardContent className="py-10 px-6 space-y-5">
                    {status === 'loading' ? (
                        <div className="py-8 flex flex-col items-center gap-3">
                            <Loader2 className="h-8 w-8 animate-spin text-primary" />
                            <p className="text-sm text-muted-foreground">Verifying settlement record...</p>
                        </div>
                    ) : status === 'verified' ? (
                        <>
                            <div className="mx-auto w-14 h-14 rounded-full bg-[var(--success)]/15 flex items-center justify-center">
                                <CheckCircle2 className="h-7 w-7 text-[var(--success)]" />
                            </div>
                            <div className="space-y-1.5">
                                <Badge variant="secondary" className="text-xs">
                                    {mode === 'stripe_test' ? 'Stripe Test Mode' : 'Sandbox Test Settlement'}
                                </Badge>
                                <h1 className="font-display text-2xl font-semibold">Order confirmed</h1>
                                <p className="text-sm text-muted-foreground">
                                    {tx?.auction?.title
                                        ? `Settlement recorded for "${tx.auction.title}" (${formatCurrency(tx.amount)}).`
                                        : 'Your test settlement has been verified and recorded.'}
                                </p>
                            </div>
                            <div className="bg-muted/60 rounded-lg p-4 text-xs text-muted-foreground flex items-center justify-center gap-2">
                                <Package className="h-4 w-4 shrink-0" />
                                <span>No live funds were charged. Seller dispatch is simulated in sandbox mode.</span>
                            </div>
                        </>
                    ) : (
                        <>
                            <div className="mx-auto w-14 h-14 rounded-full bg-destructive/10 flex items-center justify-center">
                                <AlertCircle className="h-7 w-7 text-destructive" />
                            </div>
                            <div className="space-y-1.5">
                                <h1 className="font-display text-2xl font-semibold">Verification incomplete</h1>
                                <p className="text-sm text-muted-foreground">
                                    We could not verify this checkout session. Check your dashboard to view current settlement status.
                                </p>
                            </div>
                        </>
                    )}

                    <div className="flex flex-col sm:flex-row gap-2.5 justify-center pt-2">
                        <Link href="/dashboard">
                            <Button variant="outline" className="w-full sm:w-auto">
                                Return to dashboard
                            </Button>
                        </Link>
                        <Link href="/auctions">
                            <Button className="w-full sm:w-auto gap-1.5">
                                Browse auctions
                                <ArrowRight className="h-4 w-4" />
                            </Button>
                        </Link>
                    </div>
                </CardContent>
            </Card>
        </div>
    );
}

export default function CheckoutSuccessPage() {
    return (
        <Suspense
            fallback={
                <div className="max-w-lg mx-auto px-4 py-16 text-center text-sm text-muted-foreground">
                    Loading settlement details...
                </div>
            }
        >
            <CheckoutSuccessContent />
        </Suspense>
    );
}
