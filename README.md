# BidStrike — Timed Online Auctions & Real-Time Bidding Platform

**Live deployment:** https://bid-strike.vercel.app/  
**Repository:** https://github.com/MrUnknownji/bid-strike

BidStrike is a full-stack timed auction marketplace built with **Next.js 16.1.1 App Router (React 19.2.3, TypeScript 5, Tailwind CSS 4)**, **MongoDB (Mongoose 9)**, **Socket.io 4.8**, **Zod 4**, and **Stripe 20 (test/sandbox mode)**. It demonstrates production-grade auction engineering: atomic server-authoritative bid concurrency, private proxy auto-bidding, anti-sniping extensions, role-based access control, crawlable SSR public pages, and automated integration tests against an isolated in-memory MongoDB instance.

---

## Core Engineering Highlights

- **Server-Authoritative Atomic Bidding (`lib/services/bidEngine.ts`)**: Simultaneous bids execute against a conditional MongoDB `findOneAndUpdate` price lock, eliminating lost updates, price regressions, and duplicate winning bids under concurrency.
- **Private Proxy Auto-Bidding**: Bidders can set a private maximum ceiling. The server automatically resolves counter-bids in minimum increments while stripping `maxAutoBidAmount` and `ipAddress` from all public bid history responses.
- **Anti-Sniping Auto-Extend**: Auctions with `autoExtend` enabled automatically extend their closing clock by 2 minutes whenever a bid lands within the final 120 seconds.
- **Buy Now & Reserve Price Controls**: Optional hidden reserve prices expose only `hasReserve` / `reserveMet` booleans publicly; optional Buy Now closes a lot atomically as `sold`.
- **Authenticated Realtime Broadcasts + Resilient Polling Fallback**: `server/socket.ts` rejects client-originated `new-bid` spoofing and broadcasts updates strictly from HMAC-signed server requests (`POST /internal/broadcast`). Clients never fall back to `localhost` on non-local origins and fall back smoothly to 5-second live polling when no external Socket.io host is configured or reachable.
- **Database-Backed Authorization & Session Security**: Access and refresh JWTs carry explicit `tokenType` claims, HttpOnly `SameSite=Lax` cookies plus Bearer headers are supported, `/api/auth/refresh` rotates expiring 15-minute access tokens, and sensitive routes verify live `role`, `isActive`, and `isBanned` status against MongoDB.
- **Safe Payment Settlement (Test / Sandbox Default)**: Checkout prevents duplicate settlements via `Transaction` idempotency, verifies sessions server-side via `GET /api/payments/verify`, defaults to isolated sandbox settlement when Stripe is unconfigured, and blocks live Stripe keys unless `ALLOW_LIVE_STRIPE=true` is explicitly set.
- **Search Engine & Social Discoverability**: Server-rendered homepage, catalog (`/auctions`), and auction detail pages (`/auctions/[id]`) with canonical tags, OpenGraph metadata, `Organization`/`WebSite`/`Product`/`FAQPage` JSON-LD, dynamic `sitemap.xml`, and `robots.txt` excluding all private account, admin, and checkout routes.

---

## Honest Scope & Deployment Limits

- **MongoDB Replica Set Requirement (ACID Contract)**: Integrity-critical writes (bidding, proxy defense, Buy Now, auction settlement, and checkout) execute inside MongoDB multi-document ACID transactions (`session.withTransaction`). MongoDB Atlas clusters run as replica sets by default; for local development, run `mongod --replSet rs0` (or `MongoMemoryReplSet` in automated tests). On standalone MongoDB or unreachable topology, integrity-critical writes **fail closed with HTTP 503** instead of silently downgrading.
- **WebSocket Server on Serverless Hosts**: Next.js API routes on Vercel cannot host long-lived Socket.io connections. To get push WebSockets in production, deploy `server/socket.ts` on a persistent Node/Bun host (e.g., Railway, Render, Fly.io) and set `NEXT_PUBLIC_SOCKET_URL`, `SOCKET_INTERNAL_URL`, and `SOCKET_INTERNAL_SECRET`. Without it, BidStrike automatically falls back to 5-second live polling (never falling back to `localhost`).
- **Payments**: Production deployments **fail closed (`503`)** if Stripe is unconfigured unless `ALLOW_SANDBOX_PAYMENTS=true` is explicitly enabled for an isolated demo. Stripe live keys (`sk_live_...`) are blocked by default unless `ALLOW_LIVE_STRIPE=true` is explicitly set.
- **Image Uploads**: Client-side file uploads require `NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME` and an unsigned upload preset. Sellers can also attach hosted `https://` image URLs directly without Cloudinary.
- **Rate Limiting**: API rate limiting uses an in-memory sliding window per runtime instance; for multi-region high-traffic deployments, swap `lib/utils/security.ts` to Redis/Upstash.

---

## Local Setup & Quick Start

See [docs/SETUP.md](./docs/SETUP.md) for full instructions, [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) for system design, [docs/API.md](./docs/API.md) for endpoint contracts, and [docs/FEATURES.md](./docs/FEATURES.md) for feature status.

```bash
bun install
cp .env.example .env.local
# Seed categories and default local admin
bun scripts/seed-categories.ts
bun scripts/seed-admin.ts
# Run Next.js + Socket.io together
bun run dev:all
```

### Verification Commands

```bash
bunx tsc --noEmit     # TypeScript check
bun run lint          # ESLint
bun test              # Unit + MongoDB in-memory integration tests
bun run build         # Production Next.js build
```
