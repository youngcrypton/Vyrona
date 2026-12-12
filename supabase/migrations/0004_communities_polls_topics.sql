-- Vyrona Communities, Polls/Quizzes, Topics & Moderation Migration (0004_communities_polls_topics.sql)
-- Safe, idempotent additive migration. Preserves non-recursive room_members RLS policy.

-- 1. Rooms: public/private visibility, invite links, announcements-only mode
ALTER TABLE public.rooms
  ADD COLUMN IF NOT EXISTS visibility TEXT NOT NULL DEFAULT 'public'
  CHECK (visibility IN ('public', 'private'));
ALTER TABLE public.rooms
  ADD COLUMN IF NOT EXISTS invite_code TEXT UNIQUE;
ALTER TABLE public.rooms
  ADD COLUMN IF NOT EXISTS announcements_only BOOLEAN NOT NULL DEFAULT FALSE;

-- Backfill existing channels & groups with unique invite codes and visibility
UPDATE public.rooms
SET visibility = 'public'
WHERE kind = 'channel' AND visibility IS NULL;

UPDATE public.rooms
SET invite_code = encode(gen_random_bytes(6), 'hex')
WHERE invite_code IS NULL AND kind IN ('channel', 'group');

CREATE INDEX IF NOT EXISTS idx_rooms_visibility_kind ON public.rooms (visibility, kind);

-- 2. Room Members: granular permissions, mute expiry, ban flag
ALTER TABLE public.room_members
  ADD COLUMN IF NOT EXISTS permissions JSONB NOT NULL DEFAULT '{"canPost": true, "canPin": false, "canCreatePolls": true, "canInvite": true, "canManageTopics": false}'::jsonb;
ALTER TABLE public.room_members
  ADD COLUMN IF NOT EXISTS muted_until TIMESTAMPTZ;
ALTER TABLE public.room_members
  ADD COLUMN IF NOT EXISTS is_banned BOOLEAN NOT NULL DEFAULT FALSE;

-- 3. Room Topics (discussion sub-sections)
CREATE TABLE IF NOT EXISTS public.room_topics (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id     UUID NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  title       TEXT NOT NULL,
  color       TEXT NOT NULL DEFAULT '#9945FF',
  created_by  TEXT REFERENCES public.users(wallet_address) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_room_topics_room ON public.room_topics (room_id, created_at ASC);

-- 4. Messages: allow kind='poll' and optional topic_id
ALTER TABLE public.messages DROP CONSTRAINT IF EXISTS messages_kind_check;
ALTER TABLE public.messages
  ADD CONSTRAINT messages_kind_check
  CHECK (kind IN ('text', 'token_card', 'alpha_call', 'tip', 'system', 'poll'));

ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS topic_id UUID REFERENCES public.room_topics(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_messages_room_topic_created
  ON public.messages (room_id, topic_id, created_at DESC);

-- 5. Polls & Quizzes
CREATE TABLE IF NOT EXISTS public.polls (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id              UUID NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  message_id           UUID REFERENCES public.messages(id) ON DELETE CASCADE,
  creator_wallet       TEXT NOT NULL REFERENCES public.users(wallet_address) ON DELETE CASCADE,
  question             TEXT NOT NULL,
  kind                 TEXT NOT NULL DEFAULT 'poll' CHECK (kind IN ('poll', 'quiz')),
  options              JSONB NOT NULL,
  correct_option_index INT,
  explanation          TEXT,
  is_anonymous         BOOLEAN NOT NULL DEFAULT FALSE,
  closes_at            TIMESTAMPTZ,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_polls_room ON public.polls (room_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_polls_message ON public.polls (message_id);

CREATE TABLE IF NOT EXISTS public.poll_votes (
  poll_id      UUID NOT NULL REFERENCES public.polls(id) ON DELETE CASCADE,
  voter_wallet TEXT NOT NULL REFERENCES public.users(wallet_address) ON DELETE CASCADE,
  option_index INT NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (poll_id, voter_wallet)
);
CREATE INDEX IF NOT EXISTS idx_poll_votes_poll ON public.poll_votes (poll_id);

-- 6. Row-Level Security (strictly non-recursive: room_members_select_policy never references rooms)
ALTER TABLE public.room_topics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.polls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.poll_votes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "room_members_select_policy" ON public.room_members;
CREATE POLICY "room_members_select_policy" ON public.room_members
  FOR SELECT TO authenticated
  USING (wallet_address = (auth.jwt() ->> 'sub'));

DROP POLICY IF EXISTS "rooms_select_policy" ON public.rooms;
CREATE POLICY "rooms_select_policy" ON public.rooms
  FOR SELECT TO anon, authenticated
  USING (
    (
      kind IN ('channel', 'group')
      AND visibility = 'public'
      AND NOT EXISTS (
        SELECT 1 FROM public.room_members rm_ban
        WHERE rm_ban.room_id = rooms.id
          AND rm_ban.wallet_address = (auth.jwt() ->> 'sub')
          AND rm_ban.is_banned = TRUE
      )
    )
    OR EXISTS (
      SELECT 1 FROM public.room_members rm
      WHERE rm.room_id = rooms.id
        AND rm.wallet_address = (auth.jwt() ->> 'sub')
        AND rm.is_banned = FALSE
    )
  );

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
          (
            r.kind IN ('channel', 'group')
            AND r.visibility = 'public'
            AND NOT EXISTS (
              SELECT 1 FROM public.room_members rm_ban
              WHERE rm_ban.room_id = r.id
                AND rm_ban.wallet_address = (auth.jwt() ->> 'sub')
                AND rm_ban.is_banned = TRUE
            )
          )
          OR EXISTS (
            SELECT 1 FROM public.room_members rm
            WHERE rm.room_id = r.id
              AND rm.wallet_address = (auth.jwt() ->> 'sub')
              AND rm.is_banned = FALSE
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

DROP POLICY IF EXISTS "room_topics_select_policy" ON public.room_topics;
CREATE POLICY "room_topics_select_policy" ON public.room_topics
  FOR SELECT TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.rooms r
      WHERE r.id = room_topics.room_id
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

DROP POLICY IF EXISTS "polls_select_policy" ON public.polls;
CREATE POLICY "polls_select_policy" ON public.polls
  FOR SELECT TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.rooms r
      WHERE r.id = polls.room_id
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

DROP POLICY IF EXISTS "poll_votes_select_policy" ON public.poll_votes;
CREATE POLICY "poll_votes_select_policy" ON public.poll_votes
  FOR SELECT TO authenticated
  USING (voter_wallet = (auth.jwt() ->> 'sub'));
