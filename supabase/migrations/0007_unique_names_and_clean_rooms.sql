-- Migration 0007: Unique Display Names (Case-Insensitive) & Clean Seeded Channels
-- Safe, additive, and idempotent. Run in Supabase SQL Editor.

-- 1. Deduplicate any existing case-insensitive display_name collisions (preserving earliest created_at)
WITH ranked AS (
  SELECT
    wallet_address,
    TRIM(display_name) AS clean_name,
    ROW_NUMBER() OVER (
      PARTITION BY LOWER(TRIM(display_name))
      ORDER BY created_at ASC, wallet_address ASC
    ) AS rn
  FROM public.users
  WHERE display_name IS NOT NULL
    AND TRIM(display_name) <> ''
)
UPDATE public.users u
SET display_name = LEFT(r.clean_name, 33) || ' ' || LEFT(r.wallet_address, 4)
FROM ranked r
WHERE u.wallet_address = r.wallet_address
  AND r.rn > 1;

-- 2. Enforce case-insensitive uniqueness for non-empty display names
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_display_name_unique_ci
  ON public.users (LOWER(TRIM(display_name)))
  WHERE display_name IS NOT NULL AND TRIM(display_name) <> '';

-- 3. Remove '#' prefix from the 3 seeded channels and any existing non-DM rooms
UPDATE public.rooms
SET title = CASE slug
  WHEN 'solana-pulse' THEN 'Solana Pulse'
  WHEN 'rwa-xstocks' THEN 'RWA & xStocks'
  WHEN 'seeker-verified-alpha' THEN 'Seeker Verified Alpha'
  ELSE title
END
WHERE slug IN ('solana-pulse', 'rwa-xstocks', 'seeker-verified-alpha');

UPDATE public.rooms
SET title = TRIM(REGEXP_REPLACE(title, '^#+', ''))
WHERE kind <> 'dm'
  AND title ~ '^#+'
  AND LENGTH(TRIM(REGEXP_REPLACE(title, '^#+', ''))) >= 2;

-- 4. Shorten seeded welcome system messages to 1 crisp UTF-8 line and unpin them
UPDATE public.messages m
SET
  body = CASE r.slug
    WHEN 'solana-pulse' THEN 'Live Solana DEX pools and CoinGecko token cards.'
    WHEN 'rwa-xstocks' THEN 'Live tokenized equities and RWA feeds with issuer-aware rules.'
    WHEN 'seeker-verified-alpha' THEN 'Verified Seeker Genesis Token alpha calls with live ROI.'
    ELSE m.body
  END,
  is_pinned = FALSE
FROM public.rooms r
WHERE m.room_id = r.id
  AND m.kind = 'system'
  AND r.slug IN ('solana-pulse', 'rwa-xstocks', 'seeker-verified-alpha');

-- 5. Clear rooms.pinned_message_id wherever it points to a system welcome message
UPDATE public.rooms r
SET pinned_message_id = NULL
FROM public.messages m
WHERE r.pinned_message_id = m.id
  AND m.kind = 'system';
