import Ionicons from '@expo/vector-icons/Ionicons'
import { useRouter } from 'expo-router'
import { Pressable, Text, View } from 'react-native'

import { CoinGeckoAttribution } from '@/components/CoinGeckoAttribution'
import { SparklineSvg } from '@/components/SparklineSvg'
import { TokenAvatar } from '@/components/TokenAvatar'
import type { TokenCardSnapshot } from '@/lib/api'
import { useVyronaTheme, type VyronaPalette } from '@/theme/vyrona-theme'

function formatPrice(val: number | null): string {
  if (val === null) return 'Unpriced'
  if (val >= 1) return `$${val.toLocaleString(undefined, { maximumFractionDigits: 4 })}`
  if (val >= 0.0001) return `$${val.toFixed(6)}`
  return `$${val.toExponential(2)}`
}

function formatCompact(val: number | null): string {
  if (val === null) return '—'
  if (val >= 1_000_000_000) return `$${(val / 1_000_000_000).toFixed(2)}B`
  if (val >= 1_000_000) return `$${(val / 1_000_000).toFixed(2)}M`
  if (val >= 1_000) return `$${(val / 1_000).toFixed(1)}K`
  return `$${val.toFixed(0)}`
}

function tierBadgeColors(
  tier: TokenCardSnapshot['heuristic']['tier'],
  colors: VyronaPalette,
): { bg: string; text: string } {
  switch (tier) {
    case 'low_risk':
      return { bg: colors.mintSoft, text: colors.signalMint }
    case 'rwa_regulated':
      return { bg: colors.tabActiveFill, text: colors.tabActiveLabel }
    case 'caution':
      return {
        bg: colors.isDay ? '#FEF3C7' : '#261F10',
        text: colors.isDay ? '#B45309' : colors.warning,
      }
    case 'high_risk':
      return { bg: colors.dangerSoft, text: colors.danger }
  }
}

export function TokenCard({ card }: { card: TokenCardSnapshot }) {
  const router = useRouter()
  const { colors, isDay, typography } = useVyronaTheme()
  const badge = tierBadgeColors(card.heuristic.tier, colors)
  const isUp = (card.change24hPct ?? 0) >= 0

  return (
    <Pressable
      onPress={() =>
        router.push({
          pathname: '/token/[id]',
          params: { id: card.id, type: card.assetType },
        })
      }
      style={({ pressed }) => ({
        marginTop: 8,
        overflow: 'hidden',
        borderRadius: 14,
        borderWidth: 1,
        borderColor: colors.divider,
        borderLeftWidth: 3,
        borderLeftColor: colors.signalMint,
        backgroundColor: colors.elevated,
        padding: 12,
        opacity: pressed ? 0.9 : 1,
      })}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
        <TokenAvatar imageUrl={card.imageUrl} symbol={card.symbol} size={34} isRwa={card.isRwa} />
        <View style={{ flex: 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Text style={[typography.bodyMedium, { color: colors.textStrong }]}>{card.symbol}</Text>
            {card.isRwa ? (
              <View
                style={{
                  borderRadius: 6,
                  borderWidth: 1,
                  borderColor: colors.outgoingBubbleBorder,
                  backgroundColor: colors.tabActiveFill,
                  paddingHorizontal: 6,
                  paddingVertical: 1,
                }}
              >
                <Text
                  style={[
                    typography.label,
                    { fontSize: 10, lineHeight: 13, color: colors.tabActiveLabel },
                  ]}
                >
                  RWA
                </Text>
              </View>
            ) : card.gtVerified || card.coingeckoCoinId ? (
              <Ionicons color={colors.signalMint} name="checkmark-circle" size={14} />
            ) : (
              <View
                style={{
                  borderRadius: 6,
                  backgroundColor: isDay ? '#FEF3C7' : '#261F10',
                  paddingHorizontal: 6,
                  paddingVertical: 1,
                }}
              >
                <Text
                  style={[
                    typography.label,
                    {
                      fontSize: 10,
                      lineHeight: 13,
                      color: isDay ? '#B45309' : colors.warning,
                    },
                  ]}
                >
                  Unvetted
                </Text>
              </View>
            )}
          </View>
          <Text
            style={[typography.bodySmall, { fontSize: 12, color: colors.textSecondary }]}
            numberOfLines={1}
          >
            {card.name}
          </Text>
        </View>

        <View
          style={{
            borderRadius: 999,
            backgroundColor: card.isRwa
              ? colors.tabActiveFill
              : card.gtScore !== null && card.gtScore >= 60
                ? colors.mintSoft
                : badge.bg,
            paddingHorizontal: 10,
            paddingVertical: 3,
          }}
        >
          <Text
            style={[
              typography.label,
              {
                fontSize: 10,
                lineHeight: 14,
                color: card.isRwa
                  ? colors.tabActiveLabel
                  : card.gtScore !== null && card.gtScore >= 60
                    ? colors.signalMint
                    : badge.text,
              },
            ]}
          >
            {card.isRwa
              ? 'RWA Regulated'
              : card.gtScore !== null
                ? `GT ${card.gtScore.toFixed(0)}/100`
                : card.gtVerified
                  ? 'GT Verified'
                  : card.heuristic.label}
          </Text>
        </View>
      </View>

      <View
        style={{
          marginTop: 10,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
        }}
      >
        <View>
          <Text
            style={[
              typography.numericTabularMedium,
              { fontSize: 16, color: colors.textStrong },
            ]}
          >
            {formatPrice(card.priceUsd)}
          </Text>
          <Text
            style={[
              typography.numericTabular,
              { fontSize: 12, color: isUp ? colors.signalMint : colors.danger },
            ]}
          >
            {card.change24hPct !== null
              ? `${isUp ? '+' : ''}${card.change24hPct.toFixed(2)}% 24h`
              : '—'}
          </Text>
        </View>

        {card.sparkline7d.length >= 2 ? (
          <SparklineSvg values={card.sparkline7d} width={92} height={28} positive={isUp} />
        ) : null}
      </View>

      <View style={{ marginTop: 10, flexDirection: 'row', gap: 6 }}>
        <View
          style={{
            flex: 1,
            borderRadius: 10,
            backgroundColor: colors.surface,
            borderWidth: 1,
            borderColor: colors.divider,
            paddingHorizontal: 8,
            paddingVertical: 6,
          }}
        >
          <Text style={[typography.bodySmall, { fontSize: 10, lineHeight: 13, color: colors.textSecondary }]}>
            {card.isRwa ? 'Market Cap' : 'Liquidity'}
          </Text>
          <Text
            style={[
              typography.numericTabularMedium,
              { marginTop: 2, fontSize: 12, color: colors.textStrong },
            ]}
          >
            {card.isRwa ? formatCompact(card.marketCapUsd) : formatCompact(card.liquidityUsd)}
          </Text>
        </View>

        <View
          style={{
            flex: 1,
            borderRadius: 10,
            backgroundColor: colors.surface,
            borderWidth: 1,
            borderColor: colors.divider,
            paddingHorizontal: 8,
            paddingVertical: 6,
          }}
        >
          <Text style={[typography.bodySmall, { fontSize: 10, lineHeight: 13, color: colors.textSecondary }]}>
            24h Vol
          </Text>
          <Text
            style={[
              typography.numericTabularMedium,
              { marginTop: 2, fontSize: 12, color: colors.textStrong },
            ]}
          >
            {formatCompact(card.volume24hUsd)}
          </Text>
        </View>

        {!card.isRwa ? (
          <View
            style={{
              flex: 1,
              borderRadius: 10,
              backgroundColor: colors.surface,
              borderWidth: 1,
              borderColor: colors.divider,
              paddingHorizontal: 8,
              paddingVertical: 6,
            }}
          >
            <Text style={[typography.bodySmall, { fontSize: 10, lineHeight: 13, color: colors.textSecondary }]}>
              GT Score
            </Text>
            <Text
              style={[
                typography.numericTabularMedium,
                { marginTop: 2, fontSize: 12, color: colors.textStrong },
              ]}
            >
              {card.gtScore !== null ? `${card.gtScore.toFixed(0)}/100` : '—'}
            </Text>
          </View>
        ) : null}
      </View>

      <Text
        style={[
          typography.bodySmall,
          { marginTop: 8, fontSize: 11, fontStyle: 'italic', color: colors.textSecondary },
        ]}
      >
        {card.heuristic.disclaimer}
      </Text>

      <CoinGeckoAttribution
        compact
        source={card.attribution.source}
        label={card.attribution.label}
        url={card.attribution.url}
      />
    </Pressable>
  )
}
