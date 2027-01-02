import { NextRequest, NextResponse } from 'next/server';
import { verifyToken, TokenPayload, ACCESS_COOKIE_NAME } from '@/lib/utils/auth';
import { API_MESSAGES } from '@/lib/utils/constants';
import connectDB from '@/lib/db/database';
import User, { IUser } from '@/lib/db/User';

export interface AuthRequest extends NextRequest {
    user?: TokenPayload;
}

export function getTokenFromRequest(request: NextRequest): TokenPayload | null {
    const authHeader = request.headers.get('authorization');

    if (authHeader && authHeader.startsWith('Bearer ')) {
        const token = authHeader.slice(7).trim();
        if (token) {
            return verifyToken(token, 'access');
        }
    }

    const cookieToken = request.cookies?.get(ACCESS_COOKIE_NAME)?.value;
    if (cookieToken) {
        return verifyToken(cookieToken, 'access');
    }

    return null;
}

export async function getAuthenticatedUser(request: NextRequest): Promise<{
    payload: TokenPayload;
    user: IUser;
} | { error: NextResponse }> {
    const payload = getTokenFromRequest(request);
    if (!payload) {
        return {
            error: NextResponse.json({ error: API_MESSAGES.UNAUTHORIZED }, { status: 401 }),
        };
    }

    await connectDB();
    const user = await User.findById(payload.userId);
    if (!user) {
        return {
            error: NextResponse.json({ error: API_MESSAGES.UNAUTHORIZED }, { status: 401 }),
        };
    }

    if (user.isBanned || !user.isActive) {
        return {
            error: NextResponse.json(
                { error: 'Your account is suspended or inactive' },
                { status: 403 }
            ),
        };
    }

    return { payload: { ...payload, role: user.role }, user };
}

export async function requireAdmin(request: NextRequest): Promise<{
    payload: TokenPayload;
    user: IUser;
} | { error: NextResponse }> {
    const result = await getAuthenticatedUser(request);
    if ('error' in result) {
        return result;
    }

    if (result.user.role !== 'admin') {
        return {
            error: NextResponse.json({ error: 'Admin access required' }, { status: 403 }),
        };
    }

    return result;
}

export async function withAuth(
    request: NextRequest,
    handler: (req: AuthRequest) => Promise<NextResponse>
): Promise<NextResponse> {
    const authResult = await getAuthenticatedUser(request);
    if ('error' in authResult) {
        return authResult.error;
    }

    const authRequest = request as AuthRequest;
    authRequest.user = authResult.payload;

    return handler(authRequest);
}
