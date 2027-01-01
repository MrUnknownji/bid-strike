import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import connectDB from '@/lib/db/database';
import User from '@/lib/db/User';
import {
    hashPassword,
    setAuthCookies,
    signAccessToken,
    signRefreshToken,
} from '@/lib/utils/auth';
import { checkRateLimit } from '@/lib/utils/security';

const registerSchema = z.object({
    username: z
        .string()
        .trim()
        .min(3, 'Username must be at least 3 characters')
        .max(24, 'Username must be at most 24 characters')
        .regex(/^[a-zA-Z0-9_-]+$/, 'Username can only contain letters, numbers, underscores, and hyphens'),
    email: z.string().trim().email('Please enter a valid email address'),
    password: z
        .string()
        .min(8, 'Password must be at least 8 characters')
        .max(128, 'Password is too long'),
    firstName: z.string().trim().max(50).optional(),
    lastName: z.string().trim().max(50).optional(),
});

export async function POST(request: NextRequest) {
    try {
        const rateLimitRes = checkRateLimit(request, 'auth:register', 10, 60_000);
        if (rateLimitRes) return rateLimitRes;

        const body = await request.json().catch(() => null);
        const parsed = registerSchema.safeParse(body);
        if (!parsed.success) {
            return NextResponse.json(
                { error: parsed.error.issues[0]?.message || 'Invalid registration details' },
                { status: 400 }
            );
        }

        const { username, email, password, firstName, lastName } = parsed.data;
        await connectDB();

        const normalizedEmail = email.toLowerCase();
        const existingUser = await User.findOne({
            $or: [{ email: normalizedEmail }, { username }],
        });

        if (existingUser) {
            return NextResponse.json(
                { error: 'An account with this email or username already exists' },
                { status: 400 }
            );
        }

        const hashedPassword = await hashPassword(password);

        const user = await User.create({
            username,
            email: normalizedEmail,
            password: hashedPassword,
            firstName: firstName || undefined,
            lastName: lastName || undefined,
        });

        const tokenPayload = {
            userId: user._id.toString(),
            email: user.email,
            role: user.role,
        };

        const accessToken = signAccessToken(tokenPayload);
        const refreshToken = signRefreshToken(tokenPayload);

        const response = NextResponse.json(
            {
                message: 'User registered successfully',
                user: {
                    id: user._id.toString(),
                    username: user.username,
                    email: user.email,
                    firstName: user.firstName,
                    lastName: user.lastName,
                    role: user.role,
                    totalAuctionsWon: 0,
                    totalAuctionsListed: 0,
                },
                accessToken,
                refreshToken,
            },
            { status: 201 }
        );

        return setAuthCookies(response, accessToken, refreshToken);
    } catch (error) {
        console.error('Registration error:', error);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
