-- =============================================================================
-- Vyrona Milestone M6.8: Voice Messages (<= 60s) & File Sharing (<= 5 MB)
-- =============================================================================
-- Strictly additive migration.
-- 1. Creates private Storage bucket `vyrona-media` (service-role only; zero
--    anon/authenticated policies on storage.objects so every upload and read
--    is authorized through vyrona-api with short-lived signed URLs).
-- 2. Restricts file_size_limit to 5 MB and enforces strict MIME allowlist
--    (explicitly excludes executable formats: .apk, .exe, .js, .html, .svg).
-- 3. Extends public.messages.kind CHECK constraint to include 'voice' and 'file'.
-- =============================================================================

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'vyrona-media',
  'vyrona-media',
  false,
  5242880,
  ARRAY[
    'audio/mp4',
    'audio/m4a',
    'audio/x-m4a',
    'audio/aac',
    'audio/mpeg',
    'application/pdf',
    'image/jpeg',
    'image/png',
    'image/webp',
    'text/plain',
    'text/csv'
  ]
)
ON CONFLICT (id) DO UPDATE
SET
  public = false,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Expand public.messages.kind to support voice notes and file attachments
ALTER TABLE public.messages
  DROP CONSTRAINT IF EXISTS messages_kind_check;

ALTER TABLE public.messages
  ADD CONSTRAINT messages_kind_check
  CHECK (kind IN ('text', 'token_card', 'alpha_call', 'tip', 'system', 'poll', 'bot', 'voice', 'file'));
