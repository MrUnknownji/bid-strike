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
In a naive auction implementation, reading `auction.currentPrice` and then mutating `Auction` and `Bid` rows in separate calls allows concurrent requests to interleave, leaving multiple `isWinning` rows, wrong winners, or orphaned bids on write failure.

BidStrike solves this in `lib/services/bidEngine.ts` with a single ACID write model:
- `requireMongoTransactions()` verifies that MongoDB supports multi-document ACID transactions (Replica Set / Atlas / `MongoMemoryReplSet`). Standalone or transiently unreachable topologies fail closed with `503 Service Unavailable` rather than falling back to a weaker write path; transient `hello` probe errors are never cached as unsupported.
- Every bid and Buy Now executes inside a MongoDB multi-document transaction (`session.withTransaction`) with `readConcern: 'snapshot'`, `writeConcern: 'majority'`, and transient-error retries, mutating `Auction` (`currentPrice`, `winner`, `totalBids`, `endTime`, `bidRevision`, `activeProxy`), demoting prior `Bid.isWinning` rows, and inserting new `Bid` ledger rows atomically.
- Buy Now enforces `buyNowPrice >= reservePrice` on both listing creation (`POST /api/auctions`) and execution (`lib/services/bidEngine.ts`).
- Competing requests that lose a write conflict or fail validation receive `409 Conflict` with `{ currentPrice, minimumBid }` so the UI refreshes cleanly.

### 2. Proxy Auto-Bidding & Privacy Isolation
- `Auction.activeProxy` and `Bid.maxAutoBidAmount` are stored server-side only and stripped from all public API responses.
- Only the current winning bidder's active ceiling (`activeProxy`, with safe fallback to the current winning `Bid` on pre-migration lots) can defend; self-rebids update or clear `activeProxy` cleanly without resurrecting older defeated `Bid` ceilings.
- Exact ties (`rivalMax === amount`) favor the earlier proxy bidder at `amount`.
- `GET /api/bids/auction/[auctionId]` explicitly selects only public fields (`auction bidder amount isAutoBid timestamp isWinning createdAt`), never returning `maxAutoBidAmount` or `ipAddress`.

### 3. Serverless-Safe Atomic Auction Lifecycle Transitions
`lib/services/auction-updater.ts` handles `scheduled -> active` and `active -> sold | ended` transitions inside a MongoDB ACID transaction (re-verifying `status === 'active'`, `endTime <= now`, authoritative `bidRevision`, and `winner` at commit time, and clearing `winner` whenever reserve is unmet or no valid bids exist so anti-sniping extensions cannot be prematurely settled). Standalone/unknown topologies fail closed without mutating auction state. It runs both:
- On a 60-second interval inside `server/socket.ts`, and
- Throttled (15-second window) inside serverless API and SSR entry points so Vercel deployments never display stale "active" lots after `endTime` passes.

### 4. Security, Authorization & Crash-Resilient Payment Boundaries
- **JWT Separation**: Access tokens (`15m`, `tokenType: 'access'`) and refresh tokens (`7d`, `tokenType: 'refresh'`) cannot be substituted for one another. Production requires `JWT_SECRET` (min 16 chars).
- **Live User State**: `getAuthenticatedUser` and `requireAdmin` load the user document from MongoDB to enforce bans (`isBanned`), deactivation (`isActive`), and current `role`.
- **Atomic Seller Edits/Deletes**: `PUT` and `DELETE /api/auctions/[id]` guard mutations atomically against simultaneous first bids (`totalBids: 0`).
- **WebSocket Spoofing Prevention**: `server/socket.ts` ignores client-emitted `new-bid` events and only broadcasts messages received on `POST /internal/broadcast` with a valid HMAC-SHA256 `x-bidstrike-signature`.
- **Crash-Resilient Payment Safety (`lib/services/checkoutService.ts`)**:
  - Enforces `auction.status === 'sold'`, satisfied reserve, and winner-only ownership, and requires MongoDB ACID transactions (`503` fail-closed otherwise).
  - Fails closed (`503`) in production when Stripe is unconfigured unless `ALLOW_SANDBOX_PAYMENTS=true` is explicitly set; blocks live Stripe keys unless `ALLOW_LIVE_STRIPE=true`.
  - Sandbox checkout commits `Auction.settlementStatus = 'paid'` and `Transaction.create` in a single ACID transaction.
  - Stripe checkout acquires a recoverable timed lease with a durable generation idempotency key (`stripe_checkout:<auctionId>:<buyerId>:g<gen>`) so crashes after claim or after Stripe session creation recover cleanly on lease expiry without duplicate charges or permanent `409` locks. Bound retries inspect the live Stripe session and only advance the generation when verified `status === 'expired'` and unpaid; ambiguous Stripe retrieval errors fail closed (`503`).
  - `GET /api/payments/verify` strictly requires `stripeSession.status === 'complete' && stripeSession.payment_status === 'paid'`, bound `settlementSessionId` (with safe fallback for legacy pre-migration records), and matching metadata, currency, and amount before finalizing in an ACID transaction.

### 5. SEO & Indexing Architecture
- Public pages (`/`, `/auctions`, `/auctions/[id]`, `/faq`, `/contact`, `/terms`, `/privacy`) are server-rendered with semantic headings, canonical URLs, OpenGraph metadata, and factual JSON-LD (`Organization`, `WebSite`, `Product`/`Offer`, `FAQPage`).
- Private and user-scoped routes (`/dashboard/*`, `/admin/*`, `/profile`, `/checkout/*`, `/users/*`, `/login`, `/register`, `/auctions/create`, `/auctions/*/edit`, `/api/*`) carry HTTP `X-Robots-Tag: noindex, nofollow` headers (`next.config.ts`), page-level `robots: { index: false, follow: false }` metadata, and `disallow` rules in `app/robots.ts`.
