export interface ForwardedFromMetadata {
  roomId: string;
  roomName: string;
  senderLabel: string;
  originalMessageId: string;
}

const MIN_SCHEDULE_LEAD_MS = 60 * 1000; // 1 minute
const MAX_SCHEDULE_LEAD_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

export function canEditMessage(params: {
  senderWallet: string | null | undefined;
  actorWallet: string | null | undefined;
  kind: string;
}): { ok: true } | { ok: false; status: 400 | 403; code: string; message: string } {
  if (!params.actorWallet || !params.senderWallet || params.senderWallet !== params.actorWallet) {
    return {
      ok: false,
      status: 403,
      code: 'FORBIDDEN',
      message: 'You can only edit your own messages.',
    };
  }
  if (params.kind !== 'text') {
    return {
      ok: false,
      status: 400,
      code: 'NOT_EDITABLE',
      message: 'Only standard text messages can be edited.',
    };
  }
  return { ok: true };
}

export function canDeleteMessage(params: {
  senderWallet: string | null | undefined;
  actorWallet: string | null | undefined;
  roomKind: 'channel' | 'group' | 'dm';
  roomCreatedBy: string | null | undefined;
  actorRole: string | null | undefined;
}): boolean {
  if (!params.actorWallet) return false;
  if (params.senderWallet && params.senderWallet === params.actorWallet) {
    return true;
  }
  if (params.roomKind === 'dm') {
    return false;
  }
  if (params.roomCreatedBy && params.roomCreatedBy === params.actorWallet) {
    return true;
  }
  return params.actorRole === 'owner' || params.actorRole === 'mod';
}

export function validateScheduledFor(
  rawIso: string | null | undefined,
  nowMs: number = Date.now(),
): { ok: true; iso: string } | { ok: false; message: string } {
  if (!rawIso || typeof rawIso !== 'string') {
    return { ok: false, message: 'Scheduled timestamp must be a valid ISO date string.' };
  }
  const parsedMs = Date.parse(rawIso);
  if (Number.isNaN(parsedMs)) {
    return { ok: false, message: 'Scheduled timestamp is invalid.' };
  }
  const delta = parsedMs - nowMs;
  if (delta < MIN_SCHEDULE_LEAD_MS) {
    return { ok: false, message: 'Scheduled time must be at least 1 minute in the future.' };
  }
  if (delta > MAX_SCHEDULE_LEAD_MS) {
    return { ok: false, message: 'Scheduled time cannot be more than 30 days in the future.' };
  }
  return { ok: true, iso: new Date(parsedMs).toISOString() };
}

export function buildForwardedFromMetadata(params: {
  roomId: string;
  roomName: string;
  senderLabel: string;
  originalMessageId: string;
}): ForwardedFromMetadata {
  return {
    roomId: params.roomId,
    roomName: params.roomName.trim() || 'Chat',
    senderLabel: params.senderLabel.trim() || 'Vyrona User',
    originalMessageId: params.originalMessageId,
  };
}

/**
 * Mutual Vyrona Read Receipt privacy:
 * If EITHER the viewer or the peer has disabled Read Receipts, return null.
 */
export function resolveEffectiveReadReceipt(params: {
  viewerReadReceiptsEnabled: boolean | null | undefined;
  peerReadReceiptsEnabled: boolean | null | undefined;
  peerLastReadAt: string | null | undefined;
}): string | null {
  if (params.viewerReadReceiptsEnabled === false) return null;
  if (params.peerReadReceiptsEnabled === false) return null;
  return params.peerLastReadAt ?? null;
}

/**
 * Mutual Last Seen privacy:
 * Returns peer's last_seen_at only if peer enabled last_seen_enabled (and viewer did too).
 */
export function resolveEffectiveLastSeen(params: {
  viewerLastSeenEnabled?: boolean | null;
  peerLastSeenEnabled: boolean | null | undefined;
  peerLastSeenAt: string | null | undefined;
}): string | null {
  if (params.viewerLastSeenEnabled === false) return null;
  if (params.peerLastSeenEnabled === false) return null;
  return params.peerLastSeenAt ?? null;
}

export function isMessageDispatched(row: {
  scheduled_for?: string | null;
  dispatched_at?: string | null;
}): boolean {
  return row.scheduled_for == null || row.dispatched_at != null;
}
