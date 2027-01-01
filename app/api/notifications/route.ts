import { NextRequest, NextResponse } from 'next/server';
import connectDB from '@/lib/db/database';
import Notification from '@/lib/db/Notification';
import { getAuthenticatedUser } from '@/lib/middleware/auth';
import { parseBoundedInt } from '@/lib/utils/security';

export async function GET(request: NextRequest) {
    try {
        const auth = await getAuthenticatedUser(request);
        if ('error' in auth) return auth.error;

        await connectDB();

        const { searchParams } = new URL(request.url);
        const page = parseBoundedInt(searchParams.get('page'), 1, 1, 200);
        const limit = parseBoundedInt(searchParams.get('limit'), 20, 1, 50);

        const [notifications, unreadCount] = await Promise.all([
            Notification.find({ user: auth.user._id })
                .populate('relatedAuction', 'title images')
                .sort('-createdAt')
                .skip((page - 1) * limit)
                .limit(limit)
                .lean(),
            Notification.countDocuments({
                user: auth.user._id,
                isRead: false,
            }),
        ]);

        return NextResponse.json({ notifications, unreadCount });
    } catch (error) {
        console.error('Get notifications error:', error);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}

export async function PUT(request: NextRequest) {
    try {
        const auth = await getAuthenticatedUser(request);
        if ('error' in auth) return auth.error;

        await connectDB();

        await Notification.updateMany(
            { user: auth.user._id, isRead: false },
            { isRead: true }
        );

        return NextResponse.json({ message: 'All notifications marked as read' });
    } catch (error) {
        console.error('Mark all read error:', error);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
