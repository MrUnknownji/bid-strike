# Local Setup & Testing Guide

## Prerequisites
- [Bun](https://bun.sh) 1.2+ (or Node.js 20+)
- MongoDB (local instance, Docker, or MongoDB Atlas). Automated integration tests use `mongodb-memory-server` and require no external database.

## 1. Install Dependencies
```bash
bun install
```

## 2. Configure Environment
Copy `.env.example` to `.env.local` and fill in `MONGODB_URI` and a strong `JWT_SECRET` (at least 16 characters).

## 3. Seed Initial Data (Optional for Local MongoDB)
```bash
bun scripts/seed-categories.ts
bun scripts/seed-admin.ts
```

## 4. Run Locally
```bash
# Next.js web app (http://localhost:3000)
bun run dev

# Optional Socket.io server (http://localhost:3001)
bun run dev:socket

# Or both together
bun run dev:all
```

## 5. Run Quality Checks & Tests
```bash
bunx tsc --noEmit
bun run lint
bun test
bun run build
```
