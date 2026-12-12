-- Vyrona Profile Bio & Channel/Group Avatar Migration (0002_profile_bio_and_room_avatar.sql)
-- Safe, idempotent additive migration for user profile descriptions and room/channel avatars.

ALTER TABLE public.users ADD COLUMN IF NOT EXISTS bio TEXT;
ALTER TABLE public.rooms ADD COLUMN IF NOT EXISTS avatar_url TEXT;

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
  bio
FROM public.users;
