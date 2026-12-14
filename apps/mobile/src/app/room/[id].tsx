import Ionicons from '@expo/vector-icons/Ionicons'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import * as Linking from 'expo-linking'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react'
import {
  ActivityIndicator,
  Dimensions,
  FlatList,
  Image,
  KeyboardAvoidingView,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Svg, { Defs, Path, Pattern, Rect } from 'react-native-svg'

import { AlphaCallCard } from '@/components/AlphaCallCard'
import { BotManagerSheet } from '@/components/BotManagerSheet'
import { CameraAvatarCaptureModal } from '@/components/CameraAvatarCaptureModal'
import { CreatePollSheet } from '@/components/CreatePollSheet'
import { EditRoomSheet } from '@/components/EditRoomSheet'
import { FileMessageBubble } from '@/components/FileMessageBubble'
import { ForwardMessageSheet } from '@/components/ForwardMessageSheet'
import { InlineBotButtons } from '@/components/InlineBotButtons'
import { ModerationSheet } from '@/components/ModerationSheet'
import { PollCard } from '@/components/PollCard'
import { CURATED_REACTION_KEYS, ReactionGlyph } from '@/components/ReactionGlyph'
import { RoomInfoSheet } from '@/components/RoomInfoSheet'
import { ScheduleMessageSheet } from '@/components/ScheduleMessageSheet'
import { TipSheet } from '@/components/TipSheet'
import { TokenCard } from '@/components/TokenCard'
import { UserProfileModal } from '@/components/UserProfileModal'
import { VoiceMessageBubble } from '@/components/VoiceMessageBubble'
import { VoiceRecorderBar } from '@/components/VoiceRecorderBar'
import { useVyronaAuth } from '@/features/auth/auth-context'
import {
  VOICE_MAX_DURATION_MS,
  pickDocumentForChat,
  startVoiceRecordingSession,
  stopActiveVoicePlayback,
  type VoiceRecordingHandle,
} from '@/features/media/native-media'
import { pickGalleryAvatar } from '@/features/media/pick-gallery-avatar'
import {
  blockUserWallet,
  cancelScheduledMessage,
  createRoomPoll,
  deleteRoomMessage,
  editRoomMessage,
  fetchAlphaCalls,
  fetchRoomMessages,
  fetchScheduledMessages,
  forwardRoomMessage,
  invokeBotCallback,
  markRoomRead,
  openDmRoom,
  pinRoomMessage,
  reportContent,
  requestMediaUploadUrl,
  sendRoomMessage,
  toggleMessageReaction,
  updateRoomSettings,
  uploadBytesToSignedUrl,
  voteOnPoll,
  type AlphaCallDTO,
  type MessageDTO,
} from '@/lib/api'
import { clearRoomDraft, formatLastSeenRelative, getRoomDraft, setRoomDraft } from '@/lib/drafts'
import { getSupabaseRealtimeClient } from '@/lib/supabase'
import { markRoomSeenNow, useVyronaTheme } from '@/theme/vyrona-theme'

type TimelineItem =
  | { type: 'date'; id: string; label: string }
  | { type: 'message'; id: string; message: MessageDTO }

function senderLabel(msg: MessageDTO): string {
  if (msg.kind === 'system') return 'Vyrona'
  if (msg.senderSkrDomain) return msg.senderSkrDomain
  if (msg.senderDisplayName) return msg.senderDisplayName
  if (msg.senderWallet) return `${msg.senderWallet.slice(0, 4)}…${msg.senderWallet.slice(-4)}`
  return 'Vyrona Feed'
}

function formatMessageTime(iso: string): string {
  const dt = new Date(iso)
  if (Number.isNaN(dt.getTime())) return ''
  return dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

function formatDatePill(iso: string): string {
  const dt = new Date(iso)
  if (Number.isNaN(dt.getTime())) return ''
  const now = new Date()
  const dayStart = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate()).getTime()
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const diffDays = Math.round((todayStart - dayStart) / (1000 * 60 * 60 * 24))
  if (diffDays === 0) return 'Today'
  if (diffDays === 1) return 'Yesterday'
  return dt.toLocaleDateString([], { month: 'short', day: 'numeric' })
}

function dayKey(iso: string): string {
  const dt = new Date(iso)
  if (Number.isNaN(dt.getTime())) return ''
  return `${dt.getFullYear()}-${dt.getMonth()}-${dt.getDate()}`
}

function ChatDeltaWallpaper({ isNight }: { isNight: boolean }) {
  const bg = isNight ? '#06070A' : '#ECEAF3'
  const stroke = isNight ? '#9945FF' : '#7C3AED'
  const strokeOpacity = isNight ? 0.065 : 0.075

  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: bg }]}>
      <Svg width="100%" height="100%">
        <Defs>
          <Pattern id="vyronaDeltaTile" width="64" height="64" patternUnits="userSpaceOnUse">
            <Path
              d="M16 14 L26 32 L16 27 L6 32 Z"
              fill="none"
              stroke={stroke}
              strokeOpacity={strokeOpacity}
              strokeWidth={1.1}
            />
            <Path
              d="M48 44 L56 58 L48 54 L40 58 Z"
              fill="none"
              stroke={stroke}
              strokeOpacity={strokeOpacity * 0.85}
              strokeWidth={1}
            />
          </Pattern>
        </Defs>
        <Rect width="100%" height="100%" fill="url(#vyronaDeltaTile)" />
      </Svg>
    </View>
  )
}

export default function ChatThreadScreen() {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { id } = useLocalSearchParams<{ id: string }>()
  const roomId = typeof id === 'string' ? id : ''
  const queryClient = useQueryClient()
  const { token, user } = useVyronaAuth()
  const { chrome, colors, isNight, typography } = useVyronaTheme()

  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState<string | null>(null)
  const [statusNotice, setStatusNotice] = useState<string | null>(null)
  const [replyTo, setReplyTo] = useState<MessageDTO | null>(null)
  const [editingMsg, setEditingMsg] = useState<MessageDTO | null>(null)
  const [attachOpen, setAttachOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [roomInfoOpen, setRoomInfoOpen] = useState(false)
  const [editRoomOpen, setEditRoomOpen] = useState(false)
  const [botManagerOpen, setBotManagerOpen] = useState(false)
  const [pollSheetOpen, setPollSheetOpen] = useState(false)
  const [profileTargetWallet, setProfileTargetWallet] = useState<string | null>(null)
  const [activeTopicId, setActiveTopicId] = useState<string | null>(null)
  const [pendingMediaUri, setPendingMediaUri] = useState<string | null>(null)
  const [photoCameraOpen, setPhotoCameraOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [forwardTarget, setForwardTarget] = useState<MessageDTO | null>(null)
  const [scheduleOpen, setScheduleOpen] = useState(false)
  const [pinnedCycleIdx, setPinnedCycleIdx] = useState(0)
  const [typingLabels, setTypingLabels] = useState<string[]>([])
  const [onlineWallets, setOnlineWallets] = useState<Set<string>>(new Set())
  const [actionTarget, setActionTarget] = useState<MessageDTO | null>(null)
  const [reactionPicker, setReactionPicker] = useState<{
    message: MessageDTO
    top: number
    alignRight: boolean
  } | null>(null)
  const [modTarget, setModTarget] = useState<MessageDTO | null>(null)
  const [tipTarget, setTipTarget] = useState<{ wallet: string; label: string } | null>(null)
  const [liveRoiMap, setLiveRoiMap] = useState<
    Record<string, { currentPriceUsd: number; currentRoiPct: number; lpWarning: boolean }>
  >({})
  const [isRecordingVoice, setIsRecordingVoice] = useState(false)
  const [recordElapsedMs, setRecordElapsedMs] = useState(0)
  const [isCancellingRecord, setIsCancellingRecord] = useState(false)
  const [uploadingAttachment, setUploadingAttachment] = useState<{
    kind: 'voice' | 'file'
    label: string
  } | null>(null)
  const [failedAttachment, setFailedAttachment] = useState<{
    kind: 'voice' | 'file'
    fileName: string
    mimeType: string
    sizeBytes: number
    durationMs: number | null
    bytes: Blob | ArrayBuffer
  } | null>(null)

  const listRef = useRef<FlatList<TimelineItem> | null>(null)
  const lastTapRef = useRef<{ id: string; time: number }>({ id: '', time: 0 })
  const bubbleRefs = useRef<Record<string, ComponentRef<typeof View> | null>>({})
  const roomChannelRef = useRef<ReturnType<NonNullable<ReturnType<typeof getSupabaseRealtimeClient>>['channel']> | null>(null)
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const lastReadSentMsgIdRef = useRef<string>('')
  const voiceHandleRef = useRef<VoiceRecordingHandle | null>(null)
  const voiceTimerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const voiceStartMsRef = useRef<number>(0)
  const voiceCancellingRef = useRef<boolean>(false)
  const voiceReleasedEarlyRef = useRef<boolean>(false)
  const voiceStartingRef = useRef<boolean>(false)

  // Stop active voice playback & release any open recorder when leaving room
  useEffect(() => {
    return () => {
      stopActiveVoicePlayback()
      if (voiceTimerRef.current) {
        clearInterval(voiceTimerRef.current)
        voiceTimerRef.current = null
      }
      if (voiceHandleRef.current) {
        void voiceHandleRef.current.cancel()
        voiceHandleRef.current = null
      }
    }
  }, [roomId])

  // Restore saved draft when switching rooms
  useEffect(() => {
    if (!roomId) return
    setDraft(getRoomDraft(roomId))
    setEditingMsg(null)
    setReplyTo(null)
    setActiveTopicId(null)
    setPendingMediaUri(null)
    setPinnedCycleIdx(0)
    lastReadSentMsgIdRef.current = ''
  }, [roomId])

  // Debounce in-room search query
  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(searchOpen ? searchQuery.trim() : '')
    }, 250)
    return () => clearTimeout(t)
  }, [searchOpen, searchQuery])

  const threadQuery = useQuery({
    queryKey: ['room-messages', roomId, token ?? 'anon', debouncedSearch, activeTopicId ?? 'all'],
    queryFn: () => fetchRoomMessages(roomId, token, debouncedSearch || null, activeTopicId),
    enabled: Boolean(roomId),
    refetchInterval: debouncedSearch ? false : 8_000,
  })

  const scheduledQuery = useQuery({
    queryKey: ['room-scheduled', roomId, token],
    queryFn: () => fetchScheduledMessages(token!, roomId),
    enabled: Boolean(roomId && token),
    refetchInterval: 30_000,
  })

  const callsQuery = useQuery({
    queryKey: ['alpha-calls', 'room', roomId],
    queryFn: () => fetchAlphaCalls({ roomId, limit: 50 }),
    enabled: Boolean(roomId),
    refetchInterval: 20_000,
  })

  useEffect(() => {
    const msgs = threadQuery.data?.messages
    if (roomId && msgs && msgs.length > 0 && !debouncedSearch) {
      const latest = msgs[msgs.length - 1]
      markRoomSeenNow(roomId, latest.createdAt)
      if (token && latest.id !== lastReadSentMsgIdRef.current) {
        lastReadSentMsgIdRef.current = latest.id
        void markRoomRead(token, roomId).catch(() => {})
      }
    }
  }, [debouncedSearch, roomId, threadQuery.data?.messages, token])

  const selfPresenceLabel =
    user?.displayName ??
    user?.skrDomain ??
    (user?.walletAddress ? `${user.walletAddress.slice(0, 4)}…${user.walletAddress.slice(-4)}` : 'Guest')

  useEffect(() => {
    if (!roomId) return
    const supabase = getSupabaseRealtimeClient()
    if (!supabase) return

    const presenceKey = user?.walletAddress || `guest-${Math.random().toString(36).slice(2, 8)}`
    const roomChannel = supabase
      .channel(`room:${roomId}`, {
        config: { presence: { key: presenceKey } },
      })
      .on('broadcast', { event: 'message:new' }, () => {
        void queryClient.invalidateQueries({ queryKey: ['room-messages', roomId] })
        void queryClient.invalidateQueries({ queryKey: ['alpha-calls', 'room', roomId] })
        void queryClient.invalidateQueries({ queryKey: ['room-scheduled', roomId] })
      })
      .on('broadcast', { event: 'message:edit' }, () => {
        void queryClient.invalidateQueries({ queryKey: ['room-messages', roomId] })
      })
      .on('broadcast', { event: 'message:delete' }, () => {
        void queryClient.invalidateQueries({ queryKey: ['room-messages', roomId] })
      })
      .on('broadcast', { event: 'reaction:update' }, () => {
        void queryClient.invalidateQueries({ queryKey: ['room-messages', roomId] })
      })
      .on('broadcast', { event: 'read:update' }, () => {
        void queryClient.invalidateQueries({ queryKey: ['room-messages', roomId] })
      })
      .on('broadcast', { event: 'poll:update' }, () => {
        void queryClient.invalidateQueries({ queryKey: ['room-messages', roomId] })
      })
      .on('presence', { event: 'sync' }, () => {
        const state = roomChannel.presenceState<{
          wallet?: string
          label?: string
          typing?: boolean
          lastSeenEnabled?: boolean
        }>()
        const typers: string[] = []
        const online = new Set<string>()
        for (const metas of Object.values(state)) {
          for (const meta of metas) {
            if (!meta?.wallet || meta.wallet === user?.walletAddress) continue
            if (meta.lastSeenEnabled !== false) {
              online.add(meta.wallet)
            }
            if (meta.typing && meta.label && !typers.includes(meta.label)) {
              typers.push(meta.label)
            }
          }
        }
        setTypingLabels(typers)
        setOnlineWallets(online)
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED' && user?.walletAddress) {
          void roomChannel.track({
            wallet: user.walletAddress,
            label: selfPresenceLabel,
            typing: false,
            lastSeenEnabled: user.lastSeenEnabled !== false,
          })
        }
      })

    roomChannelRef.current = roomChannel

    const ticksChannel = supabase
      .channel('market:ticks')
      .on('broadcast', { event: 'call:roi' }, (payload) => {
        const updates = (
          payload?.payload as {
            updates?: Array<{
              callId: string
              currentPriceUsd: number
              currentRoiPct: number
              lpWarning: boolean
            }>
          }
        )?.updates
        if (!Array.isArray(updates)) return
        setLiveRoiMap((prev) => {
          const next = { ...prev }
          for (const u of updates) {
            next[u.callId] = {
              currentPriceUsd: u.currentPriceUsd,
              currentRoiPct: u.currentRoiPct,
              lpWarning: u.lpWarning,
            }
          }
          return next
        })
      })
      .subscribe()

    return () => {
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current)
      roomChannelRef.current = null
      void supabase.removeChannel(roomChannel)
      void supabase.removeChannel(ticksChannel)
    }
  }, [queryClient, roomId, selfPresenceLabel, user?.lastSeenEnabled, user?.walletAddress])

  const room = threadQuery.data?.room
  const messages = threadQuery.data?.messages ?? []
  const topics = threadQuery.data?.topics ?? []
  const roomBots = threadQuery.data?.bots ?? []
  const peerLastReadAt = threadQuery.data?.peerLastReadAt ?? null
  const peerLastSeenAt = threadQuery.data?.peerLastSeenAt ?? room?.peerLastSeenAt ?? null
  const pendingScheduled = scheduledQuery.data?.scheduled ?? []
  const isAnnouncementsBlocked = Boolean(room?.announcementsOnly && !room?.canEdit)

  const slashSuggestions = useMemo(() => {
    const trimmed = draft.trimStart()
    // Show slash command selector whenever user starts typing '/' (hide once space + args follow)
    if (!trimmed.startsWith('/') || editingMsg || trimmed.includes(' ')) return []
    const prefix = trimmed.toLowerCase()
    const list: Array<{ command: string; description: string; botHandle: string }> = []
    const seen = new Set<string>()

    const builtinFallbackCommands = [
      { command: '/price', description: 'Live Solana token price card (e.g. /price SOL)', botHandle: 'vyronaintelbot' },
      { command: '/chart', description: 'Live 7-day price chart card (e.g. /chart SKR)', botHandle: 'vyronaintelbot' },
      { command: '/holders', description: 'Top Solana holder breakdown & authorities', botHandle: 'vyronaintelbot' },
      { command: '/rwa', description: 'Live CoinGecko RWA / xStocks card (e.g. /rwa nvda)', botHandle: 'vyronaintelbot' },
      { command: '/alert', description: 'Create price alert (/alert SKR 0.05)', botHandle: 'vyronaintelbot' },
      { command: '/poll', description: 'Create live poll (/poll Question? | Yes | No)', botHandle: 'vyronaintelbot' },
      { command: '/help', description: 'List active Vyrona bot commands', botHandle: 'vyronaintelbot' },
    ]

    for (const bot of roomBots) {
      for (const cmd of bot.commands ?? []) {
        const key = `${bot.handle}:${cmd.command.toLowerCase()}`
        if (!seen.has(key) && cmd.command.toLowerCase().startsWith(prefix)) {
          seen.add(key)
          list.push({
            command: cmd.command,
            description: cmd.description,
            botHandle: bot.handle,
          })
        }
      }
    }

    for (const cmd of builtinFallbackCommands) {
      const key = `${cmd.botHandle}:${cmd.command.toLowerCase()}`
      if (!seen.has(key) && cmd.command.toLowerCase().startsWith(prefix)) {
        seen.add(key)
        list.push(cmd)
      }
    }

    return list.slice(0, 8)
  }, [draft, editingMsg, roomBots])

  const timeline = useMemo<TimelineItem[]>(() => {
    const items: TimelineItem[] = []
    let prevDay = ''
    for (const msg of messages) {
      const key = dayKey(msg.createdAt)
      if (key && key !== prevDay) {
        items.push({ type: 'date', id: `date-${key}`, label: formatDatePill(msg.createdAt) })
        prevDay = key
      }
      items.push({ type: 'message', id: msg.id, message: msg })
    }
    return items
  }, [messages])

  const callByMessageId = useMemo(
    () => new Map<string, AlphaCallDTO>((callsQuery.data?.calls ?? []).map((c) => [c.messageId, c])),
    [callsQuery.data?.calls],
  )
  const messageById = useMemo(() => new Map(messages.map((m) => [m.id, m])), [messages])
  const pinnedMessages = useMemo(
    () => messages.filter((m) => m.id === room?.pinnedMessageId || m.isPinned),
    [messages, room?.pinnedMessageId],
  )
  const activePinnedMsg =
    pinnedMessages.length > 0 ? pinnedMessages[pinnedCycleIdx % pinnedMessages.length] : null
  const isSgtBlocked = Boolean(room?.isSgtGated && !user?.hasSgt)

  const peerIsOnline = Boolean(
    room?.kind === 'dm' &&
      room.peerWallet &&
      user?.lastSeenEnabled !== false &&
      onlineWallets.has(room.peerWallet),
  )

  const roomSubtitleInfo = useMemo(() => {
    if (typingLabels.length > 0) {
      const who = typingLabels.length === 1 ? typingLabels[0] : `${typingLabels.length} people`
      return { text: `${who} is typing…`, accent: true }
    }
    if (peerIsOnline) {
      return { text: 'online', accent: true }
    }
    if (room?.kind === 'dm' && peerLastSeenAt) {
      const rel = formatLastSeenRelative(peerLastSeenAt)
      if (rel) return { text: rel, accent: false }
    }
    const base = room?.isSgtGated
      ? 'Verified Seeker room'
      : room?.kind === 'channel'
        ? 'Public channel'
        : room?.kind === 'dm'
          ? 'Direct message'
          : 'Group room'
    return { text: base, accent: false }
  }, [peerIsOnline, peerLastSeenAt, room?.isSgtGated, room?.kind, typingLabels])

  const roomMonogram = useMemo(() => {
    const raw = (room?.title ?? 'VY').replace(/^[#@]/, '').replace(/^DM\s*·\s*/i, '').trim()
    return raw.slice(0, 2).toUpperCase() || 'VY'
  }, [room?.title])

  function showNotice(msg: string) {
    setStatusNotice(msg)
    setTimeout(() => {
      setStatusNotice((curr) => (curr === msg ? null : curr))
    }, 2800)
  }

  function broadcastTyping(isTyping: boolean) {
    if (!user?.walletAddress || !roomChannelRef.current) return
    void roomChannelRef.current.track({
      wallet: user.walletAddress,
      label: selfPresenceLabel,
      typing: isTyping,
      lastSeenEnabled: user.lastSeenEnabled !== false,
    })
  }

  function handleDraftChange(nextText: string) {
    setDraft(nextText)
    if (!editingMsg && roomId) {
      setRoomDraft(roomId, nextText)
    }
    if (token && user?.walletAddress) {
      broadcastTyping(nextText.trim().length > 0)
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current)
      if (nextText.trim().length > 0) {
        typingTimerRef.current = setTimeout(() => {
          broadcastTyping(false)
        }, 2_500)
      }
    }
  }

  function handleJumpToPinned() {
    if (!activePinnedMsg) return
    const targetIdx = timeline.findIndex(
      (row) => row.type === 'message' && row.message.id === activePinnedMsg.id,
    )
    if (targetIdx >= 0 && listRef.current) {
      try {
        listRef.current.scrollToIndex({ index: targetIdx, animated: true, viewPosition: 0.35 })
      } catch {
        // Handled by onScrollToIndexFailed
      }
    }
    if (pinnedMessages.length > 1) {
      setPinnedCycleIdx((idx) => (idx + 1) % pinnedMessages.length)
    }
  }

  async function handlePickChatPhoto() {
    setAttachOpen(false)
    setSendError(null)
    const res = await pickGalleryAvatar()
    if (res.status === 'ok') {
      setPendingMediaUri(res.dataUri)
    } else if (res.status === 'error') {
      // Fallback gracefully to camera capture modal if gallery native module is unavailable
      setPhotoCameraOpen(true)
    }
  }

  async function uploadAndSendAttachment(payload: {
    kind: 'voice' | 'file'
    fileName: string
    mimeType: string
    sizeBytes: number
    durationMs: number | null
    bytes: Blob | ArrayBuffer
  }) {
    if (!token || !roomId) return
    setSendError(null)
    setFailedAttachment(null)
    setUploadingAttachment({
      kind: payload.kind,
      label:
        payload.kind === 'voice'
          ? 'Uploading voice message…'
          : `Uploading ${payload.fileName}…`,
    })
    try {
      const signed = await requestMediaUploadUrl(token, {
        roomId,
        kind: payload.kind,
        mimeType: payload.mimeType,
        sizeBytes: payload.sizeBytes,
        fileName: payload.fileName,
        durationMs: payload.durationMs,
      })

      await uploadBytesToSignedUrl(signed.signedUploadUrl, payload.bytes, signed.mimeType)

      await sendRoomMessage(token, roomId, {
        body: payload.kind === 'voice' ? 'Voice message' : signed.sanitizedFileName,
        replyToId: replyTo?.id ?? null,
        topicId: activeTopicId,
        attachment: {
          storagePath: signed.storagePath,
          kind: payload.kind,
          mimeType: signed.mimeType,
          sizeBytes: payload.sizeBytes,
          fileName: signed.sanitizedFileName,
          durationMs: payload.durationMs,
        },
      })

      setReplyTo(null)
      setAttachOpen(false)
      await queryClient.invalidateQueries({ queryKey: ['room-messages', roomId] })
      await queryClient.invalidateQueries({ queryKey: ['room-shared', roomId] })
      await queryClient.invalidateQueries({ queryKey: ['rooms'] })
    } catch (err) {
      setFailedAttachment(payload)
      setSendError(
        err instanceof Error ? err.message : 'Attachment upload failed. Tap Retry to try again.',
      )
    } finally {
      setUploadingAttachment(null)
    }
  }

  async function handlePickDocumentFile() {
    setAttachOpen(false)
    setSendError(null)
    const res = await pickDocumentForChat()
    if (res.status === 'cancelled') return
    if (res.status === 'unavailable' || res.status === 'error') {
      setSendError(res.message)
      return
    }
    await uploadAndSendAttachment({
      kind: 'file',
      fileName: res.file.fileName,
      mimeType: res.file.mimeType,
      sizeBytes: res.file.sizeBytes,
      durationMs: null,
      bytes: res.file.bytes,
    })
  }

  function clearVoiceTimer() {
    if (voiceTimerRef.current) {
      clearInterval(voiceTimerRef.current)
      voiceTimerRef.current = null
    }
  }

  async function finishVoiceRecording(cancelled: boolean) {
    clearVoiceTimer()
    setIsRecordingVoice(false)
    setIsCancellingRecord(false)
    setRecordElapsedMs(0)
    voiceCancellingRef.current = false

    const handle = voiceHandleRef.current
    voiceHandleRef.current = null
    if (!handle) return

    if (cancelled) {
      await handle.cancel()
      showNotice('Voice recording cancelled')
      return
    }

    const collected = await handle.stopAndCollect()
    if (collected.status === 'too_short') {
      showNotice('Hold the mic button to record a voice note')
      return
    }
    if (collected.status === 'error') {
      setSendError(collected.message)
      return
    }

    await uploadAndSendAttachment({
      kind: 'voice',
      fileName: collected.note.fileName,
      mimeType: collected.note.mimeType,
      sizeBytes: collected.note.sizeBytes,
      durationMs: collected.note.durationMs,
      bytes: collected.note.bytes,
    })
  }

  async function beginVoiceRecording() {
    if (!token || uploadingAttachment || voiceStartingRef.current || voiceHandleRef.current) return
    voiceStartingRef.current = true
    voiceReleasedEarlyRef.current = false
    voiceCancellingRef.current = false
    setSendError(null)
    setAttachOpen(false)

    try {
      const started = await startVoiceRecordingSession()
      if (started.status !== 'recording') {
        setSendError(started.message)
        return
      }

      if (voiceReleasedEarlyRef.current) {
        await started.handle.cancel()
        showNotice('Hold the mic button to record a voice note')
        return
      }

      voiceHandleRef.current = started.handle
      voiceStartMsRef.current = Date.now()
      setIsRecordingVoice(true)
      setIsCancellingRecord(false)
      setRecordElapsedMs(0)

      clearVoiceTimer()
      voiceTimerRef.current = setInterval(() => {
        const elapsed = Date.now() - voiceStartMsRef.current
        setRecordElapsedMs(Math.min(VOICE_MAX_DURATION_MS, elapsed))
        if (elapsed >= VOICE_MAX_DURATION_MS) {
          void finishVoiceRecording(false)
        }
      }, 150)
    } finally {
      voiceStartingRef.current = false
    }
  }

  const micHandlersRef = useRef({
    begin: beginVoiceRecording,
    finish: finishVoiceRecording,
  })
  micHandlersRef.current = {
    begin: beginVoiceRecording,
    finish: finishVoiceRecording,
  }

  const micPanResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: () => {
          void micHandlersRef.current.begin()
        },
        onPanResponderMove: (_evt, gestureState) => {
          if (!voiceHandleRef.current) return
          const shouldCancel = gestureState.dx < -72
          if (shouldCancel !== voiceCancellingRef.current) {
            voiceCancellingRef.current = shouldCancel
            setIsCancellingRecord(shouldCancel)
          }
        },
        onPanResponderRelease: () => {
          if (voiceStartingRef.current && !voiceHandleRef.current) {
            voiceReleasedEarlyRef.current = true
            return
          }
          void micHandlersRef.current.finish(voiceCancellingRef.current)
        },
        onPanResponderTerminate: () => {
          if (voiceStartingRef.current && !voiceHandleRef.current) {
            voiceReleasedEarlyRef.current = true
            return
          }
          void micHandlersRef.current.finish(true)
        },
      }),
    [],
  )

  async function refreshAttachmentSignedUrl(messageId: string): Promise<string | null> {
    const res = await threadQuery.refetch()
    const match = res.data?.messages?.find((m) => m.id === messageId)
    return match?.metadata?.attachment?.signedUrl ?? null
  }

  async function handleSend() {
    const hasContent = Boolean(draft.trim() || pendingMediaUri)
    if (!token || !hasContent || sending) return
    setSending(true)
    setSendError(null)
    broadcastTyping(false)
    try {
      if (editingMsg) {
        await editRoomMessage(token, roomId, editingMsg.id, draft.trim())
        setEditingMsg(null)
        setDraft(getRoomDraft(roomId))
        showNotice('Message edited')
      } else {
        await sendRoomMessage(token, roomId, {
          body: draft.trim(),
          replyToId: replyTo?.id ?? null,
          topicId: activeTopicId,
          mediaUrl: pendingMediaUri,
        })
        setDraft('')
        clearRoomDraft(roomId)
        setPendingMediaUri(null)
        setReplyTo(null)
        setAttachOpen(false)
      }
      await queryClient.invalidateQueries({ queryKey: ['room-messages', roomId] })
      await queryClient.invalidateQueries({ queryKey: ['rooms'] })
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'Could not send message')
    } finally {
      setSending(false)
    }
  }

  async function handleScheduleSend(scheduledForIso: string) {
    if (!token || !draft.trim()) throw new Error('Type a message first')
    broadcastTyping(false)
    await sendRoomMessage(token, roomId, {
      body: draft.trim(),
      replyToId: replyTo?.id ?? null,
      topicId: activeTopicId,
      scheduledFor: scheduledForIso,
    })
    setDraft('')
    clearRoomDraft(roomId)
    setReplyTo(null)
    setAttachOpen(false)
    await queryClient.invalidateQueries({ queryKey: ['room-scheduled', roomId] })
    showNotice('Message scheduled')
  }

  async function handleVotePoll(pollId: string, optionIndex: number) {
    if (!token) {
      router.push('/auth')
      return
    }
    try {
      await voteOnPoll(token, pollId, optionIndex)
      await queryClient.invalidateQueries({ queryKey: ['room-messages', roomId] })
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'Could not submit vote')
    }
  }

  async function handleBotCallback(params: {
    botId: string
    messageId: string
    callbackData: string
  }) {
    if (!token) {
      router.push('/auth')
      return
    }
    try {
      await invokeBotCallback(token, {
        roomId,
        messageId: params.messageId,
        botId: params.botId,
        callbackData: params.callbackData,
      })
      await queryClient.invalidateQueries({ queryKey: ['room-messages', roomId] })
      showNotice('Bot action completed')
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'Bot action failed')
    }
  }

  async function handleSelectSlashCommand(cmd: string) {
    if (cmd === '/help' && token && !sending) {
      setSending(true)
      try {
        await sendRoomMessage(token, roomId, { body: '/help', topicId: activeTopicId })
        setDraft('')
        clearRoomDraft(roomId)
        await queryClient.invalidateQueries({ queryKey: ['room-messages', roomId] })
      } catch (err) {
        setSendError(err instanceof Error ? err.message : 'Could not run /help')
      } finally {
        setSending(false)
      }
      return
    }
    handleDraftChange(`${cmd} `)
  }

  async function handleDeleteMessage(msg: MessageDTO) {
    if (!token) return
    setSendError(null)
    try {
      await deleteRoomMessage(token, roomId, msg.id)
      if (editingMsg?.id === msg.id) {
        setEditingMsg(null)
        setDraft(getRoomDraft(roomId))
      }
      await queryClient.invalidateQueries({ queryKey: ['room-messages', roomId] })
      await queryClient.invalidateQueries({ queryKey: ['rooms'] })
      showNotice('Message deleted')
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'Could not delete message')
    }
  }

  async function handleReact(messageId: string, emoji: string) {
    if (!token) {
      router.push('/auth')
      return
    }
    try {
      await toggleMessageReaction(token, roomId, messageId, emoji)
      await queryClient.invalidateQueries({ queryKey: ['room-messages', roomId] })
    } catch {
      // Ignore transient reaction toggle error
    }
  }

  async function handlePin(msg: MessageDTO) {
    if (!token) return
    try {
      await pinRoomMessage(token, roomId, msg.id, !msg.isPinned)
      await queryClient.invalidateQueries({ queryKey: ['room-messages', roomId] })
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'Could not update pinned message')
    }
  }

  function openReactionBarForMessage(msg: MessageDTO, isMine: boolean) {
    const windowHeight = Dimensions.get('window').height
    const fallbackTop = Math.max(insets.top + 88, windowHeight * 0.35)
    const node = bubbleRefs.current[msg.id]
    if (node && typeof node.measureInWindow === 'function') {
      node.measureInWindow((_x: number, y: number) => {
        const clampedTop = Math.min(Math.max(y - 58, insets.top + 60), windowHeight - 180)
        setReactionPicker({ message: msg, top: clampedTop, alignRight: isMine })
      })
    } else {
      setReactionPicker({ message: msg, top: fallbackTop, alignRight: isMine })
    }
  }

  function handleBubblePress(msg: MessageDTO, isMine: boolean) {
    const now = Date.now()
    if (lastTapRef.current.id === msg.id && now - lastTapRef.current.time <= 300) {
      lastTapRef.current = { id: '', time: 0 }
      openReactionBarForMessage(msg, isMine)
      return
    }
    lastTapRef.current = { id: msg.id, time: now }
  }

  const translucentBg = isNight ? 'rgba(17, 19, 26, 0.88)' : 'rgba(255, 255, 255, 0.90)'
  const datePillBg = isNight ? 'rgba(17, 19, 26, 0.82)' : 'rgba(255, 255, 255, 0.85)'
  const floatingTopOffset = insets.top + 5
  const headerClearance =
    floatingTopOffset +
    chrome.conversationFloatingTitleCapsuleHeight +
    (topics.length > 0 ? 40 : 0) +
    (activePinnedMsg ? 48 : 0) +
    (searchOpen ? 48 : 0) +
    12
  const actionIsMine = Boolean(actionTarget && user && actionTarget.senderWallet === user.walletAddress)
  const actionCanEdit = Boolean(actionIsMine && actionTarget?.kind === 'text')
  const actionCanDelete = Boolean(
    actionTarget && (actionIsMine || (room?.kind !== 'dm' && room?.canEdit)),
  )

  return (
    <View style={{ flex: 1, backgroundColor: isNight ? '#06070A' : '#ECEAF3' }}>
      <ChatDeltaWallpaper isNight={isNight} />

      {/* Floating Top Chrome (45dp Capsules) */}
      <View
        pointerEvents="box-none"
        style={{
          position: 'absolute',
          top: floatingTopOffset,
          left: 12,
          right: 12,
          zIndex: 20,
          gap: 6,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Pressable
            onPress={() => router.back()}
            accessibilityLabel="Back to chats"
            style={({ pressed }) => ({
              width: chrome.conversationFloatingCircleSize,
              height: chrome.conversationFloatingCircleSize,
              borderRadius: 999,
              backgroundColor: translucentBg,
              borderWidth: 1,
              borderColor: colors.divider,
              alignItems: 'center',
              justifyContent: 'center',
              opacity: pressed ? 0.75 : 1,
            })}
          >
            <Ionicons color={colors.textStrong} name="arrow-back" size={21} />
          </Pressable>

          <Pressable
            onPress={() => setRoomInfoOpen(true)}
            style={({ pressed }) => ({
              flex: 1,
              height: chrome.conversationFloatingTitleCapsuleHeight,
              borderRadius: 999,
              backgroundColor: translucentBg,
              borderWidth: 1,
              borderColor: colors.divider,
              flexDirection: 'row',
              alignItems: 'center',
              paddingHorizontal: 10,
              gap: 10,
              opacity: pressed ? 0.9 : 1,
            })}
          >
            <View
              style={{
                width: 30,
                height: 30,
                borderRadius: 999,
                overflow: 'hidden',
                backgroundColor: room?.isSgtGated ? colors.mintSoft : colors.tabActiveFill,
                borderWidth: 1,
                borderColor: room?.isSgtGated ? colors.mintBorder : colors.outgoingBubbleBorder,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {room?.avatarUrl ||
              (room?.slug &&
                {
                  'seeker-verified-alpha':
                    'https://coin-images.coingecko.com/coins/images/70974/large/seeker-logo.jpg?1764922774',
                  'solana-pulse':
                    'https://coin-images.coingecko.com/coins/images/21629/large/solana.jpg?1696520989',
                  'rwa-xstocks':
                    'https://coin-images.coingecko.com/coins/images/102173743/large/nvidia-tokenized-bStocks-nvdab.png?1781196662',
                }[room.slug]) ? (
                <Image
                  source={{
                    uri:
                      room?.avatarUrl ||
                      ({
                        'seeker-verified-alpha':
                          'https://coin-images.coingecko.com/coins/images/70974/large/seeker-logo.jpg?1764922774',
                        'solana-pulse':
                          'https://coin-images.coingecko.com/coins/images/21629/large/solana.jpg?1696520989',
                        'rwa-xstocks':
                          'https://coin-images.coingecko.com/coins/images/102173743/large/nvidia-tokenized-bStocks-nvdab.png?1781196662',
                      }[room?.slug ?? ''] as string),
                  }}
                  style={{ width: 30, height: 30 }}
                  resizeMode="cover"
                />
              ) : (
                <Text
                  style={[
                    typography.label,
                    {
                      fontSize: 11,
                      color: room?.isSgtGated ? colors.signalMint : colors.primary,
                    },
                  ]}
                >
                  {roomMonogram}
                </Text>
              )}
            </View>

            <View style={{ flex: 1 }}>
              <Text
                style={[
                  typography.label,
                  { fontSize: 16, fontWeight: '700', lineHeight: 19, color: colors.textStrong },
                ]}
                numberOfLines={1}
              >
                {(room?.title ?? 'Chat Room').replace(/^[\s#]+/, '').trim() || 'Chat Room'}
              </Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                <View
                  style={{
                    width: 6,
                    height: 6,
                    borderRadius: 999,
                    backgroundColor: colors.signalMint,
                  }}
                />
                <Text
                  style={[
                    typography.bodySmall,
                    {
                      fontSize: 11,
                      lineHeight: 14,
                      color: roomSubtitleInfo.accent ? colors.signalMint : colors.textSecondary,
                      fontWeight: roomSubtitleInfo.accent ? '500' : '400',
                    },
                  ]}
                  numberOfLines={1}
                >
                  {roomSubtitleInfo.text}
                </Text>
              </View>
            </View>
          </Pressable>

          <Pressable
            onPress={() => setMenuOpen(true)}
            accessibilityLabel="Room options"
            style={({ pressed }) => ({
              width: chrome.conversationFloatingCircleSize,
              height: chrome.conversationFloatingCircleSize,
              borderRadius: 999,
              backgroundColor: translucentBg,
              borderWidth: 1,
              borderColor: colors.divider,
              alignItems: 'center',
              justifyContent: 'center',
              opacity: pressed ? 0.75 : 1,
            })}
          >
            <Ionicons color={colors.textStrong} name="ellipsis-horizontal" size={20} />
          </Pressable>
        </View>

        {/* Optional Horizontal Topics Pill Bar */}
        {topics.length > 0 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 6, paddingVertical: 2 }}
          >
            <Pressable
              onPress={() => setActiveTopicId(null)}
              style={{
                height: 30,
                borderRadius: 999,
                borderWidth: 1,
                borderColor: activeTopicId === null ? colors.primary : colors.divider,
                backgroundColor: activeTopicId === null ? colors.tabActiveFill : translucentBg,
                paddingHorizontal: 12,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Text
                style={[
                  typography.label,
                  { fontSize: 12, color: activeTopicId === null ? colors.primary : colors.textSecondary },
                ]}
              >
                All Topics
              </Text>
            </Pressable>

            {topics.map((topic) => {
              const active = activeTopicId === topic.id
              return (
                <Pressable
                  key={topic.id}
                  onPress={() => setActiveTopicId(active ? null : topic.id)}
                  style={{
                    height: 30,
                    borderRadius: 999,
                    borderWidth: 1,
                    borderColor: active ? topic.color : colors.divider,
                    backgroundColor: active ? colors.tabActiveFill : translucentBg,
                    paddingHorizontal: 11,
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  <View style={{ width: 7, height: 7, borderRadius: 999, backgroundColor: topic.color }} />
                  <Text
                    style={[
                      typography.label,
                      { fontSize: 12, color: active ? colors.textStrong : colors.textSecondary },
                    ]}
                  >
                    {topic.title}
                  </Text>
                </Pressable>
              )
            })}

            {room?.canEdit ? (
              <Pressable
                onPress={() => setRoomInfoOpen(true)}
                style={{
                  height: 30,
                  borderRadius: 999,
                  borderWidth: 1,
                  borderColor: colors.divider,
                  backgroundColor: translucentBg,
                  paddingHorizontal: 10,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 4,
                }}
              >
                <Ionicons color={colors.primary} name="add" size={14} />
                <Text style={[typography.label, { fontSize: 11, color: colors.primary }]}>Topic</Text>
              </Pressable>
            ) : null}
          </ScrollView>
        ) : null}

        {/* Optional Floating 40dp In-Room Search Capsule */}
        {searchOpen ? (
          <View
            style={{
              height: 40,
              borderRadius: 999,
              backgroundColor: translucentBg,
              borderWidth: 1,
              borderColor: colors.divider,
              flexDirection: 'row',
              alignItems: 'center',
              paddingHorizontal: 12,
              gap: 8,
            }}
          >
            <Ionicons color={colors.primary} name="search-outline" size={17} />
            <TextInput
              autoFocus
              style={[
                typography.body,
                { flex: 1, fontSize: 14, lineHeight: 18, paddingVertical: 0, color: colors.textPrimary },
              ]}
              placeholder="Search messages in this chat…"
              placeholderTextColor={colors.textMuted}
              value={searchQuery}
              onChangeText={setSearchQuery}
            />
            {debouncedSearch ? (
              <Text style={[typography.numericTabular, { fontSize: 11, color: colors.textSecondary }]}>
                {messages.length}
              </Text>
            ) : null}
            <Pressable
              onPress={() => {
                setSearchQuery('')
                setDebouncedSearch('')
                setSearchOpen(false)
              }}
              hitSlop={8}
            >
              <Ionicons color={colors.textSecondary} name="close" size={18} />
            </Pressable>
          </View>
        ) : null}

        {/* Optional 1-Line Translucent Pinned Strip (Tap to Scroll & Cycle) */}
        {activePinnedMsg ? (
          <Pressable
            onPress={handleJumpToPinned}
            style={({ pressed }) => ({
              flexDirection: 'row',
              alignItems: 'center',
              gap: 8,
              borderRadius: 16,
              backgroundColor: translucentBg,
              borderWidth: 1,
              borderColor: colors.divider,
              paddingHorizontal: 12,
              paddingVertical: 7,
              opacity: pressed ? 0.82 : 1,
            })}
          >
            <Ionicons color={colors.primary} name="pin-outline" size={14} />
            <Text
              style={[typography.bodySmall, { flex: 1, fontSize: 12, color: colors.textPrimary }]}
              numberOfLines={1}
            >
              <Text style={{ fontWeight: '600', color: colors.primary }}>
                {pinnedMessages.length > 1
                  ? `Pinned (${(pinnedCycleIdx % pinnedMessages.length) + 1}/${pinnedMessages.length}): `
                  : 'Pinned: '}
              </Text>
              {activePinnedMsg.body}
            </Text>
            <Ionicons color={colors.textMuted} name="chevron-forward" size={14} />
          </Pressable>
        ) : null}
      </View>

      {/* Main Scrollable Thread + Floating Bottom Composer */}
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={{ flex: 1 }}
      >
        <FlatList
          ref={listRef}
          data={timeline}
          keyExtractor={(item) => item.id}
          onScrollToIndexFailed={({ index }) => {
            setTimeout(() => {
              listRef.current?.scrollToIndex({ index, animated: true, viewPosition: 0.35 })
            }, 120)
          }}
          contentContainerStyle={{
            paddingTop: headerClearance,
            paddingBottom: 14,
            paddingHorizontal: 12,
            gap: 8,
          }}
          ListEmptyComponent={
            <View style={{ alignItems: 'center', paddingVertical: 56, paddingHorizontal: 24 }}>
              <Text style={[typography.bodySmall, { textAlign: 'center', color: colors.textSecondary }]}>
                {threadQuery.isLoading
                  ? 'Loading messages…'
                  : debouncedSearch
                    ? `No messages matching "${debouncedSearch}".`
                    : 'No messages yet. Say hello or paste a Solana token address.'}
              </Text>
            </View>
          }
          renderItem={({ item: row }) => {
            if (row.type === 'date') {
              return (
                <View style={{ alignItems: 'center', marginVertical: 6 }}>
                  <View
                    style={{
                      borderRadius: 999,
                      borderWidth: 1,
                      borderColor: colors.divider,
                      backgroundColor: datePillBg,
                      paddingHorizontal: 12,
                      paddingVertical: 3,
                    }}
                  >
                    <Text
                      style={[
                        typography.label,
                        { fontSize: 12, lineHeight: 16, color: colors.textSecondary },
                      ]}
                    >
                      {row.label}
                    </Text>
                  </View>
                </View>
              )
            }

            const msg = row.message

            if (msg.kind === 'system') {
              return (
                <View style={{ alignItems: 'center', marginVertical: 3, paddingHorizontal: 14 }}>
                  <View
                    style={{
                      maxWidth: '92%',
                      borderRadius: 14,
                      borderWidth: 1,
                      borderColor: colors.divider,
                      backgroundColor: datePillBg,
                      paddingHorizontal: 12,
                      paddingVertical: 6,
                    }}
                  >
                    <Text
                      numberOfLines={2}
                      style={[
                        typography.bodySmall,
                        { fontSize: 12, lineHeight: 16, textAlign: 'center', color: colors.textSecondary },
                      ]}
                    >
                      {msg.body}
                    </Text>
                  </View>
                </View>
              )
            }

            const isMine = Boolean(user && msg.senderWallet === user.walletAddress)
            const replied = msg.replyToId ? messageById.get(msg.replyToId) : null
            const reactionEntries = Object.entries(msg.reactions ?? {}).filter(
              ([, list]) => Array.isArray(list) && list.length > 0,
            )
            const alphaCall = callByMessageId.get(msg.id) ?? msg.metadata?.alphaCall
            const liveOverride = alphaCall ? liveRoiMap[alphaCall.id] : undefined
            const tip = msg.metadata?.tip
            const timeText = formatMessageTime(msg.createdAt)

            return (
              <View style={{ width: '100%', alignItems: isMine ? 'flex-end' : 'flex-start' }}>
                <View
                  ref={(el) => {
                    bubbleRefs.current[msg.id] = el
                  }}
                  collapsable={false}
                  style={{ maxWidth: '86%' }}
                >
                  <Pressable
                    onPress={() => handleBubblePress(msg, isMine)}
                    onLongPress={() => {
                      if (token) setActionTarget(msg)
                    }}
                    delayLongPress={320}
                    style={{
                      borderRadius: 17,
                      borderBottomRightRadius: isMine ? 5 : 17,
                      borderBottomLeftRadius: isMine ? 17 : 5,
                      borderWidth: 1,
                      borderColor: isMine ? colors.outgoingBubbleBorder : colors.divider,
                      backgroundColor: isMine ? colors.outgoingBubble : colors.incomingBubble,
                      paddingHorizontal: 13,
                      paddingVertical: 9,
                    }}
                  >
                    {msg.forwardedFrom ? (
                      <View
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 4,
                          marginBottom: 4,
                        }}
                      >
                        <Ionicons color={colors.primary} name="arrow-redo-outline" size={12} />
                        <Text
                          style={[
                            typography.label,
                            { fontSize: 11, lineHeight: 14, color: colors.primary },
                          ]}
                          numberOfLines={1}
                        >
                          Forwarded from {msg.forwardedFrom.senderLabel}
                        </Text>
                      </View>
                    ) : null}

                    {!isMine ? (
                      <Pressable
                        disabled={!msg.senderWallet}
                        onPress={() => {
                          if (msg.senderWallet) setProfileTargetWallet(msg.senderWallet)
                        }}
                        style={{ flexDirection: 'row', alignItems: 'center', gap: 5, marginBottom: 3 }}
                      >
                        <Text
                          style={[
                            typography.label,
                            { fontSize: 13, lineHeight: 16, color: colors.primary },
                          ]}
                        >
                          {msg.kind === 'bot' && msg.metadata?.bot?.handle
                            ? `@${msg.metadata.bot.handle}`
                            : senderLabel(msg)}
                        </Text>
                        {msg.kind === 'bot' ? (
                          <View
                            style={{
                              flexDirection: 'row',
                              alignItems: 'center',
                              gap: 3,
                              borderRadius: 999,
                              backgroundColor: colors.tabActiveFill,
                              paddingHorizontal: 6,
                              paddingVertical: 1,
                            }}
                          >
                            <Ionicons color={colors.primary} name="hardware-chip-outline" size={10} />
                            <Text style={[typography.label, { fontSize: 9, color: colors.primary }]}>
                              BOT
                            </Text>
                          </View>
                        ) : null}
                        {msg.senderHasSgt ? (
                          <Ionicons color={colors.signalMint} name="shield-checkmark" size={13} />
                        ) : null}
                        {msg.isPinned ? (
                          <Ionicons color={colors.textMuted} name="pin-outline" size={12} />
                        ) : null}
                      </Pressable>
                    ) : null}

                    {replied ? (
                      <View
                        style={{
                          marginBottom: 6,
                          borderRadius: 8,
                          borderLeftWidth: 2,
                          borderLeftColor: colors.primary,
                          backgroundColor: isNight ? 'rgba(7,8,12,0.45)' : 'rgba(124,58,237,0.08)',
                          paddingHorizontal: 8,
                          paddingVertical: 4,
                        }}
                      >
                        <Text
                          style={[
                            typography.label,
                            { fontSize: 11, lineHeight: 14, color: colors.primary },
                          ]}
                        >
                          {senderLabel(replied)}
                        </Text>
                        <Text
                          style={[typography.bodySmall, { fontSize: 12, color: colors.textSecondary }]}
                          numberOfLines={1}
                        >
                          {replied.body}
                        </Text>
                      </View>
                    ) : null}

                    {msg.metadata?.media?.url ? (
                      <View
                        style={{
                          marginBottom: msg.body && msg.body !== 'Photo' ? 6 : 2,
                          borderRadius: 14,
                          overflow: 'hidden',
                          borderWidth: 1,
                          borderColor: colors.divider,
                          backgroundColor: colors.elevated,
                        }}
                      >
                        <Image
                          source={{ uri: msg.metadata.media.url }}
                          style={{ width: 220, height: 220 }}
                          resizeMode="cover"
                        />
                      </View>
                    ) : null}

                    {msg.kind === 'voice' && msg.metadata?.attachment ? (
                      <VoiceMessageBubble
                        messageId={msg.id}
                        attachment={msg.metadata.attachment}
                        isMine={isMine}
                        onRequestRefreshUrl={() => refreshAttachmentSignedUrl(msg.id)}
                        onPlaybackMessage={(notice) => setSendError(notice)}
                      />
                    ) : msg.kind === 'file' && msg.metadata?.attachment ? (
                      <FileMessageBubble
                        attachment={msg.metadata.attachment}
                        onRequestRefreshUrl={() => refreshAttachmentSignedUrl(msg.id)}
                        onOpenError={(notice) => setSendError(notice)}
                      />
                    ) : msg.kind === 'poll' && msg.metadata?.poll ? (
                      <PollCard
                        poll={msg.metadata.poll}
                        canVote={Boolean(token)}
                        onVote={handleVotePoll}
                      />
                    ) : !alphaCall && !(msg.metadata?.media?.url && msg.body === 'Photo') ? (
                      <Text
                        style={[
                          typography.body,
                          { fontSize: 15, lineHeight: 21, color: colors.textPrimary },
                        ]}
                      >
                        {msg.body}
                      </Text>
                    ) : null}

                    {alphaCall ? (
                      <AlphaCallCard
                        call={alphaCall}
                        livePriceUsd={liveOverride?.currentPriceUsd}
                        liveRoiPct={liveOverride?.currentRoiPct}
                        liveLpWarning={liveOverride?.lpWarning}
                        onTipPress={
                          token && !isMine && msg.senderWallet
                            ? () => setTipTarget({ wallet: msg.senderWallet!, label: senderLabel(msg) })
                            : undefined
                        }
                      />
                    ) : null}

                    {tip ? (
                      <Pressable
                        onPress={() =>
                          void Linking.openURL(
                            tip.cluster === 'solana:devnet'
                              ? `https://explorer.solana.com/tx/${tip.txSignature}?cluster=devnet`
                              : `https://explorer.solana.com/tx/${tip.txSignature}`,
                          )
                        }
                        style={({ pressed }) => ({
                          marginTop: 8,
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 10,
                          borderRadius: 12,
                          borderWidth: 1,
                          borderColor: colors.mintBorder,
                          backgroundColor: colors.mintSoft,
                          paddingHorizontal: 10,
                          paddingVertical: 7,
                          opacity: pressed ? 0.8 : 1,
                        })}
                      >
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                          <Ionicons color={colors.signalMint} name="flash-outline" size={14} />
                          <Text
                            style={[
                              typography.numericTabularMedium,
                              { fontSize: 12, color: colors.signalMint },
                            ]}
                          >
                            {tip.amountSol} {tip.cluster === 'solana:devnet' ? 'Devnet SOL' : 'SOL'}
                          </Text>
                        </View>
                        <Ionicons color={colors.signalMint} name="open-outline" size={13} />
                      </Pressable>
                    ) : null}

                    {msg.metadata?.tokenCard ? <TokenCard card={msg.metadata.tokenCard} /> : null}

                    {msg.metadata?.buttons && msg.metadata.buttons.length > 0 ? (
                      <InlineBotButtons
                        rows={msg.metadata.buttons}
                        botId={msg.botId ?? msg.metadata.bot?.id ?? null}
                        messageId={msg.id}
                        onCallback={handleBotCallback}
                      />
                    ) : null}

                    {/* Compact Bottom-Right Edited Label, Timestamp & Read Receipt Checkmark */}
                    <View
                      style={{
                        marginTop: 4,
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'flex-end',
                        gap: 4,
                      }}
                    >
                      {msg.editedAt ? (
                        <Text
                          style={[
                            typography.bodySmall,
                            { fontSize: 10, fontStyle: 'italic', color: colors.textMuted },
                          ]}
                        >
                          edited
                        </Text>
                      ) : null}
                      <Text
                        style={[
                          typography.numericTabular,
                          { fontSize: 11, color: colors.textMuted },
                        ]}
                      >
                        {timeText}
                      </Text>
                      {isMine ? (() => {
                        const isRead = Boolean(
                          peerLastReadAt &&
                            Date.parse(peerLastReadAt) >= Date.parse(msg.createdAt),
                        )
                        return (
                          <Ionicons
                            color={isRead ? colors.signalMint : colors.textMuted}
                            name={isRead ? 'checkmark-done' : 'checkmark'}
                            size={14}
                          />
                        )
                      })() : null}
                    </View>
                  </Pressable>

                  {/* Compact Reaction Pills Shown ONLY When Reactions Exist */}
                  {reactionEntries.length > 0 ? (
                    <View
                      style={{
                        marginTop: 4,
                        flexDirection: 'row',
                        flexWrap: 'wrap',
                        justifyContent: isMine ? 'flex-end' : 'flex-start',
                        gap: 5,
                      }}
                    >
                      {reactionEntries.map(([emoji, wallets]) => {
                        const reacted = Boolean(user && wallets.includes(user.walletAddress))
                        return (
                          <Pressable
                            key={emoji}
                            onPress={() => void handleReact(msg.id, emoji)}
                            style={({ pressed }) => ({
                              flexDirection: 'row',
                              alignItems: 'center',
                              gap: 4,
                              borderRadius: 999,
                              borderWidth: 1,
                              borderColor: reacted ? colors.primary : colors.divider,
                              backgroundColor: reacted ? colors.tabActiveFill : translucentBg,
                              paddingHorizontal: 8,
                              paddingVertical: 3,
                              opacity: pressed ? 0.75 : 1,
                            })}
                          >
                            <ReactionGlyph emoji={emoji} size={16} />
                            <Text
                              style={[
                                typography.numericTabularMedium,
                                {
                                  fontSize: 11,
                                  color: reacted ? colors.primary : colors.textPrimary,
                                },
                              ]}
                            >
                              {wallets.length}
                            </Text>
                          </Pressable>
                        )
                      })}
                    </View>
                  ) : null}
                </View>
              </View>
            )
          }}
        />

        {/* Inline Attachment Upload Progress or Retry Banner */}
        {uploadingAttachment ? (
          <View
            style={{
              marginHorizontal: 12,
              marginBottom: 6,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 8,
              borderRadius: 12,
              borderWidth: 1,
              borderColor: colors.outgoingBubbleBorder,
              backgroundColor: colors.tabActiveFill,
              paddingHorizontal: 12,
              paddingVertical: 8,
            }}
          >
            <ActivityIndicator color={colors.primary} size="small" />
            <Text
              style={[typography.label, { flex: 1, fontSize: 12, color: colors.primary }]}
              numberOfLines={1}
            >
              {uploadingAttachment.label}
            </Text>
          </View>
        ) : null}

        {/* Send Error or Status Notice Toast */}
        {sendError ? (
          <View
            style={{
              marginHorizontal: 12,
              marginBottom: 6,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              borderRadius: 12,
              borderWidth: 1,
              borderColor: colors.dangerBorder,
              backgroundColor: colors.dangerSoft,
              paddingHorizontal: 12,
              paddingVertical: 8,
            }}
          >
            <Text style={[typography.bodySmall, { flex: 1, fontSize: 12, color: colors.danger }]}>
              {sendError}
            </Text>
            {failedAttachment ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Pressable
                  onPress={() => void uploadAndSendAttachment(failedAttachment)}
                  style={{
                    borderRadius: 999,
                    backgroundColor: colors.danger,
                    paddingHorizontal: 10,
                    paddingVertical: 4,
                  }}
                >
                  <Text style={[typography.label, { fontSize: 11, color: colors.onPrimary }]}>
                    Retry
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => {
                    setFailedAttachment(null)
                    setSendError(null)
                  }}
                  style={{ padding: 2 }}
                >
                  <Ionicons color={colors.danger} name="close" size={16} />
                </Pressable>
              </View>
            ) : null}
          </View>
        ) : statusNotice ? (
          <View
            style={{
              marginHorizontal: 12,
              marginBottom: 6,
              borderRadius: 12,
              borderWidth: 1,
              borderColor: colors.mintBorder,
              backgroundColor: colors.mintSoft,
              paddingHorizontal: 12,
              paddingVertical: 7,
            }}
          >
            <Text style={[typography.label, { fontSize: 12, color: colors.signalMint }]}>
              {statusNotice}
            </Text>
          </View>
        ) : null}

        {/* Floating Bottom Area (Edit/Reply Bar, Pending Scheduled Pill, Quick Attach Tray, Composer) */}
        <View
          style={{
            paddingHorizontal: 12,
            paddingBottom: Math.max(insets.bottom, 8) + 4,
            paddingTop: 4,
            gap: 6,
          }}
        >
          {pendingScheduled.length > 0 && token && !isSgtBlocked ? (
            <Pressable
              onPress={() => setScheduleOpen(true)}
              style={({ pressed }) => ({
                alignSelf: 'flex-start',
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
                borderRadius: 999,
                borderWidth: 1,
                borderColor: colors.outgoingBubbleBorder,
                backgroundColor: translucentBg,
                paddingHorizontal: 12,
                paddingVertical: 5,
                opacity: pressed ? 0.8 : 1,
              })}
            >
              <Ionicons color={colors.primary} name="time-outline" size={14} />
              <Text style={[typography.numericTabularMedium, { fontSize: 12, color: colors.primary }]}>
                {pendingScheduled.length} scheduled
              </Text>
            </Pressable>
          ) : null}

          {editingMsg ? (
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                borderRadius: 16,
                borderWidth: 1,
                borderColor: colors.outgoingBubbleBorder,
                backgroundColor: translucentBg,
                paddingHorizontal: 12,
                paddingVertical: 8,
              }}
            >
              <View
                style={{
                  flex: 1,
                  borderLeftWidth: 2,
                  borderLeftColor: colors.primary,
                  paddingLeft: 8,
                }}
              >
                <Text style={[typography.label, { fontSize: 12, color: colors.primary }]}>
                  Edit Message
                </Text>
                <Text
                  style={[typography.bodySmall, { fontSize: 12, color: colors.textSecondary }]}
                  numberOfLines={1}
                >
                  {editingMsg.body}
                </Text>
              </View>
              <Pressable
                onPress={() => {
                  setEditingMsg(null)
                  setDraft(getRoomDraft(roomId))
                }}
                style={{ paddingLeft: 8 }}
              >
                <Ionicons color={colors.textSecondary} name="close" size={18} />
              </Pressable>
            </View>
          ) : replyTo ? (
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                borderRadius: 16,
                borderWidth: 1,
                borderColor: colors.divider,
                backgroundColor: translucentBg,
                paddingHorizontal: 12,
                paddingVertical: 8,
              }}
            >
              <View
                style={{
                  flex: 1,
                  borderLeftWidth: 2,
                  borderLeftColor: colors.primary,
                  paddingLeft: 8,
                }}
              >
                <Text style={[typography.label, { fontSize: 12, color: colors.primary }]}>
                  Replying to {senderLabel(replyTo)}
                </Text>
                <Text
                  style={[typography.bodySmall, { fontSize: 12, color: colors.textSecondary }]}
                  numberOfLines={1}
                >
                  {replyTo.body}
                </Text>
              </View>
              <Pressable onPress={() => setReplyTo(null)} style={{ paddingLeft: 8 }}>
                <Ionicons color={colors.textSecondary} name="close" size={18} />
              </Pressable>
            </View>
          ) : null}

          {slashSuggestions.length > 0 && token && !isSgtBlocked && !isAnnouncementsBlocked ? (
            <View
              style={{
                borderRadius: 16,
                borderWidth: 1,
                borderColor: colors.divider,
                backgroundColor: colors.surface,
                overflow: 'hidden',
              }}
            >
              {slashSuggestions.map((s, idx) => (
                <Pressable
                  key={`${s.botHandle}-${s.command}`}
                  onPress={() => void handleSelectSlashCommand(s.command)}
                  style={({ pressed }) => ({
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    paddingHorizontal: 12,
                    paddingVertical: 9,
                    borderTopWidth: idx > 0 ? 1 : 0,
                    borderTopColor: colors.divider,
                    backgroundColor: pressed ? colors.elevated : colors.surface,
                  })}
                >
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Text style={[typography.numericTabularMedium, { fontSize: 13, color: colors.primary }]}>
                        {s.command}
                      </Text>
                      <Text style={[typography.bodySmall, { fontSize: 11, color: colors.textMuted }]}>
                        @{s.botHandle}
                      </Text>
                    </View>
                    <Text style={[typography.bodySmall, { fontSize: 12, color: colors.textSecondary }]} numberOfLines={1}>
                      {s.description}
                    </Text>
                  </View>
                  <Ionicons color={colors.textMuted} name="return-down-back-outline" size={15} />
                </Pressable>
              ))}
            </View>
          ) : null}

          {pendingMediaUri ? (
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                borderRadius: 16,
                borderWidth: 1,
                borderColor: colors.divider,
                backgroundColor: translucentBg,
                padding: 8,
                gap: 10,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                <Image
                  source={{ uri: pendingMediaUri }}
                  style={{ width: 48, height: 48, borderRadius: 10 }}
                  resizeMode="cover"
                />
                <View style={{ flex: 1 }}>
                  <Text style={[typography.label, { fontSize: 12, color: colors.textStrong }]}>
                    Photo attached
                  </Text>
                  <Text style={[typography.bodySmall, { fontSize: 11, color: colors.textSecondary }]}>
                    Add an optional caption or tap Send
                  </Text>
                </View>
              </View>
              <Pressable onPress={() => setPendingMediaUri(null)} style={{ padding: 6 }}>
                <Ionicons color={colors.textSecondary} name="close" size={18} />
              </Pressable>
            </View>
          ) : null}

          {attachOpen && token && !isSgtBlocked && !isAnnouncementsBlocked ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 8 }}
            >
              <Pressable
                onPress={() => {
                  setAttachOpen(false)
                  handleDraftChange('/')
                }}
                style={({ pressed }) => ({
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  height: 38,
                  borderRadius: 999,
                  borderWidth: 1,
                  borderColor: colors.divider,
                  backgroundColor: translucentBg,
                  paddingHorizontal: 14,
                  opacity: pressed ? 0.8 : 1,
                })}
              >
                <Ionicons color={colors.primary} name="terminal-outline" size={16} />
                <Text style={[typography.label, { fontSize: 13, color: colors.textStrong }]}>
                  Bot Commands
                </Text>
              </Pressable>

              <Pressable
                onPress={() => void handlePickChatPhoto()}
                style={({ pressed }) => ({
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  height: 38,
                  borderRadius: 999,
                  borderWidth: 1,
                  borderColor: colors.divider,
                  backgroundColor: translucentBg,
                  paddingHorizontal: 14,
                  opacity: pressed ? 0.8 : 1,
                })}
              >
                <Ionicons color={colors.primary} name="image-outline" size={16} />
                <Text style={[typography.label, { fontSize: 13, color: colors.textStrong }]}>
                  Send Photo
                </Text>
              </Pressable>

              <Pressable
                onPress={() => void handlePickDocumentFile()}
                style={({ pressed }) => ({
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  height: 38,
                  borderRadius: 999,
                  borderWidth: 1,
                  borderColor: colors.divider,
                  backgroundColor: translucentBg,
                  paddingHorizontal: 14,
                  opacity: pressed ? 0.8 : 1,
                })}
              >
                <Ionicons color={colors.primary} name="document-attach-outline" size={16} />
                <Text style={[typography.label, { fontSize: 13, color: colors.textStrong }]}>
                  Send File
                </Text>
              </Pressable>

              <Pressable
                onPress={() => {
                  setAttachOpen(false)
                  setPollSheetOpen(true)
                }}
                style={({ pressed }) => ({
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  height: 38,
                  borderRadius: 999,
                  borderWidth: 1,
                  borderColor: colors.divider,
                  backgroundColor: translucentBg,
                  paddingHorizontal: 14,
                  opacity: pressed ? 0.8 : 1,
                })}
              >
                <Ionicons color={colors.signalMint} name="stats-chart-outline" size={16} />
                <Text style={[typography.label, { fontSize: 13, color: colors.textStrong }]}>
                  Create Poll / Quiz
                </Text>
              </Pressable>

              <Pressable
                onPress={() => {
                  setAttachOpen(false)
                  router.push({ pathname: '/scanner', params: { roomId } })
                }}
                style={({ pressed }) => ({
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  height: 38,
                  borderRadius: 999,
                  borderWidth: 1,
                  borderColor: colors.divider,
                  backgroundColor: translucentBg,
                  paddingHorizontal: 14,
                  opacity: pressed ? 0.8 : 1,
                })}
              >
                <Ionicons color={colors.signalMint} name="qr-code-outline" size={16} />
                <Text style={[typography.label, { fontSize: 13, color: colors.textStrong }]}>
                  Scan Token QR
                </Text>
              </Pressable>

              <Pressable
                onPress={() => {
                  setAttachOpen(false)
                  router.push('/(tabs)/pulse')
                }}
                style={({ pressed }) => ({
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  height: 38,
                  borderRadius: 999,
                  borderWidth: 1,
                  borderColor: colors.divider,
                  backgroundColor: translucentBg,
                  paddingHorizontal: 14,
                  opacity: pressed ? 0.8 : 1,
                })}
              >
                <Ionicons color={colors.primary} name="search-outline" size={16} />
                <Text style={[typography.label, { fontSize: 13, color: colors.textStrong }]}>
                  Search Token
                </Text>
              </Pressable>

              <Pressable
                onPress={() => {
                  setAttachOpen(false)
                  setScheduleOpen(true)
                }}
                style={({ pressed }) => ({
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  height: 38,
                  borderRadius: 999,
                  borderWidth: 1,
                  borderColor: colors.divider,
                  backgroundColor: translucentBg,
                  paddingHorizontal: 14,
                  opacity: pressed ? 0.8 : 1,
                })}
              >
                <Ionicons color={colors.primary} name="time-outline" size={16} />
                <Text style={[typography.label, { fontSize: 13, color: colors.textStrong }]}>
                  Schedule Message
                </Text>
              </Pressable>
            </ScrollView>
          ) : null}

          {!token ? (
            <Pressable
              onPress={() => router.push('/auth')}
              style={({ pressed }) => ({
                height: 46,
                borderRadius: 999,
                backgroundColor: pressed ? colors.primaryHover : colors.primary,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
              })}
            >
              <Ionicons color={colors.onPrimary} name="wallet-outline" size={18} />
              <Text style={[typography.label, { fontSize: 15, color: colors.onPrimary }]}>
                Sign in with Solana Wallet to reply
              </Text>
            </Pressable>
          ) : isSgtBlocked ? (
            <View
              style={{
                minHeight: 46,
                borderRadius: 999,
                borderWidth: 1,
                borderColor: colors.divider,
                backgroundColor: translucentBg,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                paddingHorizontal: 16,
                gap: 8,
              }}
            >
              <Ionicons color={colors.signalMint} name="shield-checkmark-outline" size={17} />
              <Text
                style={[typography.bodySmall, { fontSize: 12, color: colors.textSecondary }]}
                numberOfLines={1}
              >
                Verified Seeker Genesis Token required to post · Reading live
              </Text>
            </View>
          ) : isAnnouncementsBlocked ? (
            <View
              style={{
                minHeight: 46,
                borderRadius: 999,
                borderWidth: 1,
                borderColor: colors.divider,
                backgroundColor: translucentBg,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                paddingHorizontal: 16,
                gap: 8,
              }}
            >
              <Ionicons color={colors.primary} name="megaphone-outline" size={17} />
              <Text
                style={[typography.bodySmall, { fontSize: 12, color: colors.textSecondary }]}
                numberOfLines={1}
              >
                Announcements only · Only channel admins can post
              </Text>
            </View>
          ) : (
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
              {isRecordingVoice ? (
                <VoiceRecorderBar
                  elapsedMs={recordElapsedMs}
                  isCancelling={isCancellingRecord}
                  translucentBg={translucentBg}
                />
              ) : (
                <View
                  style={{
                    flex: 1,
                    minHeight: chrome.conversationFloatingComposerHeight,
                    borderRadius: 23,
                    borderWidth: 1,
                    borderColor: colors.divider,
                    backgroundColor: translucentBg,
                    flexDirection: 'row',
                    alignItems: 'flex-end',
                    paddingLeft: 6,
                    paddingRight: 14,
                    paddingVertical: 5,
                    gap: 6,
                  }}
                >
                  <Pressable
                    onPress={() => setAttachOpen((prev) => !prev)}
                    accessibilityLabel="Quick attach photo, file, poll, or token"
                    style={({ pressed }) => ({
                      width: 34,
                      height: 34,
                      borderRadius: 999,
                      backgroundColor: attachOpen ? colors.tabActiveFill : 'transparent',
                      alignItems: 'center',
                      justifyContent: 'center',
                      opacity: pressed ? 0.75 : 1,
                    })}
                  >
                    <Ionicons
                      color={attachOpen ? colors.primary : colors.textSecondary}
                      name={attachOpen ? 'close' : 'add'}
                      size={22}
                    />
                  </Pressable>

                  <TextInput
                    style={[
                      typography.body,
                      {
                        flex: 1,
                        maxHeight: 110,
                        fontSize: 15,
                        lineHeight: 20,
                        paddingTop: 6,
                        paddingBottom: 6,
                        color: colors.textPrimary,
                      },
                    ]}
                    placeholder={editingMsg ? 'Edit message…' : pendingMediaUri ? 'Add a caption…' : 'Message or paste token address…'}
                    placeholderTextColor={colors.textMuted}
                    value={draft}
                    onChangeText={handleDraftChange}
                    multiline
                  />
                </View>
              )}

              {!draft.trim() && !pendingMediaUri && !editingMsg ? (
                <View
                  {...micPanResponder.panHandlers}
                  accessible
                  accessibilityLabel="Hold to record a voice message"
                  style={{
                    width: isRecordingVoice ? 48 : 44,
                    height: isRecordingVoice ? 48 : 44,
                    borderRadius: 999,
                    backgroundColor: isRecordingVoice
                      ? isCancellingRecord
                        ? colors.danger
                        : colors.primary
                      : translucentBg,
                    borderWidth: isRecordingVoice ? 0 : 1,
                    borderColor: colors.divider,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Ionicons
                    color={isRecordingVoice ? colors.onPrimary : colors.primary}
                    name={isRecordingVoice ? (isCancellingRecord ? 'trash-outline' : 'mic') : 'mic-outline'}
                    size={21}
                  />
                </View>
              ) : (
                <Pressable
                  disabled={sending || (!draft.trim() && !pendingMediaUri)}
                  onPress={() => void handleSend()}
                  onLongPress={() => {
                    if (!editingMsg && draft.trim()) setScheduleOpen(true)
                  }}
                  delayLongPress={350}
                  accessibilityLabel={editingMsg ? 'Save edited message' : 'Send or hold to schedule'}
                  style={({ pressed }) => {
                    const active = Boolean((draft.trim() || pendingMediaUri) && !sending)
                    return {
                      width: 44,
                      height: 44,
                      borderRadius: 999,
                      backgroundColor: active
                        ? pressed
                          ? colors.primaryHover
                          : colors.primary
                        : translucentBg,
                      borderWidth: active ? 0 : 1,
                      borderColor: colors.divider,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }
                  }}
                >
                  <Ionicons
                    color={(draft.trim() || pendingMediaUri) && !sending ? colors.onPrimary : colors.textMuted}
                    name={editingMsg ? 'checkmark' : 'arrow-up'}
                    size={20}
                  />
                </Pressable>
              )}
            </View>
          )}
        </View>
      </KeyboardAvoidingView>

      {/* Double-Tap Floating Rounded 3D Reaction Pill Bar */}
      <Modal
        animationType="fade"
        transparent
        visible={Boolean(reactionPicker)}
        onRequestClose={() => setReactionPicker(null)}
      >
        <Pressable style={{ flex: 1 }} onPress={() => setReactionPicker(null)}>
          {reactionPicker ? (
            <View
              style={{
                position: 'absolute',
                top: reactionPicker.top,
                left: 16,
                right: 16,
                alignItems: reactionPicker.alignRight ? 'flex-end' : 'flex-start',
              }}
            >
              <Pressable
                onPress={() => {}}
                style={{
                  maxWidth: '100%',
                  borderRadius: 999,
                  borderWidth: 1,
                  borderColor: colors.divider,
                  backgroundColor: colors.surface,
                  paddingHorizontal: 8,
                  paddingVertical: 6,
                  shadowColor: '#000000',
                  shadowOpacity: isNight ? 0.45 : 0.14,
                  shadowRadius: 12,
                  shadowOffset: { width: 0, height: 4 },
                  elevation: 8,
                }}
              >
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ alignItems: 'center', gap: 4, paddingHorizontal: 2 }}
                >
                  {CURATED_REACTION_KEYS.map((emoji) => {
                    const existing = reactionPicker.message.reactions?.[emoji] ?? []
                    const reacted = Boolean(user && existing.includes(user.walletAddress))
                    return (
                      <Pressable
                        key={emoji}
                        onPress={() => {
                          const targetId = reactionPicker.message.id
                          setReactionPicker(null)
                          void handleReact(targetId, emoji)
                        }}
                        style={({ pressed }) => ({
                          width: 40,
                          height: 40,
                          borderRadius: 999,
                          alignItems: 'center',
                          justifyContent: 'center',
                          backgroundColor: reacted ? colors.tabActiveFill : 'transparent',
                          transform: [{ scale: pressed ? 1.18 : 1 }],
                        })}
                      >
                        <ReactionGlyph emoji={emoji} size={26} />
                      </Pressable>
                    )
                  })}
                </ScrollView>
              </Pressable>
            </View>
          ) : null}
        </Pressable>
      </Modal>

      {/* Long-Press Vyrona Message Action Sheet (Ionicons Only, Zero Raw Emojis) */}
      <Modal
        animationType="fade"
        transparent
        visible={Boolean(actionTarget)}
        onRequestClose={() => setActionTarget(null)}
      >
        <Pressable
          onPress={() => setActionTarget(null)}
          style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.65)' }}
        >
          <Pressable
            onPress={() => {}}
            style={{
              borderTopLeftRadius: 24,
              borderTopRightRadius: 24,
              borderTopWidth: 1,
              borderColor: colors.divider,
              backgroundColor: colors.surface,
              padding: 16,
              paddingBottom: Math.max(insets.bottom, 12) + 8,
              gap: 4,
            }}
          >
            <ActionSheetRow
              icon="return-up-back-outline"
              label="Reply"
              color={colors.textPrimary}
              onPress={() => {
                setEditingMsg(null)
                setReplyTo(actionTarget)
                setActionTarget(null)
              }}
            />

            {actionCanEdit ? (
              <ActionSheetRow
                icon="create-outline"
                label="Edit Message"
                color={colors.primary}
                onPress={() => {
                  const target = actionTarget
                  setActionTarget(null)
                  if (target) {
                    setReplyTo(null)
                    setEditingMsg(target)
                    setDraft(target.body)
                  }
                }}
              />
            ) : null}

            <ActionSheetRow
              icon="arrow-redo-outline"
              label="Forward Message"
              color={colors.textPrimary}
              onPress={() => {
                const target = actionTarget
                setActionTarget(null)
                if (target) setForwardTarget(target)
              }}
            />

            <ActionSheetRow
              icon="pin-outline"
              label={actionTarget?.isPinned ? 'Unpin Message' : 'Pin Message'}
              color={colors.textPrimary}
              onPress={() => {
                const target = actionTarget
                setActionTarget(null)
                if (target) void handlePin(target)
              }}
            />

            {actionCanDelete ? (
              <ActionSheetRow
                icon="trash-outline"
                color={colors.danger}
                label="Delete Message"
                onPress={() => {
                  const target = actionTarget
                  setActionTarget(null)
                  if (target) void handleDeleteMessage(target)
                }}
              />
            ) : null}

            {!actionIsMine && actionTarget?.senderWallet ? (
              <ActionSheetRow
                icon="flash-outline"
                color={colors.signalMint}
                label="Tip SOL"
                onPress={() => {
                  const target = actionTarget
                  setActionTarget(null)
                  if (target?.senderWallet) {
                    setTipTarget({ wallet: target.senderWallet, label: senderLabel(target) })
                  }
                }}
              />
            ) : null}

            {!actionIsMine ? (
              <>
                <ActionSheetRow
                  icon="flag-outline"
                  color={colors.danger}
                  label="Report Message"
                  onPress={() => {
                    const target = actionTarget
                    setActionTarget(null)
                    setModTarget(target)
                  }}
                />
                {actionTarget?.senderWallet ? (
                  <ActionSheetRow
                    icon="ban-outline"
                    color={colors.danger}
                    label="Block User"
                    onPress={() => {
                      const target = actionTarget
                      setActionTarget(null)
                      setModTarget(target)
                    }}
                  />
                ) : null}
              </>
            ) : null}
          </Pressable>
        </Pressable>
      </Modal>

      {/* Floating Header 3-Dot Room Menu */}
      <Modal
        animationType="fade"
        transparent
        visible={menuOpen}
        onRequestClose={() => setMenuOpen(false)}
      >
        <Pressable
          onPress={() => setMenuOpen(false)}
          style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.65)' }}
        >
          <Pressable
            onPress={() => {}}
            style={{
              borderTopLeftRadius: 24,
              borderTopRightRadius: 24,
              borderTopWidth: 1,
              borderColor: colors.divider,
              backgroundColor: colors.surface,
              padding: 18,
              paddingBottom: Math.max(insets.bottom, 12) + 8,
              gap: 8,
            }}
          >
            <View style={{ paddingHorizontal: 8, paddingBottom: 6 }}>
              <Text style={[typography.title, { fontSize: 18, color: colors.textStrong }]}>
                {room?.title ?? 'Chat Room'}
              </Text>
              <Text style={[typography.bodySmall, { marginTop: 2, color: colors.textSecondary }]}>
                {room?.description ??
                  'Live Vyrona chat room with auto-unfurled CoinGecko token cards. Double-tap any message to react, or long-press for actions.'}
              </Text>
            </View>

            <View style={{ height: 1, backgroundColor: colors.divider }} />

            <ActionSheetRow
              icon="information-circle-outline"
              label="Room Info, Members & Shared"
              color={colors.primary}
              onPress={() => {
                setMenuOpen(false)
                setRoomInfoOpen(true)
              }}
            />

            <ActionSheetRow
              icon="search-outline"
              label="Search Messages"
              color={colors.textPrimary}
              onPress={() => {
                setMenuOpen(false)
                setSearchOpen(true)
              }}
            />

            {token && !isSgtBlocked ? (
              <ActionSheetRow
                icon="time-outline"
                label={`Scheduled Messages${pendingScheduled.length > 0 ? ` (${pendingScheduled.length})` : ''}`}
                color={colors.primary}
                onPress={() => {
                  setMenuOpen(false)
                  setScheduleOpen(true)
                }}
              />
            ) : null}

            {room?.canEdit ? (
              <ActionSheetRow
                icon="settings-outline"
                label={room.kind === 'channel' ? 'Channel Settings (Admin)' : 'Group Settings (Admin)'}
                color={colors.primary}
                onPress={() => {
                  setMenuOpen(false)
                  setEditRoomOpen(true)
                }}
              />
            ) : null}

            <ActionSheetRow
              icon="qr-code-outline"
              label="Scan Token QR"
              color={colors.signalMint}
              onPress={() => {
                setMenuOpen(false)
                router.push({ pathname: '/scanner', params: { roomId } })
              }}
            />

            <ActionSheetRow
              icon="pulse-outline"
              label="Browse Pulse"
              color={colors.primary}
              onPress={() => {
                setMenuOpen(false)
                router.push('/(tabs)/pulse')
              }}
            />

            <ActionSheetRow
              icon="refresh-outline"
              label="Refresh"
              color={colors.textPrimary}
              onPress={() => {
                setMenuOpen(false)
                void threadQuery.refetch()
                void callsQuery.refetch()
              }}
            />
          </Pressable>
        </Pressable>
      </Modal>

      <ModerationSheet
        visible={Boolean(modTarget)}
        targetWallet={modTarget?.senderWallet ?? null}
        targetLabel={modTarget ? senderLabel(modTarget) : ''}
        targetMessageId={modTarget?.id ?? null}
        onClose={() => setModTarget(null)}
        onReport={async (reason) => {
          if (!token || !modTarget) return
          await reportContent(token, {
            targetWallet: modTarget.senderWallet ?? undefined,
            targetMessageId: modTarget.id,
            reason,
          })
        }}
        onBlock={async () => {
          if (!token || !modTarget?.senderWallet) return
          await blockUserWallet(token, modTarget.senderWallet)
          await queryClient.invalidateQueries({ queryKey: ['room-messages', roomId] })
          await queryClient.invalidateQueries({ queryKey: ['blocked-wallets'] })
        }}
      />

      <TipSheet
        visible={Boolean(tipTarget)}
        roomId={roomId}
        recipientWallet={tipTarget?.wallet ?? null}
        recipientLabel={tipTarget?.label ?? ''}
        onClose={() => setTipTarget(null)}
        onSuccess={async () => {
          await queryClient.invalidateQueries({ queryKey: ['room-messages', roomId] })
        }}
      />

      <RoomInfoSheet
        visible={roomInfoOpen}
        room={room}
        topics={topics}
        token={token}
        myWallet={user?.walletAddress ?? null}
        onClose={() => setRoomInfoOpen(false)}
        onOpenEditRoom={() => setEditRoomOpen(true)}
        onOpenBots={() => setBotManagerOpen(true)}
        onSelectUser={(wallet) => setProfileTargetWallet(wallet)}
      />

      <BotManagerSheet
        visible={botManagerOpen}
        token={token}
        roomId={roomId}
        roomTitle={room?.title ?? null}
        canManageRoomBots={Boolean(room?.canEdit)}
        onClose={() => setBotManagerOpen(false)}
      />

      <UserProfileModal
        visible={Boolean(profileTargetWallet)}
        walletAddress={profileTargetWallet}
        token={token}
        isSelf={Boolean(user && profileTargetWallet === user.walletAddress)}
        onClose={() => setProfileTargetWallet(null)}
        onStartDm={async (wallet) => {
          if (!token) return
          const res = await openDmRoom(token, wallet)
          await queryClient.invalidateQueries({ queryKey: ['rooms'] })
          router.push(`/room/${res.room.id}`)
        }}
        onTip={(wallet, label) => setTipTarget({ wallet, label })}
        onBlock={async (wallet) => {
          if (!token) return
          await blockUserWallet(token, wallet)
          await queryClient.invalidateQueries({ queryKey: ['room-messages', roomId] })
          await queryClient.invalidateQueries({ queryKey: ['blocked-wallets'] })
          showNotice('User blocked')
        }}
      />

      <CreatePollSheet
        visible={pollSheetOpen}
        onClose={() => setPollSheetOpen(false)}
        onCreate={async (payload) => {
          if (!token) throw new Error('Sign in required')
          await createRoomPoll(token, roomId, { ...payload, topicId: activeTopicId })
          await queryClient.invalidateQueries({ queryKey: ['room-messages', roomId] })
          showNotice(payload.kind === 'quiz' ? 'Quiz posted' : 'Poll posted')
        }}
      />

      <CameraAvatarCaptureModal
        visible={photoCameraOpen}
        initialFacing="back"
        onClose={() => setPhotoCameraOpen(false)}
        onCapture={(dataUri) => {
          setPendingMediaUri(dataUri)
        }}
      />
      {room?.canEdit && token ? (
        <EditRoomSheet
          visible={editRoomOpen}
          roomKind={room.kind}
          initialTitle={room.title}
          initialDescription={room.description}
          initialAvatarUrl={room.avatarUrl ?? null}
          onClose={() => setEditRoomOpen(false)}
          onSave={async (payload) => {
            await updateRoomSettings(token, roomId, payload)
            await queryClient.invalidateQueries({ queryKey: ['room-messages', roomId] })
            await queryClient.invalidateQueries({ queryKey: ['rooms'] })
          }}
        />
      ) : null}

      <ForwardMessageSheet
        visible={Boolean(forwardTarget)}
        token={token}
        sourceRoomId={roomId}
        message={forwardTarget}
        hasSgt={Boolean(user?.hasSgt)}
        onClose={() => setForwardTarget(null)}
        onSelectTarget={async (targetRoom) => {
          if (!token || !forwardTarget) return
          await forwardRoomMessage(token, roomId, forwardTarget.id, targetRoom.id)
          await queryClient.invalidateQueries({ queryKey: ['rooms'] })
          if (targetRoom.id === roomId) {
            await queryClient.invalidateQueries({ queryKey: ['room-messages', roomId] })
          }
          showNotice(`Forwarded to ${targetRoom.title}`)
        }}
      />

      <ScheduleMessageSheet
        visible={scheduleOpen}
        draftText={editingMsg ? '' : draft}
        pendingScheduled={pendingScheduled}
        onClose={() => setScheduleOpen(false)}
        onSchedule={handleScheduleSend}
        onCancelScheduled={async (messageId) => {
          if (!token) return
          await cancelScheduledMessage(token, roomId, messageId)
          await queryClient.invalidateQueries({ queryKey: ['room-scheduled', roomId] })
          showNotice('Scheduled message cancelled')
        }}
      />
    </View>
  )
}

function ActionSheetRow({
  icon,
  label,
  color,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap
  label: string
  color: string
  onPress: () => void
}) {
  const { colors, typography } = useVyronaTheme()
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        borderRadius: 12,
        paddingHorizontal: 12,
        paddingVertical: 13,
        backgroundColor: pressed ? colors.elevated : 'transparent',
      })}
    >
      <Ionicons color={color} name={icon} size={20} />
      <Text style={[typography.label, { fontSize: 15, color }]}>{label}</Text>
    </Pressable>
  )
}
