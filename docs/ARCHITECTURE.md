# BidStrike Architecture

## High-Level System Overview

```text
Browser (Next.js App Router + React Query)
   │
   ├── SSR / Public Routes (/, /auctions, /auctions/[id], /faq)
   │       └── Direct MongoDB read via lib/services/publicCatalog.ts
   │
   ├── Authenticated API Routes (/api/auth/*, /api/bids, /api/auctions/*, /api/payments/*, /api/admin/*)
   │       ├── Zod validation + sliding-window rate limits (lib/utils/security.ts)
   │       ├── DB-verified auth & RBAC (lib/middleware/auth.ts)
   │       ├── Atomic Bidding Engine (lib/services/bidEngine.ts)
   │       ├── Serverless-safe Auction Status Sync (lib/services/auction-updater.ts)
   │       └── MongoDB via Mongoose connection pool (lib/db/database.ts)
   │
   └── Realtime Sync (hooks/useSocket.ts)
           ├── Primary: Socket.io server (server/socket.ts)
           │      └── Receives HMAC-SHA256 signed broadcasts from POST /api/bids
           └── Fallback: 5-second HTTP polling when WebSocket host is unavailable or disconnected
```

## Key Architectural Decisions

### 1. Server-Authoritative Concurrency in Bidding
In a naive auction implementation, reading `auction.currentPrice` and then calling `findByIdAndUpdate` allows two concurrent requests to pass validation and corrupt the lot price or create multiple winning bids.

BidStrike solves this in `lib/services/bidEngine.ts`:
- Every bid executes an atomic `Auction.findOneAndUpdate` whose filter includes:
  - `status: 'active'`
  - `endTime: { $gt: now }`
  - `seller: { $ne: bidderId }`
  - Price guard: either `{ totalBids: 0, startingPrice: { $lte: amount } }` or `{ totalBids: { $gt: 0 }, currentPrice: { $lte: amount - bidIncrement } }`.
- If a concurrent bid wins the write first, the losing request gets `null` from `findOneAndUpdate`, re-reads the fresh price, and returns `409 Conflict` with `{ currentPrice, minimumBid }` so the UI updates cleanly.

### 2. Proxy Auto-Bidding & Privacy Isolation
- `Bid.maxAutoBidAmount` is stored server-side only.
- When a competing bid arrives, `bidEngine.ts` compares the incoming bidder's max ceiling against the highest existing rival ceiling and resolves the counter-bid atomically in minimum increments (ties favor the earlier proxy bidder).
- `GET /api/bids/auction/[auctionId]` explicitly selects only public fields (`auction bidder amount isAutoBid timestamp isWinning createdAt`), never returning `maxAutoBidAmount` or `ipAddress`.

### 3. Serverless-Safe Auction Lifecycle Transitions
`lib/services/auction-updater.ts` handles `scheduled -> active` and `active -> sold | ended` transitions (setting `winner`, incrementing `User.totalAuctionsWon`, and triggering notifications). It runs both:
- On a 60-second interval inside `server/socket.ts`, and
- Throttled (15-second window) inside serverless API and SSR entry points so Vercel deployments never display stale "active" lots after `endTime` passes.

### 4. Security & Authorization Boundaries
- **JWT Separation**: Access tokens (`15m`, `tokenType: 'access'`) and refresh tokens (`7d`, `tokenType: 'refresh'`) cannot be substituted for one another. Production requires `JWT_SECRET` (min 16 chars).
- **Live User State**: `getAuthenticatedUser` and `requireAdmin` load the user document from MongoDB to enforce bans (`isBanned`), deactivation (`isActive`), and current `role`.
- **WebSocket Spoofing Prevention**: `server/socket.ts` ignores client-emitted `new-bid` events and only broadcasts messages received on `POST /internal/broadcast` with a valid HMAC-SHA256 `x-bidstrike-signature`.
- **Payment Safety**: `POST /api/payments` enforces winner-only ownership, blocks duplicate completed `Transaction` records, derives redirect URLs safely from configured app origin, and blocks live Stripe keys unless `ALLOW_LIVE_STRIPE=true`.

### 5. SEO & Indexing Architecture
- Public pages (`/`, `/auctions`, `/auctions/[id]`, `/faq`, `/contact`, `/terms`, `/privacy`) are server-rendered with semantic headings, canonical URLs, OpenGraph metadata, and factual JSON-LD (`Organization`, `WebSite`, `Product`/`Offer`, `FAQPage`).
- Private and user-scoped routes (`/dashboard/*`, `/admin/*`, `/profile`, `/checkout/*`, `/users/*`, `/login`, `/register`, `/auctions/create`, `/auctions/*/edit`, `/api/*`) carry HTTP `X-Robots-Tag: noindex, nofollow` headers (`next.config.ts`), page-level `robots: { index: false, follow: false }` metadata, and `disallow` rules in `app/robots.ts`.
