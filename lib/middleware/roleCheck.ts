import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from './auth';

export async function withAdminRole(
    request: NextRequest,
    handler: () => Promise<NextResponse>
): Promise<NextResponse> {
    const auth = await requireAdmin(request);
    if ('error' in auth) {
        return auth.error;
    }
    return handler();
}
