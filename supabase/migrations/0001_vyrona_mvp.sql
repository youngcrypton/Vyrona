-- Vyrona MVP Schema & RLS Migration (0001_vyrona_mvp.sql)
-- Companion Contract: docs/API_CONTRACT.md
-- Address Invariant: All Solana base58 addresses are case-sensitive TEXT (never lowercased).

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Users (Wallet Identity + Server-Verified Seeker Attributes)
CREATE TABLE IF NOT EXISTS public.users (
  wallet_address   TEXT PRIMARY KEY,
  skr_domain       TEXT,
  has_sgt          BOOLEAN NOT NULL DEFAULT FALSE,
  sgt_mint         TEXT UNIQUE,
  sgt_verified_at  TIMESTAMPTZ,
  display_name     TEXT,
  avatar_url       TEXT,
  pnl_opt_in       BOOLEAN NOT NULL DEFAULT FALSE,
  fcm_token        TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Public-safe profile view excluding private fcm_token (security_invoker avoids SECURITY DEFINER advisor warning)
CREATE OR REPLACE VIEW public.public_profiles
WITH (security_invoker = true) AS
SELECT
  wallet_address,
  skr_domain,
  has_sgt,
  sgt_verified_at,
  display_name,
  avatar_url,
  pnl_opt_in,
  created_at
FROM public.users;

-- 2. Single-Use SIWS Nonces (service_role ONLY)
CREATE TABLE IF NOT EXISTS public.siws_nonces (
  nonce            TEXT PRIMARY KEY,
  domain           TEXT NOT NULL,
  statement        TEXT NOT NULL,
  issued_at        TIMESTAMPTZ NOT NULL,
  expires_at       TIMESTAMPTZ NOT NULL,
  consumed_at      TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_siws_nonces_expires_at ON public.siws_nonces (expires_at);

-- 3. Rooms (Channels, Group Rooms, 1:1 DMs)
CREATE TABLE IF NOT EXISTS public.rooms (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug              TEXT UNIQUE,
  kind              TEXT NOT NULL CHECK (kind IN ('channel', 'group', 'dm')),
  title             TEXT NOT NULL,
  description       TEXT,
  is_sgt_gated      BOOLEAN NOT NULL DEFAULT FALSE,
  is_seeded         BOOLEAN NOT NULL DEFAULT FALSE,
  created_by        TEXT REFERENCES public.users(wallet_address) ON DELETE SET NULL,
  pinned_message_id UUID,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Room Memberships
CREATE TABLE IF NOT EXISTS public.room_members (
  room_id          UUID NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  wallet_address   TEXT NOT NULL REFERENCES public.users(wallet_address) ON DELETE CASCADE,
  role             TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'mod', 'member')),
  joined_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (room_id, wallet_address)
);
CREATE INDEX IF NOT EXISTS idx_room_members_wallet ON public.room_members (wallet_address);

-- 5. Messages (with nullable encryption_version Post-MVP E2EE seam)
CREATE TABLE IF NOT EXISTS public.messages (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id             UUID NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  sender_wallet       TEXT REFERENCES public.users(wallet_address) ON DELETE SET NULL,
  reply_to_id         UUID REFERENCES public.messages(id) ON DELETE SET NULL,
  kind                TEXT NOT NULL DEFAULT 'text'
                      CHECK (kind IN ('text', 'token_card', 'alpha_call', 'tip', 'system')),
  body                TEXT NOT NULL,
  metadata            JSONB NOT NULL DEFAULT '{}'::jsonb,
  reactions           JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_pinned           BOOLEAN NOT NULL DEFAULT FALSE,
  encryption_version  SMALLINT DEFAULT NULL,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at          TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_messages_room_created ON public.messages (room_id, created_at DESC);

-- 6. Immutable Cryptographically Signed Alpha Calls
CREATE TABLE IF NOT EXISTS public.alpha_calls (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id           UUID NOT NULL UNIQUE REFERENCES public.messages(id) ON DELETE CASCADE,
  room_id              UUID NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  caller_wallet        TEXT NOT NULL REFERENCES public.users(wallet_address) ON DELETE CASCADE,
  asset_type           TEXT NOT NULL CHECK (asset_type IN ('solana_token', 'rwa', 'coin')),
  token_address        TEXT,
  pool_address         TEXT,
  coingecko_id         TEXT,
  symbol               TEXT NOT NULL,
  direction            TEXT NOT NULL CHECK (direction IN ('bullish', 'bearish', 'watch')),
  thesis               TEXT NOT NULL,
  entry_price_usd      NUMERIC NOT NULL,
  entry_liquidity_usd  NUMERIC,
  entry_gt_score       NUMERIC,
  current_price_usd    NUMERIC,
  current_roi_pct      NUMERIC,
  lp_warning           BOOLEAN NOT NULL DEFAULT FALSE,
  signed_payload       TEXT NOT NULL,
  signature_base58     TEXT NOT NULL,
  memo_tx_signature    TEXT,
  cluster              TEXT NOT NULL DEFAULT 'solana:devnet',
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  price_updated_at     TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_alpha_calls_room ON public.alpha_calls (room_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_alpha_calls_caller ON public.alpha_calls (caller_wallet, created_at DESC);

-- 7. Price & Liquidity Alerts
CREATE TABLE IF NOT EXISTS public.price_alerts (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  wallet_address   TEXT NOT NULL REFERENCES public.users(wallet_address) ON DELETE CASCADE,
  room_id          UUID REFERENCES public.rooms(id) ON DELETE SET NULL,
  asset_type       TEXT NOT NULL CHECK (asset_type IN ('solana_token', 'rwa', 'coin')),
  token_address    TEXT,
  pool_address     TEXT,
  coingecko_id     TEXT,
  symbol           TEXT NOT NULL,
  condition        TEXT NOT NULL CHECK (condition IN ('price_above', 'price_below', 'liquidity_drop_pct')),
  threshold_value  NUMERIC NOT NULL,
  baseline_value   NUMERIC,
  is_active        BOOLEAN NOT NULL DEFAULT TRUE,
  triggered_at     TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_price_alerts_active ON public.price_alerts (is_active) WHERE is_active = TRUE;

-- 8. Mandatory UGC Moderation (Reports & Blocks)
CREATE TABLE IF NOT EXISTS public.moderation_reports_blocks (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_wallet    TEXT NOT NULL REFERENCES public.users(wallet_address) ON DELETE CASCADE,
  target_wallet      TEXT,
  target_message_id  UUID REFERENCES public.messages(id) ON DELETE SET NULL,
  action_type        TEXT NOT NULL CHECK (action_type IN ('report', 'block')),
  reason             TEXT,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_moderation_unique_block
  ON public.moderation_reports_blocks (reporter_wallet, target_wallet)
  WHERE action_type = 'block' AND target_wallet IS NOT NULL;

-- ============================================================================
-- ROW-LEVEL SECURITY (RLS)
-- All privileged writes (SIWS, SGT verification, messages, alpha calls, account delete)
-- go through apps/api using service_role. Clients use anon key + Vyrona HS256 JWT.
-- ============================================================================

ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.siws_nonces ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.room_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.alpha_calls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.price_alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.moderation_reports_blocks ENABLE ROW LEVEL SECURITY;

-- users: users can read their own full row; public profiles exposed via apps/api or public_profiles
DROP POLICY IF EXISTS "users_self_select" ON public.users;
CREATE POLICY "users_self_select" ON public.users
  FOR SELECT TO authenticated
  USING (wallet_address = (auth.jwt() ->> 'sub'));

-- siws_nonces: no policies for anon/authenticated -> service_role only

-- rooms: public channels readable by anon + authenticated; group/dm readable only by members
DROP POLICY IF EXISTS "rooms_select_policy" ON public.rooms;
CREATE POLICY "rooms_select_policy" ON public.rooms
  FOR SELECT TO anon, authenticated
  USING (
    kind = 'channel'
    OR EXISTS (
      SELECT 1 FROM public.room_members rm
      WHERE rm.room_id = rooms.id
        AND rm.wallet_address = (auth.jwt() ->> 'sub')
    )
  );

-- room_members: caller can only read their own memberships (breaks circular RLS recursion with rooms)
DROP POLICY IF EXISTS "room_members_select_policy" ON public.room_members;
CREATE POLICY "room_members_select_policy" ON public.room_members
  FOR SELECT TO authenticated
  USING (wallet_address = (auth.jwt() ->> 'sub'));

-- messages: readable if parent room is readable, not deleted, and sender not blocked by caller
DROP POLICY IF EXISTS "messages_select_policy" ON public.messages;
CREATE POLICY "messages_select_policy" ON public.messages
  FOR SELECT TO anon, authenticated
  USING (
    deleted_at IS NULL
    AND EXISTS (
      SELECT 1 FROM public.rooms r
      WHERE r.id = messages.room_id
        AND (
          r.kind = 'channel'
          OR EXISTS (
            SELECT 1 FROM public.room_members rm
            WHERE rm.room_id = r.id
              AND rm.wallet_address = (auth.jwt() ->> 'sub')
          )
        )
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.moderation_reports_blocks m
      WHERE m.action_type = 'block'
        AND m.reporter_wallet = (auth.jwt() ->> 'sub')
        AND m.target_wallet = messages.sender_wallet
    )
  );

-- alpha_calls: readable wherever parent room is readable; immutable to clients
DROP POLICY IF EXISTS "alpha_calls_select_policy" ON public.alpha_calls;
CREATE POLICY "alpha_calls_select_policy" ON public.alpha_calls
  FOR SELECT TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.rooms r
      WHERE r.id = alpha_calls.room_id
        AND (
          r.kind = 'channel'
          OR EXISTS (
            SELECT 1 FROM public.room_members rm
            WHERE rm.room_id = r.id
              AND rm.wallet_address = (auth.jwt() ->> 'sub')
          )
        )
    )
  );

-- price_alerts: strict owner-only
DROP POLICY IF EXISTS "price_alerts_owner_all" ON public.price_alerts;
CREATE POLICY "price_alerts_owner_all" ON public.price_alerts
  FOR ALL TO authenticated
  USING (wallet_address = (auth.jwt() ->> 'sub'))
  WITH CHECK (wallet_address = (auth.jwt() ->> 'sub'));

-- moderation_reports_blocks: strict owner-only
DROP POLICY IF EXISTS "moderation_owner_all" ON public.moderation_reports_blocks;
CREATE POLICY "moderation_owner_all" ON public.moderation_reports_blocks
  FOR ALL TO authenticated
  USING (reporter_wallet = (auth.jwt() ->> 'sub'))
  WITH CHECK (reporter_wallet = (auth.jwt() ->> 'sub'));

-- ============================================================================
-- SEEDED PUBLIC CHANNELS (Day-1 Alive Experience)
-- ============================================================================

INSERT INTO public.rooms (slug, kind, title, description, is_sgt_gated, is_seeded)
VALUES
  (
    'solana-pulse',
    'channel',
    '#solana-pulse',
    'Live Solana DEX trending pools, liquidity events, and token intelligence powered by CoinGecko Analyst.',
    FALSE,
    TRUE
  ),
  (
    'rwa-xstocks',
    'channel',
    '#rwa-xstocks',
    'Tokenized equities and real-world asset market cards (regulated RWA issuers exempt from mint/freeze flags).',
    FALSE,
    TRUE
  ),
  (
    'seeker-verified-alpha',
    'channel',
    '#seeker-verified-alpha',
    'Anti-bot signal channel: posting requires a server-verified Seeker Genesis Token (SGT). Public read-only preview enabled.',
    TRUE,
    TRUE
  )
ON CONFLICT (slug) DO NOTHING;

-- Seed initial welcome system message in each seeded channel if empty
INSERT INTO public.messages (room_id, sender_wallet, kind, body, is_pinned)
SELECT r.id, NULL, 'system',
  CASE r.slug
    WHEN 'solana-pulse' THEN 'Welcome to #solana-pulse — paste any Solana token address or scan a QR code to unfurl live CoinGecko safety & liquidity cards.'
    WHEN 'rwa-xstocks' THEN 'Welcome to #rwa-xstocks — live RWA and tokenized stock feeds with issuer-aware safety rules.'
    WHEN 'seeker-verified-alpha' THEN 'Welcome to #seeker-verified-alpha — verified Seeker Genesis Token holders post cryptographically signed alpha calls with live ROI tracking here.'
    ELSE 'Welcome to Vyrona.'
  END,
  TRUE
FROM public.rooms r
WHERE r.is_seeded = TRUE
  AND NOT EXISTS (
    SELECT 1 FROM public.messages m WHERE m.room_id = r.id
  );
