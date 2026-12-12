# Vyrona — Solana Mobile dApp Store Publisher Submission Kit

Copy-ready metadata and asset checklist for submitting **Vyrona (`xyz.vyrona.app`)** on [publish.solanamobile.com](https://publish.solanamobile.com).

---

## 1. Release Identity & Binary Metadata

| Field | Value |
|---|---|
| **App Name** | `Vyrona` |
| **Android Package (`applicationId`)** | `xyz.vyrona.app` |
| **Release Version** | `1.1.4` (`versionCode: 6`) |
| **Release APK Artifact** | `dist/vyrona-v1.1.4-release.apk` (standalone signed `arm64-v8a` release APK, `usesCleartextTraffic="false"`) |
| **Signing Keystore** | Dedicated RSA 2048 keystore (`QuSwg7bpXj`, `validity 10000`, never shared with Google Play) |
| **Release Certificate SHA-256** | `FC:CA:F0:16:AD:44:EB:AA:70:5A:CC:32:1B:27:04:91:ED:EF:26:A8:E8:D8:85:3D:B9:C9:70:61:02:9A:1E:AA` |
| **Primary Category** | `Social` (Secondary: `Finance` / `Crypto Intelligence`) |
| **Solana Cluster** | `solana:devnet` for signing/tips/Memo proofs; backend read-only `solana:mainnet` for SGT & `.skr` verification |
| **Supported ABI** | `arm64-v8a` |

---

## 2. Public HTTPS URLs (Live & Verified)

| Field | Live URL |
|---|---|
| **Website / App Identity URI** | `https://vyrona-web.pages.dev` *(swappable to `https://vyrona.xyz` once custom domain is active)* |
| **Privacy Policy URL** | `https://vyrona-web.pages.dev/privacy` |
| **Terms of Service URL** | `https://vyrona-web.pages.dev/terms` |
| **Android App Links Verification** | `https://vyrona-web.pages.dev/.well-known/assetlinks.json` |
| **Invite Link Deep-Link Base** | `https://vyrona-web.pages.dev/join/<inviteCode>` |
| **HTTPS Backend API** | `https://vyrona-web.pages.dev` *(routed via Cloudflare Pages `VYRONA_API` Service Binding to `vyrona-api`)* |
| **Support Email** | `YOUR_SUPPORT_EMAIL` *(replace with your active support email before clicking Submit on Publisher Portal)* |

---

## 3. Store Copy (Copy-Ready)

### Short Description (`<= 80` characters)
> `Seeker-native crypto messenger with live CoinGecko token intel & signed calls.`
*(78 characters)*

### Long Description
> **Vyrona** is a native Solana Mobile Seeker messenger built for real-time crypto communities, verified traders, and live CoinGecko token and RWA intelligence.
>
> **Key Features**
> - **Wallet-Native Sign-In (No Phone Number):** Sign in with Solana Mobile Wallet Adapter (SIWS), resolve mainnet `.skr` domains, set a unique display name, search peers by name to DM, and verify Seeker Genesis Tokens (SGT) server-side for anti-bot verified rooms.
> - **Live CoinGecko Token & RWA Cards:** Paste any Solana contract address or scan a QR code to unfurl real-time price, multi-timeframe charts, liquidity, official GeckoTerminal 5-pillar GT Score, Solana holder buckets (`top_10`, `11_20`, `21_40`, `rest`), Top 10 whales, live swaps, and regulated RWA markets (`NVDA`, `XAU`, `CRCL`, `SPY`, `QQQ`).
> - **Cryptographically Signed Alpha Calls & Devnet Tips:** Sign bullish, bearish, or watch calls with your wallet, lock the live CoinGecko entry price, track live ROI ticks automatically, and tip peers with 1-tap Devnet SOL transfers.
> - **Built-In `@vyronaintelbot` & Bot API:** Run `/price`, `/chart`, `/holders`, `/rwa`, `/alert`, `/poll`, and `/help` globally in every channel, group, and DM with automatic `/` autocomplete and interactive inline buttons, or connect third-party bots via HMAC-signed webhooks.
> - **Phone-Native Tools:** Camera QR / Solana address scanner, hold-to-record voice notes (up to 60s), private file sharing (PDF, images, TXT, CSV up to 5 MB), live price/liquidity alerts, gallery avatar upload, and Night / Day themes.
>
> **Safety, Privacy & Attribution**
> - Vyrona is non-custodial and never holds private keys. Market and on-chain analytics are powered by CoinGecko API and GeckoTerminal through Vyrona's HTTPS proxy and are for informational use only.
> - MVP traffic is protected with HTTPS/TLS in transit and encrypted-at-rest cloud storage (Stage 2 E2EE DMs planned).
> - Includes full in-app **Report & Block** moderation and one-tap **Delete Account & Off-Chain Data** (including stored voice notes and files).

---

## 4. Store Visual Assets Checklist

| Asset | Requirement | Status & Path |
|---|---|---|
| **App Icon** | `512 × 512` PNG, solid background (no transparency) | **Ready:** `assets/dapp-store/icon-512.png` |
| **Feature Graphic / Banner** | `1200 × 600` PNG | **Ready:** `assets/dapp-store/banner-1200x600.png` |
| **Phone Screenshots (`8`)** | Identical `1080 × 1920` portrait PNGs | **Ready (`assets/dapp-store/screenshots/`):**<br>1. `01-wallet-sign-in.png` — Auth Gate (SIWS)<br>2. `02-signed-alpha-calls.png` — Signed Alpha Calls & composer tools<br>3. `03-inline-token-cards.png` — Live RWA & Solana Token Cards + 3D reactions<br>4. `04-builtin-intel-bot.png` — Global `@vyronaintelbot` slash-command menu<br>5. `05-pulse-and-radar.png` — Pulse & Radar (`Trending`, real logos, Load More Coins)<br>6. `06-token-intel-gt-score.png` — `SKR` Token Intel (Buy/Sell Pressure, `GT Verified` 5-pillar rating)<br>7. `07-fundamentals-and-holders.png` — CoinGecko Fundamentals & Solana Holder Distribution<br>8. `08-seeker-profile-identity.png` — Profile & Seeker Identity (Day Mode, `SKR` card, Wallet PnL) |

---

## 5. UGC & Policy Review Notes for Reviewers

- **Test Account / Wallet:** Install `fakewallet-v1-release.apk` (`v2.2.1`, Solana Devnet) alongside `vyrona-v1.1.4-release.apk`. One tap signs in via MWA SIWS with no phone number or real funds required.
- **Permissions Declared:** `CAMERA` (QR/address scanning and profile/room photos), `RECORD_AUDIO` (active strictly while holding the voice message record button; zero background recording), `POST_NOTIFICATIONS` (optional price/liquidity alerts). `SYSTEM_ALERT_WINDOW` is explicitly removed.
- **UGC Controls:** Long-press any message to **Report** or **Block** a wallet; manage blocked wallets and permanently erase all off-chain profile, message, alert, and private Storage media records under **Profile → Delete Account & Off-Chain Data**.
