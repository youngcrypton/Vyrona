export interface AttributionInfo {
  label: string;
  url: string;
  source: 'coingecko' | 'geckoterminal';
}

export interface SkrMarketSnapshot {
  mint: string;
  name: string;
  symbol: string;
  priceUsd: number | null;
  change24hPct: number | null;
  volume24hUsd: number | null;
  fdvUsd: number | null;
  marketCapUsd: number | null;
  totalReserveUsd: number | null;
  gtScore: number | null;
  imageUrl: string | null;
  updatedAt: string;
  attribution: AttributionInfo;
}

export interface UserProfileDTO {
  walletAddress: string;
  skrDomain: string | null;
  hasSgt: boolean;
  sgtVerifiedAt: string | null;
  displayName: string | null;
  avatarUrl: string | null;
  pnlOptIn: boolean;
}

export type RoomKind = 'channel' | 'group' | 'dm';
export type MessageKind = 'text' | 'token_card' | 'alpha_call' | 'tip' | 'system';

export interface RoomDTO {
  id: string;
  slug: string | null;
  kind: RoomKind;
  title: string;
  description: string | null;
  isSgtGated: boolean;
  isSeeded: boolean;
  pinnedMessageId: string | null;
  createdAt: string;
}

export interface MessageDTO {
  id: string;
  roomId: string;
  senderWallet: string | null;
  replyToId: string | null;
  kind: MessageKind;
  body: string;
  metadata: Record<string, unknown>;
  reactions: Record<string, string[]>;
  isPinned: boolean;
  encryptionVersion: number | null;
  createdAt: string;
}
