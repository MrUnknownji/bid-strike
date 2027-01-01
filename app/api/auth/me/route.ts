import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUser } from '@/lib/middleware/auth';

export async function GET(request: NextRequest) {
    try {
        const auth = await getAuthenticatedUser(request);
        if ('error' in auth) return auth.error;

        const { user } = auth;

        return NextResponse.json({
            user: {
                id: user._id.toString(),
                username: user.username,
                email: user.email,
                firstName: user.firstName,
                lastName: user.lastName,
                avatar: user.avatar,
                role: user.role,
                phone: user.phone,
                address: user.address,
                rating: user.rating,
                totalReviews: user.totalReviews,
                totalAuctionsWon: user.totalAuctionsWon,
                totalAuctionsListed: user.totalAuctionsListed,
                isEmailVerified: user.isEmailVerified,
                createdAt: user.createdAt,
            },
        });
    } catch (error) {
        console.error('Get me error:', error);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
