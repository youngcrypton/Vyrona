-- Vyrona Messaging Power-Ups Migration (0003_messaging_powerups.sql)
-- Safe, idempotent additive migration for edit/delete, forwarding, scheduling,
-- read receipts, and online/last-seen privacy controls.

-- 1. Messages: editing, forwarding, and scheduled delivery
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS edited_at TIMESTAMPTZ;
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS forwarded_from JSONB;
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS scheduled_for TIMESTAMPTZ;
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS dispatched_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_messages_scheduled_pending
  ON public.messages (scheduled_for ASC)
  WHERE scheduled_for IS NOT NULL AND dispatched_at IS NULL AND deleted_at IS NULL;

-- 2. Users: Read Receipts & Last Seen privacy controls + activity timestamp
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS read_receipts_enabled BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS last_seen_enabled BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ;

-- Preserve exact existing column order (1..9) and append new columns at the end to prevent PostgreSQL 42P16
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
  created_at,
  bio,
  last_seen_enabled,
  last_seen_at
FROM public.users;

-- 3. Per-room read receipts cursor
CREATE TABLE IF NOT EXISTS public.room_reads (
  room_id        UUID NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  wallet_address TEXT NOT NULL REFERENCES public.users(wallet_address) ON DELETE CASCADE,
  last_read_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (room_id, wallet_address)
);
CREATE INDEX IF NOT EXISTS idx_room_reads_room ON public.room_reads (room_id, last_read_at DESC);

ALTER TABLE public.room_reads ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "room_reads_select_policy" ON public.room_reads;
CREATE POLICY "room_reads_select_policy" ON public.room_reads
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.rooms r
      WHERE r.id = room_reads.room_id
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

-- 4. Update messages RLS policy so undispatched scheduled messages are never visible to other users
DROP POLICY IF EXISTS "messages_select_policy" ON public.messages;
CREATE POLICY "messages_select_policy" ON public.messages
  FOR SELECT TO anon, authenticated
  USING (
    deleted_at IS NULL
    AND (
      scheduled_for IS NULL
      OR dispatched_at IS NOT NULL
      OR sender_wallet = (auth.jwt() ->> 'sub')
    )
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
