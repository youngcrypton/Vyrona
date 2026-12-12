import { Ionicons } from '@expo/vector-icons'
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, Pressable, Text, View } from 'react-native'
import {
  formatDurationClock,
  subscribeVoicePlayback,
  toggleVoiceNotePlayback,
  type VoicePlaybackState,
} from '@/features/media/native-media'
import type { AttachmentDTO } from '@/lib/api'
import { useVyronaTheme } from '@/theme/vyrona-theme'

interface VoiceMessageBubbleProps {
  messageId: string
  attachment: AttachmentDTO
  isMine: boolean
  onRequestRefreshUrl?: () => Promise<string | null>
  onPlaybackMessage?: (msg: string) => void
}

const BAR_COUNT = 26

function buildDeterministicWaveform(seed: string): number[] {
  let hash = 2166136261
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }

  const bars: number[] = []
  for (let i = 0; i < BAR_COUNT; i += 1) {
    hash ^= hash << 13
    hash ^= hash >>> 17
    hash ^= hash << 5
    const normalized = (Math.abs(hash) % 100) / 100
    // Keep heights readable between 25% and 100%
    bars.push(0.25 + normalized * 0.75)
  }
  return bars
}

export function VoiceMessageBubble({
  messageId,
  attachment,
  isMine,
  onRequestRefreshUrl,
  onPlaybackMessage,
}: VoiceMessageBubbleProps) {
  const { colors, typography } = useVyronaTheme()
  const [playback, setPlayback] = useState<VoicePlaybackState>({
    activeMessageId: null,
    isPlaying: false,
    isBuffering: false,
    positionMs: 0,
    durationMs: attachment.durationMs ?? 0,
    error: null,
  })
  const [refreshingUrl, setRefreshingUrl] = useState(false)
  const retryCountRef = useRef(0)

  const bars = useMemo(() => buildDeterministicWaveform(messageId), [messageId])

  useEffect(() => {
    return subscribeVoicePlayback(setPlayback)
  }, [])

  const isActive = playback.activeMessageId === messageId
  const isPlaying = isActive && playback.isPlaying
  const isBuffering = isActive && playback.isBuffering
  const totalMs =
    (isActive && playback.durationMs > 0 ? playback.durationMs : attachment.durationMs) ?? 0
  const elapsedMs = isActive ? playback.positionMs : 0
  const progress = totalMs > 0 ? Math.min(1, elapsedMs / totalMs) : 0
  const activeBarCount = Math.round(progress * BAR_COUNT)

  const startWithUrl = async (url: string) => {
    const res = await toggleVoiceNotePlayback({
      messageId,
      signedUrl: url,
      fallbackDurationMs: attachment.durationMs ?? 0,
      onUrlError: () => {
        if (retryCountRef.current >= 1 || !onRequestRefreshUrl) return
        retryCountRef.current += 1
        setRefreshingUrl(true)
        void onRequestRefreshUrl()
          .then((freshUrl) => {
            if (freshUrl) {
              return toggleVoiceNotePlayback({
                messageId,
                signedUrl: freshUrl,
                fallbackDurationMs: attachment.durationMs ?? 0,
              })
            }
            onPlaybackMessage?.('Voice link expired. Pull to refresh and try again.')
            return null
          })
          .finally(() => setRefreshingUrl(false))
      },
    })

    if (!res.ok) {
      onPlaybackMessage?.(res.message)
    }
  }

  const handleToggle = async () => {
    let url = attachment.signedUrl ?? null
    if (!url && onRequestRefreshUrl) {
      setRefreshingUrl(true)
      try {
        url = await onRequestRefreshUrl()
      } finally {
        setRefreshingUrl(false)
      }
    }
    if (!url) {
      onPlaybackMessage?.('Voice note link unavailable. Refresh room and try again.')
      return
    }
    retryCountRef.current = 0
    await startWithUrl(url)
  }

  return (
    <View
      style={{
        minWidth: 215,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        paddingVertical: 2,
      }}
    >
      <Pressable
        onPress={() => void handleToggle()}
        accessibilityLabel={isPlaying ? 'Pause voice message' : 'Play voice message'}
        style={({ pressed }) => ({
          width: 40,
          height: 40,
          borderRadius: 999,
          backgroundColor: pressed ? colors.primaryHover : colors.primary,
          alignItems: 'center',
          justifyContent: 'center',
        })}
      >
        {isBuffering || refreshingUrl ? (
          <ActivityIndicator color={colors.onPrimary} size="small" />
        ) : (
          <Ionicons
            color={colors.onPrimary}
            name={isPlaying ? 'pause' : 'play'}
            size={18}
            style={!isPlaying ? { marginLeft: 2 } : undefined}
          />
        )}
      </Pressable>

      <View style={{ flex: 1, gap: 5 }}>
        <View
          style={{
            height: 24,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 2.5,
          }}
        >
          {bars.map((heightRatio, idx) => {
            const filled = isActive && idx < activeBarCount
            return (
              <View
                key={idx}
                style={{
                  width: 3,
                  height: Math.max(5, Math.round(heightRatio * 22)),
                  borderRadius: 999,
                  backgroundColor: filled
                    ? colors.primary
                    : isMine
                      ? colors.outgoingBubbleBorder
                      : colors.divider,
                }}
              />
            )
          })}
        </View>

        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text
            style={[
              typography.numericTabular,
              { fontSize: 11, color: colors.textSecondary },
            ]}
          >
            {isActive && elapsedMs > 0
              ? `${formatDurationClock(elapsedMs)} / ${formatDurationClock(totalMs)}`
              : formatDurationClock(totalMs)}
          </Text>
          <Text
            style={[
              typography.bodySmall,
              { fontSize: 10, color: colors.textMuted },
            ]}
          >
            Voice note
          </Text>
        </View>
      </View>
    </View>
  )
}
