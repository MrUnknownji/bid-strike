# BidStrike Feature Matrix & Current Limits

## Implemented & Verified Features
- **Public Catalog & Discovery**: Server-rendered homepage spotlight, searchable/filterable `/auctions` catalog with status tabs, category/subcategory filtering, price range, condition, sorting, and pagination.
- **Real-Time Saleroom**: Countdown timer, live bid placement with quick-increment presets, private proxy auto-bidding, Buy Now instant settlement, anti-sniping (+2 min auto-extend), reserve met/unmet badge, WebSocket updates with automatic HTTP polling fallback.
- **Seller Workflows**: Create/edit/delete timed auctions, schedule start/end windows, image uploads (Cloudinary or direct `https://` URLs), thumbnail ordering, seller listing manager (`/dashboard/my-auctions`).
- **Bidder Workflows**: Watchlist, saved/liked lots, active bid tracker, won auctions list with settlement status, in-app outbid/win notifications, counterparty reviews on completed lots.
- **Admin Console**: Platform metrics, indexed user search, ban/unban & admin promotion safeguards, auction featuring/cancellation/deletion, Stripe & Resend configuration and test checks.
- **Checkout & Settlement**: Winner-only order settlement with shipping address capture, idempotency protection, Stripe Test Mode integration, and local Sandbox settlement when Stripe is unconfigured.

## Documented Limits (No Simulated Claims)
1. **No Live Card Processing by Default**: Live Stripe keys are rejected unless `ALLOW_LIVE_STRIPE=true` is explicitly configured in production.
2. **External WebSocket Hosting**: Vercel serverless does not run `server/socket.ts`; live push requires deploying `server/socket.ts` separately, otherwise clients automatically use 5-second live polling (never falling back to `localhost`).
3. **Optional Cloudinary Uploads**: Local file uploads require Cloudinary environment configuration; direct `https://` image URLs work without Cloudinary.
4. **In-Memory Rate Limiter**: Works per Node/Bun instance; horizontal multi-instance deployments should back rate limiting with Redis.
