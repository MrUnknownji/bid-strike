import { NextRequest, NextResponse } from 'next/server';
import connectDB from '@/lib/db/database';
import User from '@/lib/db/User';
import { requireAdmin } from '@/lib/middleware/auth';
import { isValidObjectId, parseBoundedInt } from '@/lib/utils/security';

export async function GET(request: NextRequest) {
    try {
        const auth = await requireAdmin(request);
        if ('error' in auth) return auth.error;

        await connectDB();

        const { searchParams } = new URL(request.url);
        const page = parseBoundedInt(searchParams.get('page'), 1, 1, 500);
        const limit = parseBoundedInt(searchParams.get('limit'), 20, 1, 100);
        const search = (searchParams.get('search') || '').trim().slice(0, 80);

        let query: Record<string, unknown> = {};
        const collation = { locale: 'en', strength: 1 };

        if (search) {
            // Indexed range query on collation index (preserves PR #11 optimization)
            const lastChar = search.slice(-1);
            const nextChar = String.fromCharCode(lastChar.charCodeAt(0) + 1);
            const searchEnd = search.slice(0, -1) + nextChar;

            query = {
                $or: [
                    { username: { $gte: search, $lt: searchEnd } },
                    { email: { $gte: search, $lt: searchEnd } },
                ],
            };
        }

        let countQuery = User.countDocuments(query);
        let findQuery = User.find(query)
            .select('username email role isActive isBanned createdAt rating totalAuctionsListed totalAuctionsWon')
            .sort('-createdAt')
            .skip((page - 1) * limit)
            .limit(limit);

        if (search) {
            countQuery = countQuery.collation(collation);
            findQuery = findQuery.collation(collation);
        }

        const [total, users] = await Promise.all([countQuery, findQuery.lean()]);

        return NextResponse.json({
            users,
            pagination: {
                page,
                limit,
                total,
                pages: Math.ceil(total / limit),
            },
        });
    } catch (error) {
        console.error('Admin get users error:', error);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}

export async function PUT(request: NextRequest) {
    try {
        const auth = await requireAdmin(request);
        if ('error' in auth) return auth.error;

        await connectDB();
        const body = await request.json().catch(() => null);
        const userId = body?.userId;
        const action = body?.action;

        if (!isValidObjectId(userId) || typeof action !== 'string') {
            return NextResponse.json({ error: 'Valid User ID and action are required' }, { status: 400 });
        }

        if (userId === auth.user._id.toString() && (action === 'ban' || action === 'removeAdmin')) {
            return NextResponse.json(
                { error: 'You cannot ban or demote your own admin account' },
                { status: 400 }
            );
        }

        let update: Record<string, unknown> = {};
        switch (action) {
            case 'ban':
                update = { isBanned: true };
                break;
            case 'unban':
                update = { isBanned: false };
                break;
            case 'makeAdmin':
                update = { role: 'admin' };
                break;
            case 'removeAdmin':
                update = { role: 'user' };
                break;
            default:
                return NextResponse.json({ error: 'Invalid action' }, { status: 400 });
        }

        const user = await User.findByIdAndUpdate(userId, update, { new: true })
            .select('username email role isBanned');

        if (!user) {
            return NextResponse.json({ error: 'User not found' }, { status: 404 });
        }

        return NextResponse.json({ message: 'User updated', user });
    } catch (error) {
        console.error('Admin update user error:', error);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
