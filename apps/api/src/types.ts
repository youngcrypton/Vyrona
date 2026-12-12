export interface Env {
  COINGECKO_PRO_API_KEY: string;
  SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
  SUPABASE_JWT_SECRET: string;
  SOLANA_DEVNET_RPC_URL: string;
  SOLANA_MAINNET_RPC_URL: string;
  SIWS_DOMAIN: string;
  INTERNAL_TICK_SECRET: string;
}

export interface AuthContext {
  walletAddress: string;
  hasSgt: boolean;
}

export interface AppVariables {
  auth: AuthContext | null;
}

export interface UserRow {
  wallet_address: string;
  skr_domain: string | null;
  has_sgt: boolean;
  sgt_mint: string | null;
  sgt_verified_at: string | null;
  display_name: string | null;
  bio?: string | null;
  avatar_url: string | null;
  pnl_opt_in: boolean;
  read_receipts_enabled?: boolean;
  last_seen_enabled?: boolean;
  last_seen_at?: string | null;
  fcm_token: string | null;
  created_at: string;
  updated_at: string;
}

export function formatUserProfile(row: UserRow) {
  return {
    walletAddress: row.wallet_address,
    skrDomain: row.skr_domain,
    hasSgt: row.has_sgt,
    sgtVerifiedAt: row.sgt_verified_at,
    displayName: row.display_name,
    bio: row.bio ?? null,
    avatarUrl: row.avatar_url,
    pnlOptIn: row.pnl_opt_in,
    readReceiptsEnabled: row.read_receipts_enabled ?? true,
    lastSeenEnabled: row.last_seen_enabled ?? true,
    lastSeenAt: row.last_seen_at ?? null,
  };
}

const SOLANA_BASE58_REGEX = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export function isValidSolanaAddress(value: string): boolean {
  return SOLANA_BASE58_REGEX.test(value);
}

const MAX_AVATAR_DATA_URI_CHARS = 360_000;
const DATA_IMAGE_REGEX = /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/;

export function validateAvatarInput(
  raw: string | null | undefined,
): { ok: true; value: string | null } | { ok: false; message: string } {
  if (raw === null || raw === undefined) return { ok: true, value: null };
  const trimmed = String(raw).trim();
  if (trimmed.length === 0) return { ok: true, value: null };

  if (trimmed.startsWith('https://')) {
    if (trimmed.length > 1000) {
      return { ok: false, message: 'Avatar URL must be under 1000 characters.' };
    }
    return { ok: true, value: trimmed };
  }

  if (trimmed.startsWith('data:image/')) {
    if (trimmed.length > MAX_AVATAR_DATA_URI_CHARS) {
      return { ok: false, message: 'Captured photo is too large. Try retaking or using an HTTPS image URL.' };
    }
    if (!DATA_IMAGE_REGEX.test(trimmed)) {
      return { ok: false, message: 'Only JPEG, PNG, or WebP images are supported.' };
    }
    return { ok: true, value: trimmed };
  }

  return { ok: false, message: 'Avatar must be an https:// image URL or captured JPEG/PNG photo.' };
}

export function normalizeRoomTitle(raw: string): string {
  return String(raw)
    .replace(/^[\s#]+/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeDisplayNameKey(raw: string | null | undefined): string | null {
  if (raw === null || raw === undefined) return null;
  const trimmed = String(raw).trim().replace(/\s+/g, ' ');
  return trimmed.length > 0 ? trimmed.toLowerCase() : null;
}

export function canUserEditRoom(params: {
  roomKind: 'channel' | 'group' | 'dm';
  createdBy: string | null;
  walletAddress: string | null | undefined;
  memberRole: string | null | undefined;
}): boolean {
  if (!params.walletAddress || params.roomKind === 'dm') return false;
  if (params.createdBy && params.createdBy === params.walletAddress) return true;
  return params.memberRole === 'owner' || params.memberRole === 'mod';
}
