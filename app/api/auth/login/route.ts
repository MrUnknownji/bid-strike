import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import connectDB from '@/lib/db/database';
import User from '@/lib/db/User';
import {
    comparePassword,
    setAuthCookies,
    signAccessToken,
    signRefreshToken,
} from '@/lib/utils/auth';
import { checkRateLimit } from '@/lib/utils/security';

const loginSchema = z.object({
    email: z.string().trim().email('Please enter a valid email address'),
    password: z.string().min(1, 'Password is required'),
});

export async function POST(request: NextRequest) {
    try {
        const rateLimitRes = checkRateLimit(request, 'auth:login', 15, 60_000);
        if (rateLimitRes) return rateLimitRes;

        const body = await request.json().catch(() => null);
        const parsed = loginSchema.safeParse(body);
        if (!parsed.success) {
            return NextResponse.json(
                { error: parsed.error.issues[0]?.message || 'Email and password are required' },
                { status: 400 }
            );
        }

        const { email, password } = parsed.data;
        await connectDB();

        const user = await User.findOne({ email: email.toLowerCase() }).select('+password');
        if (!user) {
            return NextResponse.json({ error: 'Invalid email or password' }, { status: 401 });
        }

        if (user.isBanned || !user.isActive) {
            return NextResponse.json(
                { error: 'This account has been suspended' },
                { status: 403 }
            );
        }

        const isPasswordValid = await comparePassword(password, user.password);
        if (!isPasswordValid) {
            return NextResponse.json({ error: 'Invalid email or password' }, { status: 401 });
        }

        user.lastLogin = new Date();
        await user.save();

        const tokenPayload = {
            userId: user._id.toString(),
            email: user.email,
            role: user.role,
        };

        const accessToken = signAccessToken(tokenPayload);
        const refreshToken = signRefreshToken(tokenPayload);

        const response = NextResponse.json({
            message: 'Login successful',
            user: {
                id: user._id.toString(),
                username: user.username,
                email: user.email,
                firstName: user.firstName,
                lastName: user.lastName,
                avatar: user.avatar,
                role: user.role,
                totalAuctionsWon: user.totalAuctionsWon,
                totalAuctionsListed: user.totalAuctionsListed,
            },
            accessToken,
            refreshToken,
        });

        return setAuthCookies(response, accessToken, refreshToken);
    } catch (error) {
        console.error('Login error:', error);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
