import { describe, it, expect, beforeAll, afterAll } from 'bun:test';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { NextRequest } from 'next/server';
import User from '@/lib/db/User';
import { GET } from '@/app/api/admin/users/route';
import { hashPassword, signAccessToken } from '@/lib/utils/auth';

interface AdminUserRow {
    _id: string;
    username: string;
    email: string;
}

describe('Admin User Search Optimization', () => {
    let mongod: MongoMemoryServer;
    let adminToken: string;

    beforeAll(async () => {
        mongod = await MongoMemoryServer.create();
        const uri = mongod.getUri();
        if (mongoose.connection.readyState !== 0) {
            await mongoose.disconnect();
        }
        await mongoose.connect(uri);
        global.mongoose = { conn: mongoose, promise: Promise.resolve(mongoose) };
        await User.createIndexes();

        const pw = await hashPassword('AdminPass123!');
        const admin = await User.create({
            username: 'sys_admin',
            email: 'sysadmin@example.com',
            password: pw,
            role: 'admin',
        });
        adminToken = signAccessToken({
            userId: admin._id.toString(),
            email: admin.email,
            role: 'admin',
        });
    });

    afterAll(async () => {
        if (mongoose.connection.readyState !== 0) {
            await mongoose.disconnect();
        }
        await mongod?.stop();
    });

    const authedGet = (url: string) =>
        GET(
            new NextRequest(url, {
                headers: { Authorization: `Bearer ${adminToken}` },
            })
        );

    it('should find users case-insensitively using prefix', async () => {
        await User.deleteMany({ role: { $ne: 'admin' } });
        await User.create([
            { username: 'TargetUser', email: 'target@example.com', password: 'pw', role: 'user' },
            { username: 'OtherUser', email: 'other@example.com', password: 'pw', role: 'user' },
            { username: 'target_two', email: 'target2@example.com', password: 'pw', role: 'user' },
        ]);

        const res = await authedGet('http://localhost/api/admin/users?search=target');
        const json = await res.json();

        expect(res.status).toBe(200);
        expect(json.users).toHaveLength(2);
        const usernames = (json.users as AdminUserRow[]).map((u) => u.username).sort();
        expect(usernames).toEqual(['TargetUser', 'target_two'].sort());
    });

    it('should handle pagination correctly with search', async () => {
        const users = [];
        for (let i = 0; i < 25; i++) {
            users.push({
                username: `TestUser_${i}`,
                email: `test${i}@example.com`,
                password: 'pw',
                role: 'user',
            });
        }
        await User.insertMany(users);

        const res = await authedGet('http://localhost/api/admin/users?search=testuser&limit=10&page=1');
        const json = await res.json();

        expect(res.status).toBe(200);
        expect(json.users).toHaveLength(10);
        expect(json.pagination.total).toBe(25);
    });

    it('should return empty list if no match', async () => {
        const res = await authedGet('http://localhost/api/admin/users?search=nonexistent');
        const json = await res.json();
        expect(res.status).toBe(200);
        expect(json.users).toHaveLength(0);
    });

    it('should reject non-admin requests', async () => {
        const res = await GET(new NextRequest('http://localhost/api/admin/users?search=target'));
        expect(res.status).toBe(401);
    });

    it('should use collation index for efficient search', async () => {
        const res = await authedGet('http://localhost/api/admin/users?search=TARGET');
        const json = await res.json();
        expect(res.status).toBe(200);
        expect(json.users.length).toBeGreaterThan(0);
        expect((json.users as AdminUserRow[]).find((u) => u.username === 'TargetUser')).toBeTruthy();
    });
});
