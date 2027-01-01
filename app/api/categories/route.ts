import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import connectDB from '@/lib/db/database';
import Category from '@/lib/db/Category';
import { requireAdmin } from '@/lib/middleware/auth';
import { slugify } from '@/lib/utils/formatters';
import { isValidObjectId } from '@/lib/utils/security';

const createCategorySchema = z.object({
    name: z.string().trim().min(2).max(60),
    description: z.string().trim().max(300).optional(),
    image: z.string().trim().optional(),
    parent: z.string().optional(),
    order: z.coerce.number().int().min(0).max(999).default(0),
});

export async function GET() {
    try {
        await connectDB();

        const categories = await Category.find({ isActive: true })
            .sort({ order: 1, name: 1 })
            .lean();

        const parentCategories = categories.filter((c) => !c.parent);
        const result = parentCategories.map((parent) => ({
            _id: parent._id,
            name: parent.name,
            slug: parent.slug,
            subcategories: categories
                .filter((c) => c.parent && c.parent.toString() === parent._id.toString())
                .map((sub) => ({
                    _id: sub._id,
                    name: sub.name,
                    slug: sub.slug,
                })),
        }));

        return NextResponse.json({ categories: result });
    } catch (error) {
        console.error('Get categories error:', error);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}

export async function POST(request: NextRequest) {
    try {
        const auth = await requireAdmin(request);
        if ('error' in auth) return auth.error;

        const body = await request.json().catch(() => null);
        const parsed = createCategorySchema.safeParse(body);
        if (!parsed.success) {
            return NextResponse.json(
                { error: parsed.error.issues[0]?.message || 'Name is required' },
                { status: 400 }
            );
        }

        const { name, description, image, parent, order } = parsed.data;
        if (parent && !isValidObjectId(parent)) {
            return NextResponse.json({ error: 'Invalid parent category ID' }, { status: 400 });
        }

        await connectDB();
        const slug = slugify(name);

        const existing = await Category.findOne({ $or: [{ name }, { slug }] });
        if (existing) {
            return NextResponse.json({ error: 'Category already exists' }, { status: 400 });
        }

        const category = await Category.create({
            name,
            slug,
            description,
            image,
            parent: parent || undefined,
            order,
        });

        return NextResponse.json({ message: 'Category created', category }, { status: 201 });
    } catch (error) {
        console.error('Create category error:', error);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
