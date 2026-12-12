-- Vyrona Bot Ecosystem & Developer Webhooks Migration (0005_bot_ecosystem.sql)
-- Safe, idempotent additive migration. Strict service_role-only RLS on public.bots
-- so token_hash and webhook_secret can never be queried from client keys.

-- 1. Bots registry (built-in and developer-created bots)
CREATE TABLE IF NOT EXISTS public.bots (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  handle         TEXT NOT NULL UNIQUE CHECK (handle ~ '^[a-z0-9_]{3,24}$'),
  display_name   TEXT NOT NULL,
  description    TEXT,
  avatar_url     TEXT,
  owner_wallet   TEXT REFERENCES public.users(wallet_address) ON DELETE CASCADE,
  token_hash     TEXT UNIQUE,
  webhook_url    TEXT,
  webhook_secret TEXT,
  commands       JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_builtin     BOOLEAN NOT NULL DEFAULT FALSE,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_bots_owner ON public.bots (owner_wallet);

-- 2. Room-to-Bot installations
CREATE TABLE IF NOT EXISTS public.room_bots (
  room_id   UUID NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  bot_id    UUID NOT NULL REFERENCES public.bots(id) ON DELETE CASCADE,
  added_by  TEXT REFERENCES public.users(wallet_address) ON DELETE SET NULL,
  added_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (room_id, bot_id)
);
CREATE INDEX IF NOT EXISTS idx_room_bots_room ON public.room_bots (room_id);

-- 3. Messages: allow kind='bot' and nullable bot_id reference
ALTER TABLE public.messages DROP CONSTRAINT IF EXISTS messages_kind_check;
ALTER TABLE public.messages
  ADD CONSTRAINT messages_kind_check
  CHECK (kind IN ('text', 'token_card', 'alpha_call', 'tip', 'system', 'poll', 'bot'));

ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS bot_id UUID REFERENCES public.bots(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_messages_bot_id ON public.messages (bot_id) WHERE bot_id IS NOT NULL;

-- 4. Row-Level Security
-- public.bots: NO anon/authenticated policies (service_role only, protects token_hash & webhook_secret)
ALTER TABLE public.bots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.room_bots ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "room_bots_select_policy" ON public.room_bots;
CREATE POLICY "room_bots_select_policy" ON public.room_bots
  FOR SELECT TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.rooms r
      WHERE r.id = room_bots.room_id
        AND (
          (r.kind IN ('channel', 'group') AND r.visibility = 'public')
          OR EXISTS (
            SELECT 1 FROM public.room_members rm
            WHERE rm.room_id = r.id
              AND rm.wallet_address = (auth.jwt() ->> 'sub')
              AND rm.is_banned = FALSE
          )
        )
    )
  );

-- 5. Seed built-in @vyronaintelbot and attach to the 3 seeded public channels
INSERT INTO public.bots (handle, display_name, description, is_builtin, commands)
VALUES (
  'vyronaintelbot',
  'Vyrona Intel Bot',
  'Built-in CoinGecko Analyst & Solana market intelligence bot. Run /price, /chart, /holders, /rwa, /alert, /poll, or /help.',
  TRUE,
  '[
    {"command": "/price", "description": "Live Solana token price & safety card (/price SKR or CA)"},
    {"command": "/chart", "description": "7-day sparkline & market card (/chart JUP or CA)"},
    {"command": "/holders", "description": "Solana holder buckets & mint/freeze check (/holders BONK)"},
    {"command": "/rwa", "description": "Live RWA & xStocks market card (/rwa gold)"},
    {"command": "/alert", "description": "Create price alert (/alert SKR 0.05)"},
    {"command": "/poll", "description": "Create quick poll (/poll Question? | Opt 1 | Opt 2)"},
    {"command": "/help", "description": "Show active bot commands in this chat"}
  ]'::jsonb
)
ON CONFLICT (handle) DO UPDATE
SET
  display_name = EXCLUDED.display_name,
  description = EXCLUDED.description,
  is_builtin = TRUE,
  commands = EXCLUDED.commands;

INSERT INTO public.room_bots (room_id, bot_id)
SELECT r.id, b.id
FROM public.rooms r
CROSS JOIN public.bots b
WHERE b.handle = 'vyronaintelbot'
  AND r.slug IN ('solana-pulse', 'rwa-xstocks', 'seeker-verified-alpha')
ON CONFLICT (room_id, bot_id) DO NOTHING;
