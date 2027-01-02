import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import connectDB from '@/lib/db/database';
import User from '@/lib/db/User';
import { getAuthenticatedUser } from '@/lib/middleware/auth';
import { isSafeHttpUrl } from '@/lib/utils/security';

const updateProfileSchema = z.object({
    firstName: z.string().trim().max(50).optional(),
    lastName: z.string().trim().max(50).optional(),
    phone: z.string().trim().max(30).optional(),
    avatar: z
        .string()
        .trim()
        .refine(
            (val) =>
                val === '' ||
                val.startsWith('default-') ||
                val.startsWith('/') ||
                isSafeHttpUrl(val),
            'Invalid avatar URL'
        )
        .optional(),
    address: z
        .object({
            street: z.string().trim().max(120).optional(),
            city: z.string().trim().max(80).optional(),
            state: z.string().trim().max(80).optional(),
            zipCode: z.string().trim().max(24).optional(),
            country: z.string().trim().max(80).optional(),
        })
        .optional(),
});

export async function GET(request: NextRequest) {
    try {
        const auth = await getAuthenticatedUser(request);
        if ('error' in auth) return auth.error;

        return NextResponse.json({ user: auth.user });
    } catch (error) {
        console.error('Get profile error:', error);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}

export async function PUT(request: NextRequest) {
    try {
        const auth = await getAuthenticatedUser(request);
        if ('error' in auth) return auth.error;

        const body = await request.json().catch(() => null);
        const parsed = updateProfileSchema.safeParse(body);
        if (!parsed.success) {
            return NextResponse.json(
                { error: parsed.error.issues[0]?.message || 'Invalid profile data' },
                { status: 400 }
            );
        }

        await connectDB();
        const user = await User.findByIdAndUpdate(auth.user._id, parsed.data, { new: true });

        if (!user) {
            return NextResponse.json({ error: 'User not found' }, { status: 404 });
        }

        return NextResponse.json({ message: 'Profile updated', user });
    } catch (error) {
        console.error('Update profile error:', error);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
