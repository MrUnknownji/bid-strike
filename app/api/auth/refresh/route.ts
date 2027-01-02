import { NextRequest, NextResponse } from 'next/server';
import connectDB from '@/lib/db/database';
import User from '@/lib/db/User';
import {
    REFRESH_COOKIE_NAME,
    setAuthCookies,
    signAccessToken,
    signRefreshToken,
    verifyToken,
} from '@/lib/utils/auth';

export async function POST(request: NextRequest) {
    try {
        const cookieToken = request.cookies.get(REFRESH_COOKIE_NAME)?.value;
        const body = await request.json().catch(() => ({}));
        const token = cookieToken || (typeof body?.refreshToken === 'string' ? body.refreshToken : null);

        if (!token) {
            return NextResponse.json({ error: 'Refresh token required' }, { status: 401 });
        }

        const payload = verifyToken(token, 'refresh');
        if (!payload) {
            return NextResponse.json({ error: 'Invalid or expired refresh token' }, { status: 401 });
        }

        await connectDB();
        const user = await User.findById(payload.userId);
        if (!user || user.isBanned || !user.isActive) {
            return NextResponse.json({ error: 'Account unavailable' }, { status: 401 });
        }

        const nextPayload = {
            userId: user._id.toString(),
            email: user.email,
            role: user.role,
        };

        const accessToken = signAccessToken(nextPayload);
        const refreshToken = signRefreshToken(nextPayload);

        const response = NextResponse.json({
            accessToken,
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
        });

        return setAuthCookies(response, accessToken, refreshToken);
    } catch (error) {
        console.error('Token refresh error:', error);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
