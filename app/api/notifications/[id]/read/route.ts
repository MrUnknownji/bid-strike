import { NextRequest, NextResponse } from 'next/server';
import connectDB from '@/lib/db/database';
import Notification from '@/lib/db/Notification';
import { getAuthenticatedUser } from '@/lib/middleware/auth';
import { isValidObjectId } from '@/lib/utils/security';

export async function PUT(
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const auth = await getAuthenticatedUser(request);
        if ('error' in auth) return auth.error;

        const { id } = await params;
        if (!isValidObjectId(id)) {
            return NextResponse.json({ error: 'Invalid notification ID' }, { status: 400 });
        }

        await connectDB();

        const notification = await Notification.findOneAndUpdate(
            { _id: id, user: auth.user._id },
            { isRead: true },
            { new: true }
        );

        if (!notification) {
            return NextResponse.json({ error: 'Notification not found' }, { status: 404 });
        }

        return NextResponse.json({ message: 'Marked as read', notification });
    } catch (error) {
        console.error('Mark read error:', error);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
