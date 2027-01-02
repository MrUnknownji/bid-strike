# BidStrike API Reference

All protected endpoints accept either an `Authorization: Bearer <accessToken>` header or the `bidstrike_access_token` HttpOnly cookie.

## Authentication
| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `POST` | `/api/auth/register` | Public | Register a new account (Zod validated, rate limited). Sets HttpOnly auth cookies. |
| `POST` | `/api/auth/login` | Public | Authenticate with email/password (rate limited). Sets HttpOnly auth cookies. |
| `POST` | `/api/auth/refresh` | Refresh Cookie/Token | Rotates access and refresh tokens after checking active/non-banned status. |
| `GET` | `/api/auth/me` | User | Returns current user profile and stats. |
| `POST` | `/api/auth/logout` | Public | Clears HttpOnly authentication cookies. |

## Auctions & Discovery
| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/auctions` | Public | Paginated, filtered auction search (`status`, `category`, `subcategory`, `search`, `minPrice`, `maxPrice`, `condition`, `sort`, `page`, `limit`). |
| `POST` | `/api/auctions` | User | Create a new auction lot (Zod validated, supports `reservePrice`, `buyNowPrice`, `autoExtend`, `thumbnailIndex`). |
| `GET` | `/api/auctions/[id]` | Public | Fetch lot detail (increments `viewCount`, redacts `reservePrice` to `hasReserve` + `reserveMet`). |
| `PUT` | `/api/auctions/[id]` | Owner/Admin | Edit scheduled auction (>30m before start). |
| `DELETE` | `/api/auctions/[id]` | Owner/Admin | Delete auction (blocked if active with bids or already sold). |
| `GET` | `/api/auctions/my` | User | List seller's own auctions + total count. |
| `GET` | `/api/auctions/won` | User | List auctions won by the signed-in user with settlement status. |

## Bidding
| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `POST` | `/api/bids` | User | Place atomic bid, set proxy `maxAutoBidAmount`, or execute `buyNow: true`. Returns `409` on race conflicts. |
| `GET` | `/api/bids` | User | List the signed-in user's recent bids. |
| `GET` | `/api/bids/auction/[auctionId]` | Public | Public bid history (strictly excludes `maxAutoBidAmount` and `ipAddress`). |

## Payments & Settlement (Test / Sandbox Safe)
| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/payments?auctionId=...` | User | Check configured payment mode (`test`, `sandbox`, or `live`) and existing transaction. |
| `POST` | `/api/payments` | Winner | Create idempotent Stripe Test Checkout session or sandbox settlement. |
| `GET` | `/api/payments/verify` | Buyer | Server-side verification of Stripe or sandbox settlement session. |

## User, Watchlist, Reviews & Notifications
| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` / `PUT` | `/api/users` | User | Read or update own profile. |
| `GET` | `/api/users/[id]` | Public | Public seller/bidder profile stats. |
| `GET` / `POST` | `/api/user/like` | User | List or toggle saved/liked lots. |
| `GET` / `POST` | `/api/user/watchlist` | User | List or toggle watchlisted lots (keeps `Auction.watchCount` synced). |
| `GET` | `/api/user/status?auctionId=...` | Optional | Check liked/watching state for current user. |
| `GET` / `POST` | `/api/reviews` | Public / Counterparty | Read user reviews; submit verified buyer/seller counterparty review on completed lots. |
| `GET` / `PUT` | `/api/notifications` | User | Fetch notifications and unread count; mark all read. |
| `PUT` | `/api/notifications/[id]/read` | User | Mark one notification read. |
| `POST` | `/api/feedback` | Public | Submit contact/category feedback (rate limited). |

## Admin Endpoints
All `/api/admin/*` and category mutation endpoints require live DB-verified `role === 'admin'`.
- `GET /api/admin` — Platform counts and recent activity.
- `GET` / `PUT /api/admin/users` — Collated range-indexed user search, ban/unban, role toggle (blocks self-ban/demotion).
- `GET` / `PUT` / `DELETE /api/admin/auctions` — Moderation, featuring, cancellation, deletion.
- `GET` / `PUT` / `POST /api/admin/settings` — Masked service config (Stripe, Resend) and connection tests.
- `POST /api/categories` / `POST /api/categories/seed` — Category creation and initial seeding.
