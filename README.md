# Vyrona (`xyz.vyrona.app`)

**Seeker-native crypto messenger with live CoinGecko token & RWA intelligence, server-verified Seeker Genesis Token (SGT) identity, cryptographically signed alpha calls, a built-in bot ecosystem, and private voice notes and file sharing.**

Built 100% net-new from scratch during December 2026 on top of the official Solana Mobile `expo-kit-wallet` template (`xyz.vyrona.app`) for the **Long Tail: Seeker Mobile Apps with CoinGecko Data** hackathon track (Solana Mobile × CoinGecko API × Superteam).

---

## Live Deployments & Submission Links

| Artifact | Link |
|---|---|
| **Public Website & App Identity URI** | https://vyrona-web.pages.dev |
| **Privacy Policy** | https://vyrona-web.pages.dev/privacy |
| **Terms of Service** | https://vyrona-web.pages.dev/terms |
| **Android App Links (`assetlinks.json`)** | https://vyrona-web.pages.dev/.well-known/assetlinks.json |
| **HTTPS API & CoinGecko Proxy** | https://vyrona-web.pages.dev/health *(routed via Cloudflare Pages `VYRONA_API` Service Binding to `vyrona-api`)* |
| **Signed `arm64-v8a` Release APK (`v1.1.6`, `versionCode 8`)** | [Download vyrona-v1.1.6-release.apk](https://github.com/youngcrypton/Vyrona/releases/download/v1.1.6/vyrona-v1.1.6-release.apk) *(mirror: [EAS build artifact](https://expo.dev/artifacts/eas/Uug7Yp_aUC9bfp0oas9km9S04R2w79gLT-daxgTq72w.apk))* |
| **Demo Video (`2:47`, `1080p`)** | [Watch Live Demo on X](https://x.com/young_crypton/status/2132500077788721504) *(recording script: [docs/DEMO_SCRIPT.md](docs/DEMO_SCRIPT.md))* |
| **dApp Store Submission Kit** | [docs/DAPP_STORE_SUBMISSION.md](docs/DAPP_STORE_SUBMISSION.md) |
| **API & Database Contract** | [docs/API_CONTRACT.md](docs/API_CONTRACT.md) |

### Phone Screenshots (`v1.1.6` Standalone Release APK — `1080 × 1920`)

| Wallet-Native SIWS | Signed Alpha Calls | Spoof-Filtered Solana Search | Solana Discovery Filters |
|---|---|---|---|
| ![Wallet Sign-In](assets/dapp-store/screenshots/01-wallet-sign-in.png) | ![Signed Alpha Calls](assets/dapp-store/screenshots/02-signed-alpha-calls.png) | ![Solana Search](assets/dapp-store/screenshots/v115-replace-01-solana-search.png) | ![Solana Filters](assets/dapp-store/screenshots/v115-replace-02-solana-filters.png) |

*(Additional `1080 × 1920` captures — live token cards, `@vyronaintelbot` commands, Token Intel `GT Score`, CoinGecko Fundamentals & Holder Buckets, and Seeker Profile — are stored in `assets/dapp-store/screenshots/`.)*

---

## Judge Quick-Test Guide (`fakewallet-v1-release.apk`, Zero Real Funds)

All wallet signing (`signIn` SIWS, `signMessages` alpha calls), SGT verification, `.skr` domain lookups, and SOL tips default to **Solana Mainnet-Beta (`solana:mainnet`)** for full Solana dApp Store (`WAL-001`) compliance — and `fakewallet-v1-release.apk` still completes SIWS sign-in and signed alpha calls with zero real funds:

1. **Install Fake Wallet & Vyrona `v1.1.6` side-by-side** on any Android device or `arm64-v8a` emulator:
   - Fake Wallet (`v2.2.1`): https://github.com/solana-mobile/mobile-wallet-adapter/releases/download/v2.2.1/fakewallet-v1-release.apk *(or any MWA wallet / Seeker Seed Vault on Mainnet)*.
   - Vyrona `v1.1.6` (`xyz.vyrona.app`): install from the signed APK link above.
2. **Sign In via MWA SIWS:** Tap **Sign In with Solana Wallet** → select Fake Wallet → approve the single-use SIWS nonce (`vyrona-web.pages.dev`).
3. **Explore Seeded Live Channels:** Fresh installs open directly into live seeded channels — **Solana Pulse**, **RWA & xStocks**, and **Seeker Verified Alpha** (SGT posting gate enforced server-side).
4. **Inspect Pulse Search, Solana Discovery Filters & RWA Intelligence:** Open **Pulse** → check the pinned `SKR` spotlight, search `$BTC` or `$ETH` to see spoof-filtered **Tokens | Markets** views with expandable inline Solana DEX pools (`N pools ▾`), tap **Filters** to filter **Solana DEX Pools** (Raydium, Orca, Meteora, PumpSwap, Min Liquidity, Min Volume, `Good GT Score`) or **Solana Ecosystem Coins** (Market Cap / Volume), and tap **`NVDA`** or any Solana token for full multi-timeframe charts, Buy/Sell pressure, official 5-pillar `GT Score`, holder buckets, whales, and live swaps.
5. **Run `@vyronaintelbot` Anywhere:** Open any channel, group, or DM, type `/` to trigger command autocomplete, and send `/price $SOL` or `/rwa gold` to get an instant live CoinGecko card with interactive inline buttons.
6. **Test Phone-Native & Wallet Flows:** Hold the microphone icon to record and play back a private voice note, tap the QR scanner to inspect a Solana address or quick-sample token, or tap **Post Signed Alpha Call** / long-press a peer message → **Tip Devnet SOL** to verify live MWA signing end-to-end.

---

## Architecture Overview

```text
apps/mobile   (Expo / React Native, @solana/kit + @wallet-ui/react-native-kit, arm64-v8a APK)
     │  HTTPS only (usesCleartextTraffic=false, zero API keys in bundle)
     ▼
apps/web      (Cloudflare Pages: landing page, Privacy, Terms, /join/<code>, assetlinks.json,
     │         and Cloudflare Pages Functions /api/* + /health via VYRONA_API Service Binding)
     ▼
apps/api      (Cloudflare Worker + Hono + @coingecko/coingecko-typescript Analyst Plan)
     ├── CoinGecko Pro/Analyst API (server-side x-cg-pro-api-key + Cloudflare Cache API)
     ├── Solana Mainnet RPC (read-only: SGT Token-2022, .skr domains, Metaplex token logo fallback)
     ├── Solana Devnet RPC (tx verification for Devnet SOL tips & Memo proofs)
     └── Supabase PostgreSQL + RLS + Realtime + Private `vyrona-media` Storage Bucket
packages/shared (Shared TypeScript contracts)
```

---

## How CoinGecko API Is Used

- **Backend-Only Analyst SDK:** `@coingecko/coingecko-typescript` runs strictly inside `apps/api` (`environment: 'pro'`, built-in `maxRetries: 2`, zero manual retry loops). `COINGECKO_PRO_API_KEY` is stored exclusively as a Cloudflare Worker secret and injected server-side as `x-cg-pro-api-key`. Zero keys are bundled in `apps/mobile` or the APK.
- **Zero Enterprise-Only Endpoints:** Strictly avoids all 6 Enterprise-only (`10005`) endpoints (`/coins/{id}/circulating_supply_chart*`, `/coins/{id}/total_supply_chart*`, `/onchain/simple/token_price/multi`, `/onchain/tokens/multi`).
- **3-Tier Permanent Token Logo Pipeline:**
  1. **Tier 1 (CoinGecko CDN Batch Enrichment):** Rejects Cloudflare-gated `assets.geckoterminal.com` 403 proxy URLs and batch-enriches pools missing `image_url` via `cg.onchain.networks.tokens.multi.getAddresses(..., { network: 'solana' })` (up to 30 mints per credit) to pull reliable `coin-images.coingecko.com` logos.
  2. **Tier 2 (Fast IPFS Rewriting + Mainnet On-Chain Fallback):** Rewrites deprecated/429 IPFS gateways (`ipfs://`, `ipfs.io`, `nftstorage.link`, `gateway.pinata.cloud`, `cf-ipfs.com`) to fast gateways (`pump.mypinata.cloud` / `ipfs.filebase.io`) and resolves any remaining missing Solana logos from Solana mainnet Metaplex / Token-2022 metadata accounts via batched `getMultipleAccounts` (with RPC `429` fallback; zero competing market-data APIs).
  3. **Tier 3 (Zero-Null Edge Caching):** Only non-null validated HTTPS logo URLs are cached for 24 hours in Cloudflare Cache API so transient upstream errors never poison the cache.
- **Spoof-Filtered Solana Search & Dual-Mode Solana Discovery:**
  - `GET /api/cg/solana/search` strips leading `$` prefixes (`$BTC`, `$ETH`, `$SOL`), filters unverified copycat wash-liquidity pools (`>$50M` liquidity with no CoinGecko listing or `gt_verified`), eliminates unrelated pool-pair bleed, and returns both mint-deduplicated **`Tokens`** (with expandable inline Solana DEX `pools[]`, `Verified` & `Wrapped` badges) and individual **`Markets`** pools.
  - `GET /api/cg/solana/discover` powers two strictly Solana-focused discovery modes: **Solana DEX Pools** (`/onchain/pools/megafilter` with `networks=solana`, DEX filter for `raydium`/`orca`/`meteora`/`pumpswap`, min liquidity/volume, sort, and `checks=good_gt_score`) and **Solana Ecosystem Coins** (`/coins/markets?category=solana-ecosystem` paired with 24h-cached `/coins/list?include_platform=true` Solana mint mapping, keeping coin-level Market Cap distinct from DEX pool reserves).
- **Rich RWA & Token Fundamentals Endpoints:**
  - `/rwas/markets` + `/rwas/issuers/list` (24h cached issuers) for paginated RWA markets (`GET /api/cg/rwa/markets`).
  - `/rwas/{id}` (`perps_market_data: true`, `sparkline: true`, `tokens: true`), `/rwas/{id}/tickers`, `/rwas/{id}/market_chart` (`GET /api/cg/rwa/:id/chart?days=1|7|30|365`), and 5-minute-cached `/coins/{id}` fundamentals powering full RWA and Solana token terminals.
- **Batched Live Ticks & Edge Pre-Warming:** A Cloudflare Worker cron (`*/2 * * * *` and protected `POST /api/internal/tick`) batches active Alpha Call and Price Alert mints (up to `100` addresses per call) via `/onchain/simple/networks/solana/token_price/{addresses}`, updates live ROI %, checks LP drain events (`/liquidity_events`), dispatches due scheduled messages, pre-warms Pulse/RWA/SKR edge caches, and broadcasts updates via Supabase Realtime.
- **Solana-Specific Data Handling:**
  - Uses network ID `solana` and preserves case-sensitive Solana base58 addresses verbatim (never `.toLowerCase()`).
  - Handles native SOL (`11111111111111111111111111111111`) and WSOL (`So11111111111111111111111111111111111111112`).
  - Queries Solana holder distribution with exact keys `top_10`, `11_20`, `21_40`, `rest` (`/top_holders` max `40`).
  - Uses `checks=good_gt_score` on Solana Megafilter (never `checks=no_honeypot`).
  - Exempts regulated RWA / tokenized stock issuers from `mint_authority` and `freeze_authority` risk flags.
  - Filters `is_nsfw`, leaves `value_usd: null` unpriced, and filters `<$10K` liquidity and `<$1` dust from opt-in Solana Wallet PnL totals (`networks=solana` only).
- **Attribution & Heuristic Disclaimers:** Every screen and card displaying market or on-chain data renders a clickable official CoinGecko or GeckoTerminal Brand Kit Combination Mark (`>= 120px` in both Night and Day themes). Any app-computed safety badge is explicitly labeled **`Vyrona heuristic — not a CoinGecko rating`**.

---

## How Solana Mobile Is Used

- **Native Kit-First Architecture:** Built from the official `expo-kit-wallet` template (`@solana/kit` + `@wallet-ui/react-native-kit` + MWA `>= 3.0.2`, `react-native-quick-crypto` + `react-native-nitro-modules` polyfill loaded first in `index.js`). Zero legacy `@solana/web3.js` v1 imports and zero web/WebView wrappers.
- **Mobile Wallet Adapter (MWA) Flows:**
  - **SIWS Login (`signIn`):** Single-use server nonce, Base64-normalized Ed25519 signature verification via `@solana/wallet-standard-util`, reading `result.account.address` directly from the resolved promise.
  - **Cryptographically Signed Alpha Calls (`signMessages` + optional Devnet Memo `sendTransactions`):** Encodes UTF-8 payloads with `new TextEncoder().encode(...)`, verifies Ed25519 signatures server-side, and locks the live CoinGecko entry snapshot immutably in PostgreSQL.
  - **1-Tap Devnet SOL Tips (`signAndSendTransactions`):** Recovers safely from `session-closed` by verifying recent fee-payer signatures on-chain before reporting failure (never auto-retries blindly) and treats `cancelled` as silent dismissal.
- **Server-Verified Seeker Identity & Search-by-Name DMs:**
  - Verifies **Seeker Genesis Token (SGT)** (`GT22s89nU4iWFkNXj1Bw6uYhJJWDRPpShHt4Bk8f99Te`, Token-2022) strictly server-side against Solana mainnet with seen-mint replay protection (`sgt_mint` unique constraint) — never trusts client-supplied flags.
  - Resolves mainnet `.skr` primary domains server-side and pins a live `SKR` ecosystem spotlight card in Pulse and Profile.
  - Enforces case-insensitive unique display names (`idx_users_display_name_unique_ci` + `409 DISPLAY_NAME_TAKEN`) and powers `GET /api/users/search` so users can start 1:1 DMs by searching display names, `.skr` domains, or Solana wallet addresses.
- **Phone-Native Capabilities:**
  - **Camera QR / Solana Address Scanner:** Live `expo-camera` scanner with 1-tap `Paste CA / Quick Sample Tokens` fallback for emulators, dropping live CoinGecko cards directly into chat.
  - **Hold-to-Record Voice Messages (`<= 60s`):** Native `expo-audio` `.m4a` AAC capture with slide-left-to-cancel, deterministic waveform playback, single-active-player coordination, and private signed-URL delivery.
  - **Android Price/Liquidity Push Alerts:** Local Android notifications via `expo-notifications` triggered from live Supabase Realtime alert events, deep-linking straight into the token or room.

---

## Vyrona Bot Ecosystem & Developer API Quickstart

### Built-In `@vyronaintelbot` (Globally Active in Every Room)
`@vyronaintelbot` is active by default across **every channel, group, and 1:1 DM** (including **Solana Pulse**, **RWA & xStocks**, and **Seeker Verified Alpha**), with automatic `/` command autocomplete right above the composer:

| Command | Action |
|---|---|
| `/price <symbol_or_ca>` | Live CoinGecko token card + interactive inline buttons (**Refresh Price**, **Open Token Intel**, **Set Alert**) |
| `/chart <symbol_or_ca>` | Live 7-day sparkline card + **Open Full Chart** button |
| `/holders <symbol_or_ca>` | Solana holder buckets (`top_10`, `11_20`, `21_40`, `rest`) + authority check + CoinGecko attribution |
| `/rwa <query>` | Search live RWA / tokenized stock markets |
| `/alert <symbol_or_ca> <target_price>` | Create a live price alert for your wallet |
| `/poll <question> \| <opt1> \| <opt2>` | Launch an interactive poll directly in the room |
| `/help` | Show active room bot commands with quick-run buttons |

### Third-Party Developer Bot API
1. Create a bot in-app (**Profile → Bots & Developer API → Create Bot**) to receive a one-time Bearer token (stored server-side as a SHA-256 hash only) and optional HTTPS-only webhook URL (SSRF-protected against `localhost` and private IP ranges).
2. Add the bot to your channel or group and post messages with up to `3 × 3` interactive inline buttons:

```bash
curl -X POST https://vyrona-web.pages.dev/api/bot-api/sendMessage \
  -H "Authorization: Bearer YOUR_BOT_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "roomId": "TARGET_ROOM_UUID",
    "body": "SOL liquidity watch triggered.",
    "buttons": [
      [
        { "label": "Inspect SOL", "action": "open_token", "data": "So11111111111111111111111111111111111111112" },
        { "label": "Acknowledge", "action": "callback", "data": "ack:sol" }
      ]
    ]
  }'
```

3. When users run slash commands or tap `callback` buttons on your bot's messages, Vyrona signs the webhook JSON payload using HMAC-SHA256 in the **`X-Vyrona-Bot-Signature`** header (`hex` digest computed with your bot's `webhookSecret`).

---

## Security, Non-Custodial Notice & Store Compliance

- **Honest Encryption Disclosure:** In the MVP release, all traffic is encrypted in transit over HTTPS/TLS (`android:usesCleartextTraffic="false"`) and stored encrypted at rest in Supabase PostgreSQL with Row-Level Security (RLS). End-to-end encrypted 1:1 DMs are planned for Stage 2 (the schema already preserves the nullable `messages.encryption_version` seam) and are **not** claimed in the MVP.
- **Non-Custodial & Informational Disclaimer:** Vyrona is strictly non-custodial and never generates, stores, or accesses private keys or seed phrases — every signature and transaction executes inside the user's external Solana Mobile wallet via MWA. All CoinGecko/GeckoTerminal market metrics, wallet summaries, and Vyrona heuristics are provided strictly for informational purposes and are not financial, investment, or legal advice.
- **Private Media Storage:** Voice messages (`<= 60s`, `<= 2 MB`) and shared files (PDF, JPEG, PNG, WebP, TXT, CSV up to `5 MB`; executables `.apk`, `.exe`, `.js`, `.html`, `.svg` blocked) live in the private `vyrona-media` Storage bucket with zero client Storage policies. Every upload and 1-hour signed read link is authorized per room by `vyrona-api`.
- **Mandatory UGC & Account Controls:** In-app **Report & Block** on any message or user, live HTTPS Privacy Policy & Terms of Service, and one-tap **Profile → Delete Account & Off-Chain Data** (which permanently deletes private Storage objects under `${wallet}/voice` and `${wallet}/file`, removes profile/alerts/memberships/moderation rows, and scrubs authored message text).

---

## Reproducible Local Setup

### Prerequisites
- Node.js `>= 22.13` and npm
- Supabase project (free tier works)
- Cloudflare account + `wrangler` CLI (Workers + Pages)
- CoinGecko Analyst API key (backend-only)
- Expo / EAS account (for Android `arm64-v8a` builds)

### 1. Install Dependencies & Apply Database Migrations
```bash
npm install
npm --prefix apps/api install
npm --prefix apps/mobile install
```
Run all **7** additive SQL migrations in order inside your **Supabase SQL Editor**:
1. `supabase/migrations/0001_vyrona_mvp.sql`
2. `supabase/migrations/0002_profile_bio_and_room_avatar.sql`
3. `supabase/migrations/0003_messaging_powerups.sql`
4. `supabase/migrations/0004_communities_polls_topics.sql`
5. `supabase/migrations/0005_bot_ecosystem.sql`
6. `supabase/migrations/0006_media_voice_files.sql`
7. `supabase/migrations/0007_unique_names_and_clean_rooms.sql`

### 2. Configure Environment Files (Never Commit Secrets)
- Copy `apps/api/.dev.vars.example` → `apps/api/.dev.vars` and fill in `COINGECKO_PRO_API_KEY`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_JWT_SECRET`, `SIWS_DOMAIN`, and `INTERNAL_TICK_SECRET`.
- Copy `apps/mobile/.env.example` → `apps/mobile/.env` and fill in the 5 public `EXPO_PUBLIC_*` values (`EXPO_PUBLIC_API_URL`, `EXPO_PUBLIC_APP_IDENTITY_URI`, `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`, `EXPO_PUBLIC_SOLANA_DEVNET_RPC_URL`).

### 3. Verify & Deploy Backend + Web
```bash
# Typecheck all packages & run 47 backend unit tests
npm run typecheck
npm --prefix apps/api test

# Deploy Cloudflare Worker API (push secrets via `wrangler secret put <KEY>` first)
npm run api:deploy

# Deploy Cloudflare Pages from apps/web so wrangler.toml's VYRONA_API Service Binding is preserved
cd apps/web
npx wrangler pages deploy . --project-name vyrona-web --branch main
```

### 4. Build Signed Standalone Android APK (`arm64-v8a`)
```bash
cd apps/mobile
npx eas-cli build --platform android --profile dapp-store --non-interactive
```
Install the resulting signed APK alongside `fakewallet-v1-release.apk` (Solana Devnet) on any physical Android device or emulator to test every flow end-to-end.

---

## Attribution

Market data powered by [CoinGecko](https://www.coingecko.com/) API. On-chain DEX pool, trade, and liquidity analytics provided by [GeckoTerminal](https://www.geckoterminal.com/). Vyrona is an independent hackathon submission and is not affiliated with or endorsed by CoinGecko or GeckoTerminal.
