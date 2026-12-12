import { useEffect, useState } from 'react'
import { Image, Text, View } from 'react-native'

import { useVyronaTheme } from '@/theme/vyrona-theme'

const NIGHT_FALLBACK_TINTS = [
  { bg: '#22173A', border: '#3B2667', text: '#C49BFF' },
  { bg: '#0D241C', border: '#1E4D3B', text: '#14F195' },
  { bg: '#152236', border: '#263D5E', text: '#7DD3FC' },
  { bg: '#2A1D12', border: '#4A331E', text: '#FBBF24' },
  { bg: '#281523', border: '#4A2440', text: '#F472B6' },
] as const

const DAY_FALLBACK_TINTS = [
  { bg: '#F3ECFF', border: '#DDD0FF', text: '#7C3AED' },
  { bg: '#E6FBF1', border: '#A7F3D0', text: '#059669' },
  { bg: '#E0F2FE', border: '#BAE6FD', text: '#0284C7' },
  { bg: '#FEF3C7', border: '#FDE68A', text: '#B45309' },
  { bg: '#FCE7F3', border: '#FBCFE8', text: '#BE185D' },
] as const

function tickerMonogram(symbol: string, size: number): string {
  const clean = symbol.replace(/[^A-Za-z0-9]/g, '').toUpperCase()
  if (!clean) return 'S'
  if (size <= 22) return clean.slice(0, 1)
  if (size <= 28) return clean.slice(0, 2)
  return clean.slice(0, 3)
}

function deterministicTintIndex(symbol: string): number {
  let hash = 0
  for (let i = 0; i < symbol.length; i += 1) {
    hash = (hash * 31 + symbol.charCodeAt(i)) | 0
  }
  return Math.abs(hash) % NIGHT_FALLBACK_TINTS.length
}

function isUsableRemoteImage(url: string | null | undefined): url is string {
  if (!url) return false
  const trimmed = url.trim()
  if (!trimmed.startsWith('https://')) return false
  if (trimmed.toLowerCase().includes('missing.png')) return false
  if (/\.\?(?:|$)|\.$/.test(trimmed)) return false
  return true
}

export function TokenAvatar({
  imageUrl,
  symbol,
  size = 40,
  isRwa = false,
}: {
  imageUrl?: string | null
  symbol: string
  size?: number
  isRwa?: boolean
}) {
  const { colors, isDay, typography } = useVyronaTheme()
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    setFailed(false)
  }, [imageUrl])

  const validUri = !failed && isUsableRemoteImage(imageUrl) ? imageUrl.trim() : null
  const palette = isDay ? DAY_FALLBACK_TINTS : NIGHT_FALLBACK_TINTS
  const tint = isRwa
    ? { bg: colors.tabActiveFill, border: colors.outgoingBubbleBorder, text: colors.primary }
    : palette[deterministicTintIndex(symbol)]

  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: 999,
        overflow: 'hidden',
        borderWidth: 1,
        borderColor: validUri ? colors.divider : tint.border,
        backgroundColor: validUri ? colors.elevated : tint.bg,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {validUri ? (
        <Image
          key={validUri}
          source={{ uri: validUri }}
          style={{ width: size, height: size, borderRadius: 999 }}
          resizeMode="cover"
          onError={() => setFailed(true)}
          accessibilityLabel={`${symbol} token logo`}
        />
      ) : (
        <Text
          style={[
            typography.label,
            {
              fontSize: size <= 22 ? 10 : Math.max(9, Math.round(size * 0.28)),
              lineHeight: size <= 22 ? 12 : Math.max(12, Math.round(size * 0.34)),
              color: tint.text,
            },
          ]}
          numberOfLines={1}
        >
          {tickerMonogram(symbol, size)}
        </Text>
      )}
    </View>
  )
}
