import Ionicons from '@expo/vector-icons/Ionicons'
import * as Linking from 'expo-linking'
import { useRouter } from 'expo-router'
import { useState } from 'react'
import { ActivityIndicator, Pressable, Text, View } from 'react-native'

import type { InlineBotButtonDTO } from '@/lib/api'
import { useVyronaTheme } from '@/theme/vyrona-theme'

function iconForButton(btn: InlineBotButtonDTO): keyof typeof Ionicons.glyphMap {
  const lower = btn.label.toLowerCase()
  if (lower.includes('refresh')) return 'refresh-outline'
  if (lower.includes('chart')) return 'stats-chart-outline'
  if (lower.includes('alert')) return 'notifications-outline'
  if (btn.action === 'open_url') return 'open-outline'
  if (btn.action === 'open_token') return 'pulse-outline'
  return 'flash-outline'
}

export function InlineBotButtons({
  rows,
  botId,
  messageId,
  onCallback,
}: {
  rows: InlineBotButtonDTO[][]
  botId: string | null | undefined
  messageId: string
  onCallback: (params: { botId: string; messageId: string; callbackData: string }) => Promise<void>
}) {
  const router = useRouter()
  const { colors, typography } = useVyronaTheme()
  const [busyKey, setBusyKey] = useState<string | null>(null)

  if (!rows || rows.length === 0) return null

  async function handlePress(btn: InlineBotButtonDTO, key: string) {
    if (busyKey) return
    if (btn.action === 'open_token') {
      const idx = btn.data.indexOf(':')
      if (idx > 0) {
        const assetType = btn.data.slice(0, idx) === 'rwa' ? 'rwa' : 'solana_token'
        const id = btn.data.slice(idx + 1)
        if (id) {
          router.push({ pathname: '/token/[id]', params: { id, type: assetType } })
        }
      } else {
        router.push({ pathname: '/token/[id]', params: { id: btn.data, type: 'solana_token' } })
      }
      return
    }

    if (btn.action === 'open_url') {
      if (btn.data.startsWith('https://')) {
        void Linking.openURL(btn.data)
      }
      return
    }

    if (btn.action === 'callback' && botId) {
      setBusyKey(key)
      try {
        await onCallback({ botId, messageId, callbackData: btn.data })
      } finally {
        setBusyKey(null)
      }
    }
  }

  return (
    <View style={{ marginTop: 6, gap: 6 }}>
      {rows.map((row, rIdx) => (
        <View key={rIdx} style={{ flexDirection: 'row', gap: 6 }}>
          {row.map((btn, cIdx) => {
            const key = `${rIdx}-${cIdx}`
            const isBusy = busyKey === key
            return (
              <Pressable
                key={key}
                disabled={Boolean(busyKey)}
                onPress={() => void handlePress(btn, key)}
                style={({ pressed }) => ({
                  flex: 1,
                  minHeight: 34,
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: colors.outgoingBubbleBorder,
                  backgroundColor: pressed ? colors.primary : colors.tabActiveFill,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 5,
                  paddingHorizontal: 10,
                  paddingVertical: 6,
                  opacity: busyKey && !isBusy ? 0.6 : 1,
                })}
              >
                {isBusy ? (
                  <ActivityIndicator color={colors.primary} size="small" />
                ) : (
                  <Ionicons color={colors.primary} name={iconForButton(btn)} size={14} />
                )}
                <Text
                  style={[typography.label, { fontSize: 12, color: colors.textStrong }]}
                  numberOfLines={1}
                >
                  {btn.label}
                </Text>
              </Pressable>
            )
          })}
        </View>
      ))}
    </View>
  )
}
