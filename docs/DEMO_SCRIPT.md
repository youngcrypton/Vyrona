# Vyrona (`xyz.vyrona.app`) — Live Phone Demo Recording Script (`<= 2:45`)

- **Target Runtime:** `2:45` – `2:55` (strictly under the `3:00` hackathon cap)
- **Device Setup:** Physical Android phone (or clean `arm64-v8a` Android emulator) with **`vyrona-v1.1.5-release.apk`** (`versionCode 7`) and **`fakewallet-v1-release.apk`** (`v2.2.1`, Solana Devnet) installed side-by-side. No Metro dev server running (standalone signed release APK).
- **Audio / Video:** `1080p` with clear, loud narration and large synchronized captions aligned strictly to the active phone screen.

---

## Shot-by-Shot Script

| Time | Screen / Action | What to Show on Screen | Narration Talking Points |
|---|---|---|---|
| **0:00 – 0:20** | **Auth Gate, MWA SIWS Login & Seeded Inbox** | Launch **Vyrona** standalone `v1.1.4` APK. Tap **Sign In with Solana Wallet** → Fake Wallet opens (`vyrona-web.pages.dev`) → approve single-use SIWS nonce → lands directly in bold seeded channels (**Solana Pulse**, **RWA & xStocks**, **Seeker Verified Alpha**) showing SGT posting gate and live `SKR` cards. | *"Meet Vyrona — a native Solana Seeker crypto messenger powered by live CoinGecko Analyst data. No phone number needed: one tap opens Mobile Wallet Adapter and signs a single-use SIWS nonce, opening straight into live seeded channels."* |
| **0:20 – 0:50** | **Signed Alpha Calls, `@vyronaintelbot` & Private Voice Notes** | Open **Solana Pulse** showing wallet-signed `$XAU` Alpha Call (Locked Entry vs. Live Price, `Tip SOL`), live RWA cards, and Room Info (`Overview / Members / Shared`). Show `@vyronaintelbot` replying globally to `/rwa XAU` with a live CoinGecko Gold card. Show composer tools (`Scan Token QR`, `Search Token`) and play a private voice message waveform stored in `vyrona-media`. | *"Wallet-signed alpha calls lock the CoinGecko entry price with one-tap SOL tips. Our built-in Vyrona Intel Bot works globally across every chat, alongside hold-to-record private voice notes."* |
| **0:50 – 1:58** | **Pulse Search (`Tokens \| Markets`), Solana Discovery Filters & Pro Token Intel** | Open **Pulse**: pinned `SKR` spotlight, Trending tokens with 3-tier logos, tap **Load More Coins**. Search **`$BTC`** → show spoof-filtered notice, `Verified` + `Wrapped` badges (`cbBTC`, `WBTC`, `xBTC`), expand **`N pools ▾`**, toggle **`Markets`**. Tap **`Filters`** → filter **Solana DEX Pools** (Raydium/Orca + `Good GT Score`) & **Solana Ecosystem Coins** (Market Cap). Open full Token Intel: interactive `1H / 24H / 7D / 30D` OHLCV chart, **Buy vs. Sell Pressure**, official **GeckoTerminal 5-pillar Rating (`GT Verified`)**, Mint/Freeze facts, CoinGecko Fundamentals, Solana holder buckets (`top_10`, `11_20`, `21_40`, `rest`), Top 10 whales, Live On-Chain Trades, and 1-tap **Share Card to Room**, **Sign Alpha Call**, and **Set LP Drop % Alert**. | *"Pulse routes through our Cloudflare edge proxy with zero API keys in the APK. Searching `$BTC` filters out unverified copycat pools, groups Solana wrapped assets with expandable DEX markets, and lets you filter Raydium, Orca, Meteora, and Solana ecosystem coins before opening full CoinGecko intelligence."* |
| **1:46 – 2:10** | **Regulated RWAs (`NVDA`) & Camera QR Scanner** | Switch across `New`, `Radar` (`good_gt_score`), and `RWAs` (`XAU`, `NVDA`, `CRCL`, `SPY`, `QQQ`). Open **`NVDA`** showing interactive RWA chart, Perps market data, Tokenized Issuers & Chains, Top CEX/DEX Markets, and regulated issuer exemption. Open the **Camera QR / CA Scanner** reticle → inspect `JUP` quick sample → tap **Drop Into Chat Room**. | *"Inspect regulated RWAs like Nvidia across issuers and markets without false mint/freeze warnings, or use the phone camera QR scanner to drop live CoinGecko cards straight into chat."* |
| **2:10 – 2:31** | **Profile, Night/Day, Search-by-Name DMs & Privacy** | Open **Profile**: live `SKR` card, **Edit Profile** (unique display name, bio, Android gallery avatar upload), switch **Night → Day Mode** live, glance at opt-in **Solana Wallet PnL** and **Delete Account & Off-Chain Data**, and show **New Conversation** (Search-by-Name / `.skr` / Wallet DM + SGT-gated channel creation). | *"Customize your unique display name and gallery avatar, switch Night and Day themes live, search peers by name to DM, and stay Solana dApp Store compliant with built-in Report, Block, and one-tap Account Deletion."* |

---

## Pre-Recording Checklist
- [ ] Apply all 7 migrations (`0001_vyrona_mvp.sql` through `0007_unique_names_and_clean_rooms.sql`) in Supabase SQL Editor.
- [ ] Confirm Fake Wallet is set to **Solana Devnet** with test SOL (`>= 0.1 SOL`) for tip + Memo flows.
- [ ] Run `POST /api/internal/seed` once before recording for fresh CoinGecko cards in **Solana Pulse** and **RWA & xStocks**.
- [ ] Verify finished video is `<= 3:00` and link it in root `README.md` and the hackathon submission form.
