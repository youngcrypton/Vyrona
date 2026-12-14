import Ionicons from '@expo/vector-icons/Ionicons'
import * as Linking from 'expo-linking'
import { useRouter } from 'expo-router'
import { Pressable, Text, View } from 'react-native'

import { TokenAvatar } from '@/components/TokenAvatar'
import type { AlphaCallDTO } from '@/lib/api'
import { useVyronaTheme } from '@/theme/vyrona-theme'

function formatPrice(val: number | null): string {
  if (val === null) return '—'
  if (val >= 1) return `$${val.toLocaleString(undefined, { maximumFractionDigits: 4 })}`
  if (val >= 0.0001) return `$${val.toFixed(6)}`
  return `$${val.toExponential(2)}`
}

export function AlphaCallCard({
  call,
  livePriceUsd,
  liveRoiPct,
  liveLpWarning,
  onTipPress,
}: {
  call: AlphaCallDTO
  livePriceUsd?: number
  liveRoiPct?: number
  liveLpWarning?: boolean
  onTipPress?: () => void
}) {
  const router = useRouter()
  const { colors, typography } = useVyronaTheme()
  const currentPrice = livePriceUsd ?? call.currentPriceUsd
  const roi = liveRoiPct ?? call.currentRoiPct
  const lpWarning = liveLpWarning ?? call.lpWarning

  const isPositive = roi >= 0
  const dirStyle =
    call.direction === 'bullish'
      ? { bg: colors.mintSoft, text: colors.signalMint }
      : call.direction === 'bearish'
        ? { bg: colors.dangerSoft, text: colors.danger }
        : { bg: colors.tabActiveFill, text: colors.tabActiveLabel }

  const assetId = call.assetType === 'rwa' ? call.coingeckoId ?? '' : call.tokenAddress ?? ''

  return (
    <Pressable
      onPress={() => {
        if (assetId) {
          router.push({
            pathname: '/token/[id]',
            params: { id: assetId, type: call.assetType === 'rwa' ? 'rwa' : 'solana_token' },
          })
        }
      }}
      style={({ pressed }) => ({
        marginTop: 6,
        overflow: 'hidden',
        borderRadius: 14,
        borderWidth: 1,
        borderColor: colors.outgoingBubbleBorder,
        borderLeftWidth: 3,
        borderLeftColor: colors.primary,
        backgroundColor: colors.elevated,
        padding: 12,
        opacity: pressed ? 0.9 : 1,
      })}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <TokenAvatar
            imageUrl={call.imageUrl}
            symbol={call.symbol}
            size={28}
            isRwa={call.assetType === 'rwa'}
          />
          <View
            style={{
              borderRadius: 6,
              backgroundColor: dirStyle.bg,
              paddingHorizontal: 8,
              paddingVertical: 2,
            }}
          >
            <Text
              style={[
                typography.label,
                { fontSize: 10, lineHeight: 14, textTransform: 'uppercase', color: dirStyle.text },
              ]}
            >
              {call.direction}
            </Text>
          </View>
          <Text style={[typography.bodyMedium, { color: colors.textStrong }]}>${call.symbol}</Text>
        </View>

        <View
          style={{
            borderRadius: 999,
            backgroundColor: isPositive ? colors.mintSoft : colors.dangerSoft,
            paddingHorizontal: 10,
            paddingVertical: 2,
          }}
        >
          <Text
            style={[
              typography.numericTabularMedium,
              { fontSize: 12, color: isPositive ? colors.signalMint : colors.danger },
            ]}
          >
            {isPositive ? '+' : ''}
            {roi.toFixed(2)}%
          </Text>
        </View>
      </View>

      <Text style={[typography.bodySmall, { marginTop: 8, color: colors.textPrimary }]}>
        {call.thesis}
      </Text>

      <View style={{ marginTop: 10, flexDirection: 'row', gap: 8 }}>
        <View
          style={{
            flex: 1,
            borderRadius: 10,
            backgroundColor: colors.surface,
            borderWidth: 1,
            borderColor: colors.divider,
            paddingHorizontal: 10,
            paddingVertical: 6,
          }}
        >
          <Text style={[typography.bodySmall, { fontSize: 10, lineHeight: 13, color: colors.textSecondary }]}>
            Locked Entry
          </Text>
          <Text
            style={[
              typography.numericTabularMedium,
              { marginTop: 2, fontSize: 12, color: colors.textStrong },
            ]}
          >
            {formatPrice(call.entryPriceUsd)}
          </Text>
        </View>
        <View
          style={{
            flex: 1,
            borderRadius: 10,
            backgroundColor: colors.surface,
            borderWidth: 1,
            borderColor: colors.divider,
            paddingHorizontal: 10,
            paddingVertical: 6,
          }}
        >
          <Text style={[typography.bodySmall, { fontSize: 10, lineHeight: 13, color: colors.textSecondary }]}>
            Live Price
          </Text>
          <Text
            style={[
              typography.numericTabularMedium,
              { marginTop: 2, fontSize: 12, color: colors.textStrong },
            ]}
          >
            {formatPrice(currentPrice)}
          </Text>
        </View>
      </View>

      <View style={{ marginTop: 10, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 4,
            borderRadius: 999,
            backgroundColor: colors.mintSoft,
            paddingHorizontal: 8,
            paddingVertical: 3,
          }}
        >
          <Ionicons color={colors.signalMint} name="key-outline" size={11} />
          <Text style={[typography.label, { fontSize: 10, lineHeight: 13, color: colors.signalMint }]}>
            Wallet Signed
          </Text>
        </View>

        {call.memoTxSignature ? (
          <Pressable
            onPress={() =>
              void Linking.openURL(
                call.cluster === 'solana:devnet'
                  ? `https://explorer.solana.com/tx/${call.memoTxSignature}?cluster=devnet`
                  : `https://explorer.solana.com/tx/${call.memoTxSignature}`,
              )
            }
            style={({ pressed }) => ({
              flexDirection: 'row',
              alignItems: 'center',
              gap: 4,
              borderRadius: 999,
              borderWidth: 1,
              borderColor: colors.outgoingBubbleBorder,
              backgroundColor: colors.tabActiveFill,
              paddingHorizontal: 8,
              paddingVertical: 3,
              opacity: pressed ? 0.8 : 1,
            })}
          >
            <Ionicons color={colors.tabActiveLabel} name="open-outline" size={11} />
            <Text style={[typography.label, { fontSize: 10, lineHeight: 13, color: colors.tabActiveLabel }]}>
              On-Chain Proof
            </Text>
          </Pressable>
        ) : null}

        {lpWarning ? (
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 4,
              borderRadius: 999,
              backgroundColor: colors.dangerSoft,
              paddingHorizontal: 8,
              paddingVertical: 3,
            }}
          >
            <Ionicons color={colors.danger} name="warning-outline" size={11} />
            <Text style={[typography.label, { fontSize: 10, lineHeight: 13, color: colors.danger }]}>
              Liquidity Drop
            </Text>
          </View>
        ) : null}

        {onTipPress ? (
          <Pressable
            onPress={onTipPress}
            style={({ pressed }) => ({
              marginLeft: 'auto',
              flexDirection: 'row',
              alignItems: 'center',
              gap: 4,
              borderRadius: 999,
              borderWidth: 1,
              borderColor: colors.mintBorder,
              backgroundColor: colors.mintSoft,
              paddingHorizontal: 10,
              paddingVertical: 3,
              opacity: pressed ? 0.8 : 1,
            })}
          >
            <Ionicons color={colors.signalMint} name="flash-outline" size={11} />
            <Text style={[typography.label, { fontSize: 11, lineHeight: 14, color: colors.signalMint }]}>
              Tip SOL
            </Text>
          </Pressable>
        ) : null}
      </View>
    </Pressable>
  )
}
