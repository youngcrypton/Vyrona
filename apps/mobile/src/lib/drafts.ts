import { createMMKV, type MMKV } from 'react-native-mmkv'

const DRAFT_PREFIX = 'vyrona.room.draft.'
const PENDING_INVITE_KEY = 'vyrona.pending.invite_code'

let mmkv: MMKV | null = null
try {
  mmkv = createMMKV({ id: 'vyrona-prefs' })
} catch {
  mmkv = null
}

const memoryFallback = new Map<string, string>()
let pendingInviteFallback: string | null = null

export function setPendingInviteCode(code: string): void {
  const clean = code.trim()
  if (!clean) return
  pendingInviteFallback = clean
  try {
    mmkv?.set(PENDING_INVITE_KEY, clean)
  } catch {
    // ignore
  }
}

export function consumePendingInviteCode(): string | null {
  let code: string | null = pendingInviteFallback
  try {
    const stored = mmkv?.getString(PENDING_INVITE_KEY)
    if (stored && stored.trim()) {
      code = stored.trim()
    }
    mmkv?.remove(PENDING_INVITE_KEY)
  } catch {
    try {
      mmkv?.set(PENDING_INVITE_KEY, '')
    } catch {
      // ignore
    }
  }
  pendingInviteFallback = null
  return code && code.length > 0 ? code : null
}

export function getRoomDraft(roomId: string): string {
  if (!roomId) return ''
  try {
    const val = mmkv?.getString(`${DRAFT_PREFIX}${roomId}`)
    if (typeof val === 'string') return val
  } catch {
    // ignore storage errors
  }
  return memoryFallback.get(roomId) ?? ''
}

export function setRoomDraft(roomId: string, text: string): void {
  if (!roomId) return
  if (!text || text.trim().length === 0) {
    clearRoomDraft(roomId)
    return
  }
  memoryFallback.set(roomId, text)
  try {
    mmkv?.set(`${DRAFT_PREFIX}${roomId}`, text)
  } catch {
    // ignore storage errors
  }
}

export function clearRoomDraft(roomId: string): void {
  if (!roomId) return
  memoryFallback.delete(roomId)
  try {
    mmkv?.remove(`${DRAFT_PREFIX}${roomId}`)
  } catch {
    try {
      mmkv?.set(`${DRAFT_PREFIX}${roomId}`, '')
    } catch {
      // ignore
    }
  }
}

export function formatLastSeenRelative(iso: string | null | undefined): string | null {
  if (!iso) return null
  const ms = Date.parse(iso)
  if (Number.isNaN(ms)) return null
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000))
  if (diffSec < 60) return 'last seen just now'
  const diffMin = Math.floor(diffSec / 60)
  if (diffMin < 60) return `last seen ${diffMin}m ago`
  const diffHr = Math.floor(diffMin / 60)
  if (diffHr < 24) return `last seen ${diffHr}h ago`
  const dt = new Date(ms)
  return `last seen ${dt.toLocaleDateString([], { month: 'short', day: 'numeric' })}`
}
