import { NextRequest, NextResponse } from 'next/server';
import connectDB from '@/lib/db/database';
import Settings, { SETTING_KEYS } from '@/lib/db/Settings';
import { requireAdmin } from '@/lib/middleware/auth';
import { testStripeConnection, resetStripeInstance } from '@/lib/services/paymentService';
import { testEmailConnection, resetResendInstance } from '@/lib/services/emailService';

export async function GET(request: NextRequest) {
    const auth = await requireAdmin(request);
    if ('error' in auth) return auth.error;

    await connectDB();

    const settings = await Settings.find({
        key: { $in: Object.values(SETTING_KEYS) },
    }).lean();

    const settingsMap: Record<string, string> = {};
    settings.forEach((s) => {
        settingsMap[s.key] =
            s.key.includes('secret') || s.key.includes('api_key')
                ? s.value
                    ? '••••••••' + s.value.slice(-4)
                    : ''
                : s.value;
    });

    return NextResponse.json({ settings: settingsMap });
}

export async function PUT(request: NextRequest) {
    const auth = await requireAdmin(request);
    if ('error' in auth) return auth.error;

    await connectDB();
    const body = await request.json().catch(() => null);
    const key = body?.key;
    const value = typeof body?.value === 'string' ? body.value.trim() : '';

    if (!key || !Object.values(SETTING_KEYS).includes(key)) {
        return NextResponse.json({ error: 'Invalid setting key' }, { status: 400 });
    }

    await Settings.findOneAndUpdate(
        { key },
        { key, value },
        { upsert: true, new: true }
    );

    if (key.includes('stripe')) {
        resetStripeInstance();
    } else if (key.includes('resend') || key === SETTING_KEYS.EMAIL_FROM) {
        resetResendInstance();
    }

    return NextResponse.json({ message: 'Setting updated' });
}

export async function POST(request: NextRequest) {
    const auth = await requireAdmin(request);
    if ('error' in auth) return auth.error;

    const body = await request.json().catch(() => null);
    const action = body?.action;
    const testEmail = typeof body?.testEmail === 'string' ? body.testEmail.trim() : '';

    if (action === 'test-stripe') {
        const result = await testStripeConnection();
        return NextResponse.json(result);
    }

    if (action === 'test-email') {
        if (!testEmail) {
            return NextResponse.json({ success: false, message: 'Test email address required' });
        }
        const result = await testEmailConnection(testEmail);
        return NextResponse.json(result);
    }

    return NextResponse.json({ error: 'Invalid action' }, { status: 400 });
}
