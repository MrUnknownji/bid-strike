import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import connectDB from '@/lib/db/database';
import Feedback from '@/lib/db/Feedback';
import { getTokenFromRequest } from '@/lib/middleware/auth';
import { checkRateLimit } from '@/lib/utils/security';

const feedbackSchema = z.object({
    type: z.enum(['category_suggestion', 'contact', 'bug', 'other']),
    message: z.string().trim().min(5, 'Message must be at least 5 characters').max(2000),
    email: z.string().trim().email('Please provide a valid email').optional().or(z.literal('')),
    context: z.string().trim().max(240).optional(),
});

export async function POST(request: NextRequest) {
    try {
        const rateLimitRes = checkRateLimit(request, 'feedback:post', 10, 60_000);
        if (rateLimitRes) return rateLimitRes;

        const body = await request.json().catch(() => null);
        const parsed = feedbackSchema.safeParse(body);
        if (!parsed.success) {
            return NextResponse.json(
                { error: parsed.error.issues[0]?.message || 'Invalid feedback submission' },
                { status: 400 }
            );
        }

        const payload = getTokenFromRequest(request);
        await connectDB();

        const feedback = await Feedback.create({
            type: parsed.data.type,
            message: parsed.data.message,
            email: parsed.data.email || undefined,
            context: parsed.data.context,
            userId: payload?.userId,
        });

        return NextResponse.json({ success: true, feedback }, { status: 201 });
    } catch (error) {
        console.error('Feedback error:', error);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
