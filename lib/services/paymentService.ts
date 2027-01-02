import Stripe from 'stripe';
import connectDB from '@/lib/db/database';
import Settings, { SETTING_KEYS } from '@/lib/db/Settings';

let stripeInstance: Stripe | null = null;
let cachedStripeKey: string | null = null;
let testStripeOverride: Stripe | null = null;

/**
 * Simulated sandbox checkout is ONLY allowed when explicitly enabled via ALLOW_SANDBOX_PAYMENTS=true
 * or in local non-production / non-Vercel development & test environments.
 * Production deployments fail closed unless Stripe is configured or ALLOW_SANDBOX_PAYMENTS=true.
 */
export function isSandboxPaymentsAllowed(): boolean {
    if (process.env.ALLOW_SANDBOX_PAYMENTS === 'true') {
        return true;
    }
    if (process.env.ALLOW_SANDBOX_PAYMENTS === 'false') {
        return false;
    }
    const isProductionRuntime =
        process.env.NODE_ENV === 'production' || process.env.VERCEL === '1';
    return !isProductionRuntime;
}

export function __setStripeClientForTests(client: Stripe | null) {
    if (process.env.NODE_ENV !== 'test') {
        throw new Error('__setStripeClientForTests is restricted to NODE_ENV=test');
    }
    testStripeOverride = client;
}

export async function getStripeConfig(): Promise<{
    secretKey: string | null;
    isTestKey: boolean;
    configured: boolean;
}> {
    if (testStripeOverride && process.env.NODE_ENV === 'test') {
        const key = process.env.STRIPE_SECRET_KEY || 'sk_test_mock_override';
        return {
            secretKey: key,
            isTestKey: key.startsWith('sk_test_'),
            configured: true,
        };
    }

    let secretKey = process.env.STRIPE_SECRET_KEY || null;

    if (!secretKey) {
        await connectDB();
        const setting = await Settings.findOne({ key: SETTING_KEYS.STRIPE_SECRET_KEY }).lean();
        secretKey = setting?.value || null;
    }

    const configured = Boolean(secretKey);
    const isTestKey = Boolean(secretKey?.startsWith('sk_test_'));
    return { secretKey, isTestKey, configured };
}

export async function getStripe(): Promise<Stripe | null> {
    if (testStripeOverride && process.env.NODE_ENV === 'test') {
        return testStripeOverride;
    }

    const { secretKey } = await getStripeConfig();
    if (!secretKey) {
        return null;
    }

    if (!stripeInstance || cachedStripeKey !== secretKey) {
        stripeInstance = new Stripe(secretKey);
        cachedStripeKey = secretKey;
    }

    return stripeInstance;
}

export async function createCheckoutSession(params: {
    auctionId: string;
    auctionTitle: string;
    amount: number;
    shippingCost?: number;
    buyerEmail: string;
    buyerId: string;
    successUrl: string;
    cancelUrl: string;
    idempotencyKey: string;
}) {
    const stripe = await getStripe();
    if (!stripe) {
        throw new Error('Stripe is not configured. Configure a Stripe test key in Admin Settings or environment variables.');
    }

    const itemAmountCents = Math.round(params.amount * 100);
    const shippingAmountCents = params.shippingCost && params.shippingCost > 0
        ? Math.round(params.shippingCost * 100)
        : 0;
    const expectedTotalCents = itemAmountCents + shippingAmountCents;

    const lineItems: Stripe.Checkout.SessionCreateParams.LineItem[] = [
        {
            price_data: {
                currency: 'usd',
                product_data: {
                    name: params.auctionTitle,
                    description: `Winning bid settlement for "${params.auctionTitle}"`,
                },
                unit_amount: itemAmountCents,
            },
            quantity: 1,
        },
    ];

    if (shippingAmountCents > 0) {
        lineItems.push({
            price_data: {
                currency: 'usd',
                product_data: {
                    name: 'Shipping & Handling',
                    description: 'Auction item delivery',
                },
                unit_amount: shippingAmountCents,
            },
            quantity: 1,
        });
    }

    const session = await stripe.checkout.sessions.create(
        {
            payment_method_types: ['card'],
            line_items: lineItems,
            mode: 'payment',
            success_url: params.successUrl,
            cancel_url: params.cancelUrl,
            customer_email: params.buyerEmail,
            metadata: {
                auctionId: params.auctionId,
                buyerId: params.buyerId,
                expectedAmountCents: String(expectedTotalCents),
                currency: 'usd',
            },
        },
        {
            idempotencyKey: params.idempotencyKey,
        }
    );

    return session;
}

export async function testStripeConnection(): Promise<{ success: boolean; message: string; mode?: 'test' | 'live' }> {
    try {
        const config = await getStripeConfig();
        const stripe = await getStripe();
        if (!stripe) {
            return { success: false, message: 'Stripe API key not configured' };
        }

        const balance = await stripe.balance.retrieve();
        const mode = config.isTestKey ? 'test' : 'live';
        return {
            success: true,
            mode,
            message: `Connected (${mode.toUpperCase()} mode). Available balance: ${
                balance.available.map((b) => `${(b.amount / 100).toFixed(2)} ${b.currency.toUpperCase()}`).join(', ') || '0.00'
            }`,
        };
    } catch (error) {
        return {
            success: false,
            message: error instanceof Error ? error.message : 'Unknown error',
        };
    }
}

export function resetStripeInstance() {
    stripeInstance = null;
    cachedStripeKey = null;
    testStripeOverride = null;
}
