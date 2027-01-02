'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Separator } from '@/components/ui/separator';
import { Badge } from '@/components/ui/badge';
import { useAuth } from '@/context/AuthContext';
import {
    Clock,
    Package,
    CreditCard,
    ShieldCheck,
    AlertCircle,
    CheckCircle2,
    Loader2,
} from 'lucide-react';
import { formatCurrency } from '@/lib/utils/formatters';

interface CheckoutAuction {
    _id: string;
    title: string;
    images: string[];
    currentPrice: number;
    status: string;
    winner?: { _id: string; username: string };
    seller: { username: string };
    shippingInfo?: {
        available: boolean;
        cost?: number;
        estimatedDays?: number;
    };
}

interface PaymentStatusResponse {
    stripeConfigured: boolean;
    stripeMode: 'test' | 'live' | 'sandbox' | 'unavailable';
    sandboxAllowed?: boolean;
    transactionsSupported?: boolean;
    checkoutAvailable?: boolean;
    transaction?: {
        _id: string;
        paymentStatus: string;
        paymentMethod?: string;
        stripeSessionId?: string;
    } | null;
}

function CheckoutContent() {
    const router = useRouter();
    const searchParams = useSearchParams();
    const auctionId = searchParams.get('auction');
    const { user, isLoading: authLoading } = useAuth();
    const [auction, setAuction] = useState<CheckoutAuction | null>(null);
    const [paymentStatus, setPaymentStatus] = useState<PaymentStatusResponse | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [error, setError] = useState('');
    const [shippingAddress, setShippingAddress] = useState({
        street: '',
        city: '',
        state: '',
        zipCode: '',
        country: '',
    });

    const loadCheckoutData = useCallback(async () => {
        if (!auctionId) {
            setIsLoading(false);
            return;
        }
        try {
            const token = localStorage.getItem('accessToken');
            const [auctionRes, statusRes] = await Promise.all([
                fetch(`/api/auctions/${auctionId}`),
                fetch(`/api/payments?auctionId=${auctionId}`, {
                    headers: token ? { Authorization: `Bearer ${token}` } : {},
                    credentials: 'same-origin',
                }),
            ]);

            if (auctionRes.ok) {
                const auctionJson = await auctionRes.json();
                setAuction(auctionJson.auction || null);
            }

            if (statusRes.ok) {
                const statusJson = await statusRes.json();
                setPaymentStatus(statusJson);
            }
        } catch {
            setError('Failed to load checkout details.');
        } finally {
            setIsLoading(false);
        }
    }, [auctionId]);

    useEffect(() => {
        if (!authLoading && !user) {
            router.push('/login');
            return;
        }

        if (user) {
            loadCheckoutData();
        }
    }, [user, authLoading, router, loadCheckoutData]);

    async function handlePayNow(e: React.FormEvent) {
        e.preventDefault();
        if (!auctionId) return;

        setError('');
        setIsSubmitting(true);

        try {
            const token = localStorage.getItem('accessToken');
            const res = await fetch('/api/payments', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    ...(token && { Authorization: `Bearer ${token}` }),
                },
                credentials: 'same-origin',
                body: JSON.stringify({
                    auctionId,
                    shippingAddress,
                }),
            });

            const data = await res.json();
            if (!res.ok) {
                setError(data.error || 'Checkout could not be initiated.');
                return;
            }

            if (data.url) {
                window.location.href = data.url;
            }
        } catch {
            setError('Network error while starting checkout.');
        } finally {
            setIsSubmitting(false);
        }
    }

    const shippingCost = auction?.shippingInfo?.available ? auction.shippingInfo.cost || 0 : 0;
    const total = (auction?.currentPrice || 0) + shippingCost;
    const alreadyPaid = paymentStatus?.transaction?.paymentStatus === 'completed';

    if (authLoading || isLoading) {
        return (
            <div className="max-w-4xl mx-auto px-4 py-10">
                <Skeleton className="h-9 w-48 mb-8" />
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                    <Skeleton className="h-96" />
                    <Skeleton className="h-80" />
                </div>
            </div>
        );
    }

    if (!auctionId || !auction) {
        return (
            <div className="max-w-4xl mx-auto px-4 py-16 text-center space-y-4">
                <h1 className="font-display text-3xl font-semibold">No auction selected</h1>
                <p className="text-muted-foreground text-sm">
                    Select a won auction from your dashboard to proceed with settlement.
                </p>
                <Link href="/dashboard">
                    <Button>Go to dashboard</Button>
                </Link>
            </div>
        );
    }

    const isWinner = Boolean(user && auction.winner?._id === user.id && auction.status === 'sold');
    const checkoutAvailable = paymentStatus ? paymentStatus.checkoutAvailable !== false : true;

    return (
        <div className="max-w-4xl mx-auto px-4 py-8 sm:py-10 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h1 className="font-display text-3xl font-bold">Order settlement</h1>
                    <p className="text-sm text-muted-foreground mt-1">
                        {paymentStatus?.stripeConfigured
                            ? 'Review delivery details and continue to Stripe Checkout.'
                            : checkoutAvailable
                              ? 'Review delivery details and complete simulated sandbox checkout (no real charge).'
                              : 'Checkout is currently unavailable until a payment provider is configured.'}
                    </p>
                </div>
                <Badge variant={checkoutAvailable ? 'secondary' : 'destructive'} className="gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-primary" />
                    {paymentStatus?.stripeConfigured
                        ? `Stripe ${paymentStatus.stripeMode.toUpperCase()} mode`
                        : checkoutAvailable
                          ? 'Simulated Sandbox Mode (No real charge)'
                          : 'Payment gateway not configured'}
                </Badge>
            </div>

            {!checkoutAvailable && (
                <div role="alert" className="flex items-start gap-2.5 p-4 rounded-[2px] bg-[var(--danger-soft)] border border-destructive/30 text-sm text-destructive">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>
                        {paymentStatus?.transactionsSupported === false
                            ? 'Checkout is unavailable because this database does not support multi-document ACID transactions (MongoDB replica set required).'
                            : 'Payment checkout is disabled in this environment because Stripe is not configured and simulated sandbox mode is off.'}
                    </span>
                </div>
            )}

            {error && (
                <div role="alert" className="flex items-start gap-2 p-3.5 text-sm text-destructive bg-destructive/10 rounded-lg border border-destructive/20">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{error}</span>
                </div>
            )}

            {alreadyPaid && (
                <div className="flex items-center justify-between gap-4 p-4 rounded-lg bg-[var(--success)]/10 border border-[var(--success)]/30">
                    <div className="flex items-center gap-2.5 text-sm">
                        <CheckCircle2 className="w-5 h-5 text-[var(--success)] shrink-0" />
                        <span>This auction has already been settled.</span>
                    </div>
                    <Link href="/dashboard">
                        <Button size="sm" variant="outline">Back to dashboard</Button>
                    </Link>
                </div>
            )}

            {!isWinner && (
                <div className="flex items-center gap-2.5 p-4 rounded-lg bg-muted border border-border text-sm text-muted-foreground">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>Only the winning bidder for this lot can initiate payment.</span>
                </div>
            )}

            <form onSubmit={handlePayNow} className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                <Card className="border-border">
                    <CardHeader>
                        <CardTitle className="text-base">Shipping address</CardTitle>
                        <CardDescription>Where the seller should dispatch the item</CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-4">
                        <div className="space-y-1.5">
                            <Label htmlFor="street">Street address</Label>
                            <Input
                                id="street"
                                value={shippingAddress.street}
                                onChange={(e) =>
                                    setShippingAddress((prev) => ({ ...prev, street: e.target.value }))
                                }
                                placeholder="123 Market St"
                                required
                            />
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                            <div className="space-y-1.5">
                                <Label htmlFor="city">City</Label>
                                <Input
                                    id="city"
                                    value={shippingAddress.city}
                                    onChange={(e) =>
                                        setShippingAddress((prev) => ({ ...prev, city: e.target.value }))
                                    }
                                    placeholder="Austin"
                                    required
                                />
                            </div>
                            <div className="space-y-1.5">
                                <Label htmlFor="state">State / Region</Label>
                                <Input
                                    id="state"
                                    value={shippingAddress.state}
                                    onChange={(e) =>
                                        setShippingAddress((prev) => ({ ...prev, state: e.target.value }))
                                    }
                                    placeholder="TX"
                                    required
                                />
                            </div>
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                            <div className="space-y-1.5">
                                <Label htmlFor="zipCode">Postal code</Label>
                                <Input
                                    id="zipCode"
                                    value={shippingAddress.zipCode}
                                    onChange={(e) =>
                                        setShippingAddress((prev) => ({ ...prev, zipCode: e.target.value }))
                                    }
                                    placeholder="78701"
                                    required
                                />
                            </div>
                            <div className="space-y-1.5">
                                <Label htmlFor="country">Country</Label>
                                <Input
                                    id="country"
                                    value={shippingAddress.country}
                                    onChange={(e) =>
                                        setShippingAddress((prev) => ({ ...prev, country: e.target.value }))
                                    }
                                    placeholder="United States"
                                    required
                                />
                            </div>
                        </div>
                    </CardContent>
                </Card>

                <Card className="border-border h-fit">
                    <CardHeader>
                        <CardTitle className="text-base">Order summary</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-4">
                        <div className="flex gap-3.5">
                            {auction.images?.[0] && (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                    src={auction.images[0]}
                                    alt={auction.title}
                                    className="w-20 h-16 rounded-md object-cover border border-border shrink-0"
                                />
                            )}
                            <div className="min-w-0">
                                <p className="font-medium text-sm line-clamp-2">{auction.title}</p>
                                <p className="text-xs text-muted-foreground mt-0.5">
                                    Seller: {auction.seller?.username || 'Seller'}
                                </p>
                            </div>
                        </div>

                        <Separator />

                        <div className="space-y-2 text-sm">
                            <div className="flex justify-between">
                                <span className="text-muted-foreground">Winning bid</span>
                                <span className="tabular-price">{formatCurrency(auction.currentPrice)}</span>
                            </div>
                            <div className="flex justify-between">
                                <span className="text-muted-foreground flex items-center gap-1.5">
                                    <Package className="h-3.5 w-3.5" />
                                    Shipping
                                </span>
                                <span className="tabular-price">
                                    {shippingCost > 0 ? formatCurrency(shippingCost) : 'Free'}
                                </span>
                            </div>
                            {auction.shippingInfo?.estimatedDays && (
                                <div className="flex justify-between text-muted-foreground text-xs">
                                    <span className="flex items-center gap-1.5">
                                        <Clock className="h-3.5 w-3.5" />
                                        Estimated delivery
                                    </span>
                                    <span>{auction.shippingInfo.estimatedDays} days</span>
                                </div>
                            )}
                        </div>

                        <Separator />

                        <div className="flex justify-between font-semibold text-base">
                            <span>Total</span>
                            <span className="tabular-price">{formatCurrency(total)}</span>
                        </div>

                        <Button
                            type="submit"
                            className="w-full gap-2 h-11 font-bold"
                            disabled={isSubmitting || alreadyPaid || !isWinner || !checkoutAvailable}
                        >
                            {isSubmitting ? (
                                <>
                                    <Loader2 className="h-4 w-4 animate-spin" />
                                    Starting checkout...
                                </>
                            ) : (
                                <>
                                    <CreditCard className="h-4 w-4" />
                                    {paymentStatus?.stripeConfigured
                                        ? 'Continue to Stripe Test Checkout'
                                        : checkoutAvailable
                                          ? 'Complete Simulated Sandbox Settlement'
                                          : 'Checkout Unavailable'}
                                </>
                            )}
                        </Button>

                        <p className="text-xs text-muted-foreground leading-relaxed">
                            Live card charges are disabled by default. Configure Stripe test keys in Admin Settings to redirect to Stripe Checkout in test mode.
                        </p>
                    </CardContent>
                </Card>
            </form>
        </div>
    );
}

export default function CheckoutPage() {
    return (
        <Suspense
            fallback={
                <div className="max-w-4xl mx-auto px-4 py-10">
                    <Skeleton className="h-9 w-48 mb-8" />
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                        <Skeleton className="h-96" />
                        <Skeleton className="h-80" />
                    </div>
                </div>
            }
        >
            <CheckoutContent />
        </Suspense>
    );
}
