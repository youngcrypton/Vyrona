# Vyrona — API, Database & Realtime Contract (`v1.1.5`)

> **Scope:** Vyrona (`xyz.vyrona.app`) — Supabase PostgreSQL + Cloudflare Worker (`apps/api`) + Cloudflare Pages (`apps/web`) + Expo Native Android (`apps/mobile`).  
> **Address Invariant:** All Solana base58 addresses (`wallet_address`, `token_address`, `pool_address`, `sgt_mint`) are stored and compared **case-sensitively**. Never call `.toLowerCase()` on Solana addresses.

---

## 1. Supabase PostgreSQL Schema & Migrations

Applied sequentially via `supabase/migrations/`:
1. `0001_vyrona_mvp.sql` — Core tables (`users`, `siws_nonces`, `rooms`, `room_members`, `messages`, `alpha_calls`, `price_alerts`, `moderation_reports_blocks`), RLS policies, `public_profiles` view (`security_invoker = true`), and seeded channels.
2. `0002_profile_bio_and_room_avatar.sql` — `users.bio`, `rooms.avatar_url`, updated `public_profiles`.
3. `0003_messaging_powerups.sql` — Message edits (`edited_at`), forwarding (`forwarded_from`), scheduled dispatch (`scheduled_for`, `dispatched_at`), privacy controls (`read_receipts_enabled`, `last_seen_enabled`, `last_seen_at`), and `room_reads`.
4. `0004_communities_polls_topics.sql` — Room visibility (`public`/`private`), `invite_code`, `announcements_only`, member `permissions`/`muted_until`/`is_banned`, `room_topics`, `polls`, and `poll_votes`.
5. `0005_bot_ecosystem.sql` — `bots`, `room_bots`, `messages.bot_id`, `'bot'`/`'poll'` message kinds, and built-in `@vyronaintelbot`.
6. `0006_media_voice_files.sql` — Private `vyrona-media` Storage bucket (`public = false`, `5 MB` cap, strict MIME allowlist, zero client Storage policies) and `'voice'`/`'file'` message kinds.
7. `0007_unique_names_and_clean_rooms.sql` — Case-insensitive unique partial index `idx_users_display_name_unique_ci` on `public.users (LOWER(TRIM(display_name)))`, clean seeded channel titles (`Solana Pulse`, `RWA & xStocks`, `Seeker Verified Alpha`), and slim unpinned welcome messages.

### Row-Level Security (RLS) Summary

All tables enable RLS. The mobile client uses the Supabase `anon` key + Vyrona session JWT (HS256 signed by `apps/api` with claims `{ sub: wallet_address, has_sgt: boolean, role: 'authenticated' }`). Privileged writes go through `apps/api` using `SUPABASE_SERVICE_ROLE_KEY`.

| Table / Bucket | `SELECT` Policy | Write Policy |
| :--- | :--- | :--- |
| **`siws_nonces` / `bots`** | Service-role only (no `anon`/`authenticated` policies; protects nonces, `token_hash`, `webhook_secret`). | `service_role` only. |
| **`users`** | Self read (`wallet_address = auth.jwt() ->> 'sub'`); public profiles exposed via `public_profiles` (`security_invoker = true`) and `apps/api`. | `apps/api` only (`has_sgt`, `sgt_mint`, `skr_domain` cannot be self-modified by clients). |
| **`rooms`** | Public channels/groups readable by `anon` & `authenticated`; private rooms & DMs readable only by non-banned `room_members`. | `apps/api` (checks auth, owner/admin permissions, and SGT gate). |
| **`room_members`** | `wallet_address = auth.jwt() ->> 'sub'` (non-recursive policy). | `apps/api`. |
| **`messages`** | Readable if parent room is readable, `deleted_at IS NULL`, dispatched (or own scheduled), and sender not blocked by viewer. | `apps/api` (enforces SGT gate, auto-unfurl, bot dispatch, Realtime fan-out). |
| **`alpha_calls`** | Readable wherever parent room is readable. | Immutable to clients; created and ROI-updated exclusively by `apps/api`. |
| **`price_alerts` / `moderation_reports_blocks`** | Owner-only (`auth.jwt() ->> 'sub'`). | Owner-only / `apps/api`. |
| **`storage.buckets` (`vyrona-media`)** | Private (`public = false`); zero client policies. | Authorized per room via `apps/api` signed upload & 1-hour signed read URLs. |

---

## 2. Cloudflare Worker (`apps/api`) REST Contract

- **Production Base URL:** `https://vyrona-web.pages.dev` *(routed via Cloudflare Pages `VYRONA_API` Service Binding to `vyrona-api`)*.
- **Auth Header (protected routes):** `Authorization: Bearer <vyrona_jwt>`
- **Standard Error Envelope:**
  ```json
  { "error": { "code": "SGT_REQUIRED", "message": "Seeker Genesis Token required to post in this room." } }
  ```

### Auth, Identity, User Search & Account Lifecycle (`routes/auth.ts`)

| Method & Path | Auth | Purpose |
| :--- | :---: | :--- |
| `GET /health` | None | Worker liveness & active Solana cluster (`solana:devnet`). |
| `POST /api/auth/siws/nonce` | None | Generates a single-use SIWS challenge nonce stored in `siws_nonces`. |
| `POST /api/auth/siws/verify` | None | Atomically consumes nonce, verifies Ed25519 SIWS signature, checks mainnet SGT & `.skr`, and issues HS256 Vyrona JWT. |
| `GET /api/identity/:wallet` | Optional | Public profile, `.skr` domain, server-verified SGT status, effective last-seen, and recent Alpha Calls. |
| `GET /api/users/search?q=<query>` | JWT | Searches users by `display_name`, `.skr` domain, or exact case-sensitive `wallet_address` (excludes self & mutually blocked accounts, max 10). |
| `PATCH /api/account/profile` | JWT | Updates unique case-insensitive `displayName` (`409 DISPLAY_NAME_TAKEN` on collision), `bio`, `avatarUrl`, `pnlOptIn`, `readReceiptsEnabled`, `lastSeenEnabled`, and `fcmToken`. |
| `POST /api/account/heartbeat` | JWT | Updates `users.last_seen_at`. |
| `DELETE /api/account` | JWT | Requires `{ "confirm": "DELETE_MY_DATA" }`; deletes private media objects, alerts, moderation rows, memberships, profile, and scrubs authored messages. |

### Rooms, Messages, Polls, Bots, Media, Calls, Tips, Alerts & Moderation

| Method & Path | Auth | Purpose |
| :--- | :---: | :--- |
| `GET /api/rooms` | Optional | Lists public channels plus authenticated user's groups and DMs (resolving peer display names, avatars, and last-seen). |
| `GET /api/rooms/discover?q=&kind=` | Optional | Discovers public channels and groups with member counts. |
| `POST /api/rooms` | JWT | Creates a public or private channel or group room (strips leading `#`, generates 12-char `invite_code`, optional SGT gate). |
| `PATCH /api/rooms/:roomId` | JWT | Owner/admin room settings (title, description, avatar, visibility, announcements-only). |
| `POST /api/rooms/dm` | JWT | Opens or retrieves deterministic 1:1 DM room (`dm:<walletA>:<walletB>`). |
| `POST /api/rooms/:roomId/join` · `POST /api/rooms/join/:inviteCode` | JWT | Joins public room or invite-link room (enforces bans and SGT gate). |
| `POST /api/rooms/:roomId/invite/rotate` | JWT | Owner/admin rotates `invite_code`, revoking prior links. |
| `GET /api/rooms/:roomId/members` · `PATCH /api/rooms/:roomId/members/:targetWallet` | Optional / JWT | Lists members; owner/admin promotes, restricts posting, mutes, kicks, or bans members. |
| `GET / POST / DELETE /api/rooms/:roomId/topics` | Optional / JWT | Lists, creates, or removes room discussion topics. |
| `GET /api/rooms/:roomId/shared` | Optional | Shared photos, private voice/file attachments, HTTPS links, and token cards. |
| `GET /api/rooms/:roomId/messages?q=&topicId=` | Optional | Fetches messages (with search, topic filter, poll state, read cursors, and 1-hour signed read URLs for private media). |
| `POST /api/rooms/:roomId/messages` | JWT | Posts text, unfurled token card, image, voice/file attachment, or scheduled message (`1m–30d`); triggers `@vyronaintelbot` globally on `/` commands. |
| `PATCH / DELETE /api/rooms/:roomId/messages/:messageId` | JWT | Edits own text message or soft-deletes own/moderated message. |
| `POST /api/rooms/:roomId/messages/:messageId/reactions` | JWT | Toggles reaction on a message. |
| `POST /api/rooms/:roomId/messages/:messageId/pin` | JWT | Pins or unpins a message. |
| `POST /api/rooms/:roomId/messages/:messageId/forward` | JWT | Forwards message into another authorized room with attribution. |
| `GET /api/rooms/:roomId/scheduled` · `DELETE /api/rooms/:roomId/scheduled/:messageId` | JWT | Lists or cancels caller's pending scheduled messages. |
| `POST /api/rooms/:roomId/read` | JWT | Updates read receipt cursor (`room_reads`). |
| `POST /api/rooms/:roomId/polls` · `POST /api/polls/:pollId/vote` | JWT | Creates polls/quizzes and records votes. |
| `GET / POST / PATCH / DELETE /api/bots` · `/api/rooms/:roomId/bots` | JWT | Manages custom developer bots and room bot bindings. |
| `POST /api/bots/callback` · `POST /api/bot-api/sendMessage` | JWT / Bot Token | Executes interactive inline button callbacks and third-party bot sends (HMAC-SHA256 `X-Vyrona-Bot-Signature`). |
| `POST /api/media/upload-url` | JWT | Issues signed Supabase Storage upload URL (`<= 60s` / `2 MB` voice, `<= 5 MB` allowlisted files; blocks executables). |
| `GET / POST /api/alpha-calls` | Optional / JWT | Lists or creates Ed25519-verified Alpha Calls with locked CoinGecko entry price & optional Devnet Memo tx. |
| `POST /api/tips/confirm` | JWT | Verifies Devnet SOL tip signature on Solana Devnet RPC and posts tip card. |
| `GET / POST / DELETE /api/alerts` | JWT | Manages user price & liquidity-drop alerts. |
| `GET /api/moderation/blocks` · `POST /api/moderation/report` · `POST / DELETE /api/moderation/block` | JWT | Mandatory UGC reporting and blocking controls. |
| `POST /api/internal/tick` · `POST /api/internal/seed` | Internal Secret | Protected by `x-internal-secret` (`INTERNAL_TICK_SECRET`): batched ROI/alert ticks, scheduled dispatch, cache pre-warm, and idempotent channel seeding. |

### Explicit `/api/cg/*` CoinGecko Analyst Proxy Allowlist (`routes/cg.ts`)

> **Enforcement:** `@coingecko/coingecko-typescript` (`environment: 'pro'`, `maxRetries: 2`) runs **exclusively** inside `apps/api`. Every response includes an `attribution` object for clickable Brand Kit rendering.

| Worker Route | Upstream CoinGecko Analyst Endpoint(s) | Cache TTL | Enforced Guardrails |
| :--- | :--- | :---: | :--- |
| `GET /api/cg/quota` *(Internal Secret)* | `GET /key` | `60s` | Protected by `x-internal-secret`; strips API key and exposes quota telemetry only. |
| `GET /api/cg/skr` | `GET /onchain/networks/solana/tokens/multi/SKRbvo...ZhW3`, `.../info` | `60s` | Dedicated Seeker `SKR` ecosystem snapshot. |
| `GET /api/cg/solana/tokens/meta?addresses=...` | `GET /onchain/networks/solana/tokens/multi/{addresses}` + Metaplex fallback | `60s` / `24h` | Batch logo/metadata resolver (3-tier logo pipeline, zero-null 24h caching). |
| `GET /api/cg/solana/prices?addresses=...` | `GET /onchain/simple/networks/solana/token_price/{addresses}` | `15s` | Max `100` base58 addresses/call; exact case preserved; null USD left `null`. |
| `GET /api/cg/solana/token/:address` | `.../tokens/{address}/info`, `.../tokens/multi/{addresses}`, `.../top_holders?holders=40`, `.../trades`, `GET /coins/{id}` | `20s` / `5m` | Filters `is_nsfw`; holder buckets strictly `top_10`, `11_20`, `21_40`, `rest`; official `GT Score` + 5-pillar `gt_score_details`; attaches `Vyrona heuristic — not a CoinGecko rating`. |
| `GET /api/cg/solana/token/:address/ohlcv` | `GET /onchain/networks/solana/tokens/{address}/ohlcv/{timeframe}` | `60s` | Validated timeframes only (`day`, `hour`, `minute`). |
| `GET /api/cg/solana/pool/:address/liquidity-events` | `GET /onchain/networks/solana/pools/{address}/liquidity_events` | `60s` | Powers LP-drain warning badge on Token Intel & Alpha Calls. |
| `GET /api/cg/solana/pulse?tab=trending\|new\|radar&page=1..10` | `.../trending_pools`, `.../new_pools`, `.../pools/megafilter` | `60s` | Deduplicated per `tokenAddress`; Megafilter uses `networks=solana` & `checks=good_gt_score` (never `checks=no_honeypot`); 3-tier token logos. |
| `GET /api/cg/solana/search?q=...` | `GET /onchain/search/pools?network=solana`, batch `tokens/multi/{addresses}`, `GET /rwas/markets` | `30s` | Strips `$` prefix; filters unverified `>$50M` wash-liquidity spoofs; eliminates unrelated pool-pair bleed; returns mint-deduplicated `tokens[]` (with inline `pools[]`) + individual `markets[]` + 3-tier logos. |
| `GET /api/cg/solana/discover?mode=pools\|coins` | `GET /onchain/pools/megafilter` (`networks=solana`) or `GET /coins/markets?category=solana-ecosystem` + `GET /coins/list?include_platform=true` | `45s` / `60s` / `24h` | Strictly Solana-only discovery: DEX (`raydium`/`orca`/`meteora`/`pumpswap`), min liquidity/volume/MCap, sort, `checks=good_gt_score` (never `no_honeypot`); separates coin-level Market Cap from pool reserves. |
| `GET /api/cg/rwa/markets?page=1..5` | `GET /rwas/markets`, `GET /rwas/issuers/list` | `60s` / `24h` | Marks assets `isRwa: true` (regulated issuers exempt from mint/freeze flags). |
| `GET /api/cg/rwa/:id` | `GET /rwas/{id}` (`perps_market_data`, `sparkline`, `tokens`), `GET /rwas/{id}/tickers`, `GET /rwas/{id}/market_chart`, `GET /coins/{id}` | `60s` / `5m` | Full RWA terminal: perps metrics, tokenized issuers/chains, CEX/DEX tickers, fundamentals, regulated issuer exemption. |
| `GET /api/cg/rwa/:id/chart?days=1\|7\|30\|365` | `GET /rwas/{id}/market_chart` | `60s` | Multi-timeframe RWA price series (`1d`, `7d`, `30d`, `365d`). |
| `GET /api/cg/wallet/:address/summary` *(JWT)* | `GET /onchain/wallets/{address}/balances?networks=solana`, `.../pnl?networks=solana` | `30s` | Single-VM `networks=solana`; native SOL `11111111111111111111111111111111`; filters `<$10K` liquidity & `<$1` dust; leaves `value_usd: null` unpriced; opt-in enforced. |

#### Strictly Forbidden Enterprise Endpoints (Returns `10005` — Zero-Tolerance Regression Guard)
1. `/coins/{id}/circulating_supply_chart`
2. `/coins/{id}/circulating_supply_chart/range`
3. `/coins/{id}/total_supply_chart`
4. `/coins/{id}/total_supply_chart/range`
5. `/onchain/simple/token_price/multi`
6. `/onchain/tokens/multi`

---

## 3. Supabase Realtime Channels & Event Payloads

| Channel Topic | Event Name | Direction | Payload Shape |
| :--- | :--- | :--- | :--- |
| `room:{roomId}` | `message:new` / `message:edit` / `message:delete` | `apps/api` → clients | `{ "message": MessageDTO, "alphaCall"?: AlphaCallDTO }` / `{ "messageId": string }` |
| `room:{roomId}` | `reaction:update` / `poll:update` | `apps/api` → clients | `{ "roomId": string, "messageId": string, "reactions"\|"poll": ... }` |
| `market:ticks` | `price:tick` | `apps/api` tick → clients | `{ "ts": string, "prices": Record<string, { "usd": number \| null, "change24hPct": number \| null }> }` |
| `market:ticks` | `call:roi` | `apps/api` tick → clients | `{ "ts": string, "updates": Array<{ "callId": string, "roomId": string, "currentPriceUsd": number, "currentRoiPct": number, "lpWarning": boolean }> }` |
| `user:{walletAddress}` | `alert:triggered` | `apps/api` tick → owner | `{ "alertId": string, "roomId": string \| null, "symbol": string, "tokenAddress": string \| null, "condition": string, "thresholdValue": number, "observedValue": number, "triggeredAt": string }` |

---

## 4. Environment Variable Templates (Zero Secrets in `EXPO_PUBLIC_*`)

- **`apps/mobile/.env.example` (Public Client Config Only):** `EXPO_PUBLIC_API_URL`, `EXPO_PUBLIC_APP_IDENTITY_URI`, `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`, `EXPO_PUBLIC_SOLANA_DEVNET_RPC_URL`.
- **`apps/api/.dev.vars.example` (Worker Secrets — Local `.dev.vars` / `wrangler secret put`):** `COINGECKO_PRO_API_KEY`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_JWT_SECRET`, `SOLANA_DEVNET_RPC_URL`, `SOLANA_MAINNET_RPC_URL`, `SIWS_DOMAIN`, `INTERNAL_TICK_SECRET`.
- **`apps/web/.env.example`:** `PUBLIC_SITE_URL`, `PUBLIC_SUPPORT_EMAIL`.
