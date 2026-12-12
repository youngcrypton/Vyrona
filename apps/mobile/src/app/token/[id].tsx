import Ionicons from '@expo/vector-icons/Ionicons'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import * as Linking from 'expo-linking'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useState } from 'react'
import { ActivityIndicator, Modal, Pressable, ScrollView, Share, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { CoinGeckoAttribution } from '@/components/CoinGeckoAttribution'
import { CreateAlphaCallSheet } from '@/components/CreateAlphaCallSheet'
import { SetAlertSheet } from '@/components/SetAlertSheet'
import { SparklineSvg } from '@/components/SparklineSvg'
import { TokenAvatar } from '@/components/TokenAvatar'
import { useVyronaAuth } from '@/features/auth/auth-context'
import {
  fetchPoolLiquidityEvents,
  fetchRooms,
  fetchRwaIntel,
  fetchRwaMarketChart,
  fetchSolanaTokenIntel,
  fetchSolanaTokenOhlcv,
  sendRoomMessage,
} from '@/lib/api'
import { useVyronaTheme } from '@/theme/vyrona-theme'

type ChartRange = '1H' | '24H' | '7D' | '30D'
type RwaChartRange = '24H' | '7D' | '30D' | '1Y'

const RWA_CHART_DAYS: Record<RwaChartRange, '1' | '7' | '30' | '365'> = {
  '24H': '1',
  '7D': '7',
  '30D': '30',
  '1Y': '365',
}

const CHART_RANGE_PARAMS: Record<
  Exclude<ChartRange, '7D'>,
  { timeframe: 'minute' | 'hour' | 'day'; aggregate: string; limit: number }
> = {
  '1H': { timeframe: 'minute', aggregate: '5', limit: 12 },
  '24H': { timeframe: 'hour', aggregate: '1', limit: 24 },
  '30D': { timeframe: 'day', aggregate: '1', limit: 30 },
}

function formatPrice(val: number | null | undefined): string {
  if (val === null || val === undefined) return 'Unpriced'
  if (val >= 1) return `$${val.toLocaleString(undefined, { maximumFractionDigits: 4 })}`
  if (val >= 0.0001) return `$${val.toFixed(6)}`
  return `$${val.toExponential(2)}`
}

function formatCompact(val: number | null | undefined): string {
  if (val === null || val === undefined) return '—'
  if (val >= 1_000_000_000) return `$${(val / 1_000_000_000).toFixed(2)}B`
  if (val >= 1_000_000) return `$${(val / 1_000_000).toFixed(2)}M`
  if (val >= 1_000) return `$${(val / 1_000).toFixed(1)}K`
  return `$${val.toFixed(0)}`
}

function formatSupply(val: number | null | undefined): string {
  if (val === null || val === undefined) return '—'
  if (val >= 1_000_000_000_000) return `${(val / 1_000_000_000_000).toFixed(2)}T`
  if (val >= 1_000_000_000) return `${(val / 1_000_000_000).toFixed(2)}B`
  if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(2)}M`
  if (val >= 1_000) return `${(val / 1_000).toFixed(1)}K`
  return val.toLocaleString(undefined, { maximumFractionDigits: 0 })
}

function formatRelativeAge(iso: string | null | undefined): string {
  if (!iso) return '—'
  const ts = Date.parse(iso)
  if (Number.isNaN(ts)) return '—'
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000))
  if (diffSec < 60) return `${diffSec}s ago`
  const diffMin = Math.floor(diffSec / 60)
  if (diffMin < 60) return `${diffMin}m ago`
  const diffHr = Math.floor(diffMin / 60)
  if (diffHr < 24) return `${diffHr}h ago`
  const diffDays = Math.floor(diffHr / 24)
  if (diffDays < 30) return `${diffDays}d ago`
  const diffMonths = Math.floor(diffDays / 30)
  if (diffMonths < 12) return `${diffMonths}mo ago`
  return `${(diffDays / 365).toFixed(1)}y ago`
}

function formatSignedPct(val: number | null | undefined): string {
  if (val === null || val === undefined) return '—'
  return `${val >= 0 ? '+' : ''}${val.toFixed(2)}%`
}

export default function TokenIntelModal() {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const queryClient = useQueryClient()
  const { id, type } = useLocalSearchParams<{ id: string; type?: string }>()
  const assetId = typeof id === 'string' ? id : ''
  const assetType: 'solana_token' | 'rwa' = type === 'rwa' ? 'rwa' : 'solana_token'

  const { token, user } = useVyronaAuth()
  const { colors, typography } = useVyronaTheme()

  const [chartRange, setChartRange] = useState<ChartRange>('7D')
  const [rwaChartRange, setRwaChartRange] = useState<RwaChartRange>('7D')
  const [txWindow, setTxWindow] = useState<'h24' | 'h1'>('h24')
  const [shareOpen, setShareOpen] = useState(false)
  const [alphaCallOpen, setAlphaCallOpen] = useState(false)
  const [alertOpen, setAlertOpen] = useState(false)
  const [sharingRoomId, setSharingRoomId] = useState<string | null>(null)
  const [shareError, setShareError] = useState<string | null>(null)
  const [copiedNotice, setCopiedNotice] = useState(false)

  const intelQuery = useQuery({
    queryKey: ['cg', 'intel', assetType, assetId],
    queryFn: () => (assetType === 'rwa' ? fetchRwaIntel(assetId) : fetchSolanaTokenIntel(assetId)),
    enabled: Boolean(assetId),
    staleTime: 60_000,
  })

  const ohlcvQuery = useQuery({
    queryKey: ['cg', 'ohlcv', assetId, chartRange],
    queryFn: () => {
      const cfg = CHART_RANGE_PARAMS[chartRange as Exclude<ChartRange, '7D'>]
      return fetchSolanaTokenOhlcv(assetId, cfg.timeframe, cfg.aggregate, cfg.limit)
    },
    enabled: Boolean(assetId && assetType === 'solana_token' && chartRange !== '7D'),
    staleTime: 60_000,
  })

  const rwaChartQuery = useQuery({
    queryKey: ['cg', 'rwa-chart', assetId, rwaChartRange],
    queryFn: () => fetchRwaMarketChart(assetId, RWA_CHART_DAYS[rwaChartRange]),
    enabled: Boolean(assetId && assetType === 'rwa' && rwaChartRange !== '7D'),
    staleTime: 60_000,
  })

  const poolAddress = intelQuery.data?.poolAddress ?? null

  const lpQuery = useQuery({
    queryKey: ['cg', 'lp-events', poolAddress],
    queryFn: () => fetchPoolLiquidityEvents(poolAddress!),
    enabled: Boolean(poolAddress && assetType === 'solana_token'),
    staleTime: 60_000,
  })

  const roomsQuery = useQuery({
    queryKey: ['rooms', token ?? 'anon'],
    queryFn: () => fetchRooms(token),
    enabled: shareOpen,
  })

  async function handleCopyAddress() {
    if (!assetId) return
    try {
      await Share.share({ message: assetId })
      setCopiedNotice(true)
      setTimeout(() => setCopiedNotice(false), 1800)
    } catch {
      // User dismissed native share sheet
    }
  }

  async function handleShareToRoom(roomId: string) {
    if (!token || !intelQuery.data) return
    setSharingRoomId(roomId)
    setShareError(null)
    try {
      await sendRoomMessage(token, roomId, {
        body: `Shared live ${intelQuery.data.symbol} (${intelQuery.data.name}) intelligence card`,
        tokenCardRef: { assetType, id: assetId },
      })
      await queryClient.invalidateQueries({ queryKey: ['room-messages', roomId] })
      setShareOpen(false)
      router.push(`/room/${roomId}`)
    } catch (err) {
      setShareError(err instanceof Error ? err.message : 'Could not share card')
    } finally {
      setSharingRoomId(null)
    }
  }

  const data = intelQuery.data
  const isUp = (data?.change24hPct ?? 0) >= 0

  const activeChartSeries = data?.isRwa
    ? rwaChartRange === '7D'
      ? (data.sparkline7d ?? [])
      : (rwaChartQuery.data?.closes ?? data.sparkline7d ?? [])
    : chartRange === '7D'
      ? (data?.sparkline7d ?? [])
      : (ohlcvQuery.data?.closes ?? data?.sparkline7d ?? [])
  const chartIsLoading = data?.isRwa
    ? rwaChartRange !== '7D' && rwaChartQuery.isLoading
    : chartRange !== '7D' && ohlcvQuery.isLoading
  const chartIsUp =
    activeChartSeries.length >= 2
      ? activeChartSeries[activeChartSeries.length - 1] >= activeChartSeries[0]
      : isUp

  const activeTxStats =
    txWindow === 'h1' ? (data?.transactions?.h1 ?? null) : (data?.transactions?.h24 ?? null)
  const totalTxCount = activeTxStats ? activeTxStats.buys + activeTxStats.sells : 0
  const buyRatioPct =
    totalTxCount > 0 && activeTxStats ? Math.round((activeTxStats.buys / totalTxCount) * 100) : 50

  const gtPillars = data?.gtScoreDetails
    ? ([
        ['Pool', data.gtScoreDetails.pool],
        ['Transactions', data.gtScoreDetails.transaction],
        ['Creation', data.gtScoreDetails.creation],
        ['Holders', data.gtScoreDetails.holders],
        ['Info', data.gtScoreDetails.info],
      ] as const).filter(([, val]) => typeof val === 'number' && Number.isFinite(val))
    : []

  return (
    <View style={{ flex: 1, backgroundColor: colors.recessed, paddingTop: insets.top }}>
      {/* Rounded-Top 16dp Vyrona Modal Sheet Container */}
      <View
        style={{
          flex: 1,
          borderTopLeftRadius: 16,
          borderTopRightRadius: 16,
          backgroundColor: colors.recessed,
          overflow: 'hidden',
        }}
      >
        {/* Sheet Header */}
        <View
          style={{
            backgroundColor: colors.surface,
            borderBottomWidth: 1,
            borderBottomColor: colors.divider,
            paddingHorizontal: 14,
            paddingTop: 10,
            paddingBottom: 12,
            gap: 8,
          }}
        >
          <View style={{ alignItems: 'center' }}>
            <View
              style={{
                width: 36,
                height: 4,
                borderRadius: 999,
                backgroundColor: colors.divider,
              }}
            />
          </View>

          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
            <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Pressable
                onPress={() => router.back()}
                accessibilityLabel="Close token intel"
                style={({ pressed }) => ({
                  width: 34,
                  height: 34,
                  borderRadius: 999,
                  backgroundColor: colors.elevated,
                  alignItems: 'center',
                  justifyContent: 'center',
                  opacity: pressed ? 0.75 : 1,
                })}
              >
                <Ionicons color={colors.textStrong} name="close" size={19} />
              </Pressable>

              {data ? (
                <TokenAvatar imageUrl={data.imageUrl} symbol={data.symbol} size={36} isRwa={data.isRwa} />
              ) : null}

              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <Text style={[typography.title, { fontSize: 18, color: colors.textStrong }]} numberOfLines={1}>
                    {data ? data.symbol : 'Token Intel'}
                  </Text>
                  {data?.fundamentals?.marketCapRank ? (
                    <View
                      style={{
                        borderRadius: 999,
                        backgroundColor: colors.elevated,
                        borderWidth: 1,
                        borderColor: colors.divider,
                        paddingHorizontal: 7,
                        paddingVertical: 1,
                      }}
                    >
                      <Text style={[typography.numericTabularMedium, { fontSize: 10, color: colors.textSecondary }]}>
                        #{data.fundamentals.marketCapRank}
                      </Text>
                    </View>
                  ) : null}
                  <View
                    style={{
                      borderRadius: 999,
                      backgroundColor: data?.isRwa ? colors.tabActiveFill : colors.mintSoft,
                      paddingHorizontal: 8,
                      paddingVertical: 2,
                    }}
                  >
                    <Text
                      style={[
                        typography.label,
                        {
                          fontSize: 10,
                          lineHeight: 13,
                          color: data?.isRwa ? colors.primary : colors.signalMint,
                        },
                      ]}
                    >
                      {data?.isRwa ? 'RWA' : 'Solana'}
                    </Text>
                  </View>
                </View>
                {data ? (
                  <Text style={[typography.bodySmall, { fontSize: 12, color: colors.textSecondary }]} numberOfLines={1}>
                    {data.name}
                  </Text>
                ) : null}
              </View>
            </View>

            {assetId ? (
              <Pressable
                onPress={() => void handleCopyAddress()}
                style={({ pressed }) => ({
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 5,
                  borderRadius: 999,
                  borderWidth: 1,
                  borderColor: colors.divider,
                  backgroundColor: colors.elevated,
                  paddingHorizontal: 10,
                  paddingVertical: 6,
                  opacity: pressed ? 0.75 : 1,
                })}
              >
                <Ionicons color={colors.textSecondary} name="copy-outline" size={13} />
                <Text style={[typography.numericTabular, { fontSize: 11, color: colors.textPrimary }]}>
                  {copiedNotice
                    ? 'Ready'
                    : assetId.length > 12
                      ? `${assetId.slice(0, 4)}…${assetId.slice(-4)}`
                      : assetId}
                </Text>
              </Pressable>
            ) : null}
          </View>
        </View>

        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{
            paddingHorizontal: 12,
            paddingTop: 12,
            paddingBottom: Math.max(insets.bottom, 16) + 24,
            gap: 12,
          }}
        >
          {intelQuery.isLoading ? (
            <View style={{ alignItems: 'center', paddingVertical: 56, gap: 10 }}>
              <ActivityIndicator color={colors.primary} size="small" />
              <Text style={[typography.bodySmall, { color: colors.textSecondary }]}>
                Loading live CoinGecko intelligence…
              </Text>
            </View>
          ) : intelQuery.isError || !data ? (
            <View
              style={{
                borderRadius: 16,
                borderWidth: 1,
                borderColor: colors.dangerBorder,
                backgroundColor: colors.dangerSoft,
                padding: 16,
              }}
            >
              <Text style={[typography.label, { color: colors.danger }]}>
                {intelQuery.error instanceof Error ? intelQuery.error.message : 'Could not load asset'}
              </Text>
            </View>
          ) : (
            <>
              {/* Hero Price + Interactive Chart Timeframes (1H | 24H | 7D | 30D) */}
              <View
                style={{
                  borderRadius: 16,
                  borderWidth: 1,
                  borderColor: colors.divider,
                  backgroundColor: colors.surface,
                  padding: 16,
                  gap: 14,
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' }}>
                  <View>
                    <Text style={[typography.bodySmall, { fontSize: 12, color: colors.textSecondary }]}>
                      Live Price (USD)
                    </Text>
                    <Text
                      style={[
                        typography.numericTabularMedium,
                        { fontSize: 28, lineHeight: 34, color: colors.textStrong },
                      ]}
                    >
                      {formatPrice(data.priceUsd)}
                    </Text>
                  </View>

                  <View
                    style={{
                      borderRadius: 999,
                      backgroundColor: isUp ? colors.mintSoft : colors.dangerSoft,
                      paddingHorizontal: 10,
                      paddingVertical: 4,
                    }}
                  >
                    <Text
                      style={[
                        typography.numericTabularMedium,
                        { fontSize: 13, color: isUp ? colors.signalMint : colors.danger },
                      ]}
                    >
                      {data.change24hPct !== null
                        ? `${isUp ? '+' : ''}${data.change24hPct.toFixed(2)}% 24h`
                        : '—'}
                    </Text>
                  </View>
                </View>

                {data.isRwa ? (
                  <View style={{ flexDirection: 'row', gap: 6 }}>
                    {(['24H', '7D', '30D', '1Y'] as const).map((range) => {
                      const active = rwaChartRange === range
                      return (
                        <Pressable
                          key={range}
                          onPress={() => setRwaChartRange(range)}
                          style={{
                            flex: 1,
                            height: 28,
                            borderRadius: 999,
                            alignItems: 'center',
                            justifyContent: 'center',
                            backgroundColor: active ? colors.primary : colors.elevated,
                          }}
                        >
                          <Text
                            style={[
                              typography.numericTabularMedium,
                              { fontSize: 11, color: active ? colors.onPrimary : colors.textSecondary },
                            ]}
                          >
                            {range}
                          </Text>
                        </Pressable>
                      )
                    })}
                  </View>
                ) : (
                  <View style={{ flexDirection: 'row', gap: 6 }}>
                    {(['1H', '24H', '7D', '30D'] as const).map((range) => {
                      const active = chartRange === range
                      return (
                        <Pressable
                          key={range}
                          onPress={() => setChartRange(range)}
                          style={{
                            flex: 1,
                            height: 28,
                            borderRadius: 999,
                            alignItems: 'center',
                            justifyContent: 'center',
                            backgroundColor: active ? colors.primary : colors.elevated,
                          }}
                        >
                          <Text
                            style={[
                              typography.numericTabularMedium,
                              { fontSize: 11, color: active ? colors.onPrimary : colors.textSecondary },
                            ]}
                          >
                            {range}
                          </Text>
                        </Pressable>
                      )
                    })}
                  </View>
                )}

                <View
                  style={{
                    alignItems: 'center',
                    justifyContent: 'center',
                    minHeight: 104,
                    borderRadius: 12,
                    borderWidth: 1,
                    borderColor: colors.divider,
                    backgroundColor: colors.elevated,
                    paddingVertical: 12,
                  }}
                >
                  {chartIsLoading ? (
                    <ActivityIndicator color={colors.primary} size="small" />
                  ) : activeChartSeries.length >= 2 ? (
                    <>
                      <SparklineSvg values={activeChartSeries} width={286} height={74} positive={chartIsUp} />
                      <Text style={[typography.bodySmall, { marginTop: 4, fontSize: 11, color: colors.textMuted }]}>
                        {data.isRwa ? `${rwaChartRange} Tokenized RWA Price Trend` : `${chartRange} On-Chain OHLCV Trend`}
                      </Text>
                    </>
                  ) : (
                    <Text style={[typography.bodySmall, { fontSize: 12, color: colors.textMuted }]}>
                      Chart unavailable for this timeframe
                    </Text>
                  )}
                </View>

                {/* Frictionless Pill Action Row */}
                {token ? (
                  <View style={{ gap: 8 }}>
                    <Pressable
                      onPress={() => setAlphaCallOpen(true)}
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
                      <Ionicons color={colors.onPrimary} name="key-outline" size={17} />
                      <Text style={[typography.label, { fontSize: 15, color: colors.onPrimary }]}>
                        Post Signed Alpha Call
                      </Text>
                    </Pressable>

                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      <Pressable
                        onPress={() => setShareOpen(true)}
                        style={({ pressed }) => ({
                          flex: 1,
                          height: 42,
                          borderRadius: 999,
                          backgroundColor: colors.tabActiveFill,
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: 6,
                          opacity: pressed ? 0.8 : 1,
                        })}
                      >
                        <Ionicons color={colors.primary} name="paper-plane-outline" size={16} />
                        <Text style={[typography.label, { fontSize: 13, color: colors.primary }]}>
                          Share to Chat
                        </Text>
                      </Pressable>

                      <Pressable
                        onPress={() => setAlertOpen(true)}
                        style={({ pressed }) => ({
                          flex: 1,
                          height: 42,
                          borderRadius: 999,
                          borderWidth: 1,
                          borderColor: colors.divider,
                          backgroundColor: colors.surface,
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: 6,
                          opacity: pressed ? 0.8 : 1,
                        })}
                      >
                        <Ionicons color={colors.textStrong} name="notifications-outline" size={16} />
                        <Text style={[typography.label, { fontSize: 13, color: colors.textStrong }]}>
                          Set Alert
                        </Text>
                      </Pressable>
                    </View>
                  </View>
                ) : null}
              </View>

              {/* Multi-Timeframe Price & Volume Strip (5m | 15m | 1h | 6h | 24h) */}
              {!data.isRwa && data.priceChanges ? (
                <View
                  style={{
                    borderRadius: 16,
                    borderWidth: 1,
                    borderColor: colors.divider,
                    backgroundColor: colors.surface,
                    padding: 14,
                    gap: 10,
                  }}
                >
                  <Text
                    style={[
                      typography.label,
                      { fontSize: 12, textTransform: 'uppercase', letterSpacing: 0.5, color: colors.textSecondary },
                    ]}
                  >
                    Performance &amp; Volume
                  </Text>
                  <View style={{ flexDirection: 'row', gap: 6 }}>
                    {(
                      [
                        ['5m', data.priceChanges.m5, data.volumes?.m5],
                        ['15m', data.priceChanges.m15, data.volumes?.m15],
                        ['1h', data.priceChanges.h1, data.volumes?.h1],
                        ['6h', data.priceChanges.h6, data.volumes?.h6],
                        ['24h', data.priceChanges.h24, data.volumes?.h24],
                      ] as const
                    ).map(([label, pct, vol]) => {
                      const pos = (pct ?? 0) >= 0
                      return (
                        <View
                          key={label}
                          style={{
                            flex: 1,
                            alignItems: 'center',
                            borderRadius: 10,
                            borderWidth: 1,
                            borderColor: colors.divider,
                            backgroundColor: colors.elevated,
                            paddingVertical: 8,
                            paddingHorizontal: 3,
                            gap: 2,
                          }}
                        >
                          <Text style={[typography.bodySmall, { fontSize: 10, color: colors.textMuted }]}>
                            {label}
                          </Text>
                          <Text
                            style={[
                              typography.numericTabularMedium,
                              {
                                fontSize: 11,
                                color:
                                  pct === null || pct === undefined
                                    ? colors.textMuted
                                    : pos
                                      ? colors.signalMint
                                      : colors.danger,
                              },
                            ]}
                            numberOfLines={1}
                          >
                            {pct !== null && pct !== undefined ? `${pos ? '+' : ''}${pct.toFixed(1)}%` : '—'}
                          </Text>
                          <Text
                            style={[typography.numericTabular, { fontSize: 9, color: colors.textSecondary }]}
                            numberOfLines={1}
                          >
                            {formatCompact(vol)}
                          </Text>
                        </View>
                      )
                    })}
                  </View>
                </View>
              ) : null}

              {/* Buy vs. Sell Order-Flow Pressure Bar */}
              {!data.isRwa && (data.transactions?.h24 || data.transactions?.h1) ? (
                <View
                  style={{
                    borderRadius: 16,
                    borderWidth: 1,
                    borderColor: colors.divider,
                    backgroundColor: colors.surface,
                    padding: 16,
                    gap: 10,
                  }}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                    <Text
                      style={[
                        typography.label,
                        { fontSize: 12, textTransform: 'uppercase', letterSpacing: 0.5, color: colors.textSecondary },
                      ]}
                    >
                      Buy vs. Sell Pressure
                    </Text>
                    <View style={{ flexDirection: 'row', gap: 6 }}>
                      {(['h24', 'h1'] as const).map((w) => (
                        <Pressable
                          key={w}
                          onPress={() => setTxWindow(w)}
                          style={{
                            borderRadius: 999,
                            paddingHorizontal: 10,
                            paddingVertical: 3,
                            backgroundColor: txWindow === w ? colors.tabActiveFill : colors.elevated,
                          }}
                        >
                          <Text
                            style={[
                              typography.numericTabularMedium,
                              { fontSize: 11, color: txWindow === w ? colors.primary : colors.textSecondary },
                            ]}
                          >
                            {w === 'h24' ? '24H' : '1H'}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                  </View>

                  {activeTxStats ? (
                    <>
                      <View
                        style={{
                          height: 9,
                          borderRadius: 999,
                          overflow: 'hidden',
                          flexDirection: 'row',
                          backgroundColor: colors.danger,
                        }}
                      >
                        <View style={{ width: `${buyRatioPct}%`, height: '100%', backgroundColor: colors.signalMint }} />
                      </View>
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                        <View>
                          <Text style={[typography.numericTabularMedium, { fontSize: 13, color: colors.signalMint }]}>
                            {activeTxStats.buys.toLocaleString()} Buys ({buyRatioPct}%)
                          </Text>
                          <Text style={[typography.numericTabular, { fontSize: 11, color: colors.textSecondary }]}>
                            {activeTxStats.buyers.toLocaleString()} buyers
                          </Text>
                        </View>
                        <View style={{ alignItems: 'flex-end' }}>
                          <Text style={[typography.numericTabularMedium, { fontSize: 13, color: colors.danger }]}>
                            {activeTxStats.sells.toLocaleString()} Sells ({100 - buyRatioPct}%)
                          </Text>
                          <Text style={[typography.numericTabular, { fontSize: 11, color: colors.textSecondary }]}>
                            {activeTxStats.sellers.toLocaleString()} sellers
                          </Text>
                        </View>
                      </View>
                    </>
                  ) : (
                    <Text style={[typography.bodySmall, { color: colors.textSecondary }]}>
                      No transactions in this window.
                    </Text>
                  )}
                </View>
              ) : null}

              {/* RWA Multi-Timeframe Performance Strip (1h | 24h | 7d | 30d | 1y) */}
              {data.isRwa && data.rwaPriceChanges ? (
                <View
                  style={{
                    borderRadius: 16,
                    borderWidth: 1,
                    borderColor: colors.divider,
                    backgroundColor: colors.surface,
                    padding: 14,
                    gap: 10,
                  }}
                >
                  <Text
                    style={[
                      typography.label,
                      { fontSize: 12, textTransform: 'uppercase', letterSpacing: 0.5, color: colors.textSecondary },
                    ]}
                  >
                    RWA Performance
                  </Text>
                  <View style={{ flexDirection: 'row', gap: 6 }}>
                    {(
                      [
                        ['1H', data.rwaPriceChanges.h1],
                        ['24H', data.rwaPriceChanges.h24],
                        ['7D', data.rwaPriceChanges.d7],
                        ['30D', data.rwaPriceChanges.d30],
                        ['1Y', data.rwaPriceChanges.y1],
                      ] as const
                    ).map(([lbl, pct]) => {
                      const pos = (pct ?? 0) >= 0
                      return (
                        <View
                          key={lbl}
                          style={{
                            flex: 1,
                            alignItems: 'center',
                            borderRadius: 10,
                            borderWidth: 1,
                            borderColor: colors.divider,
                            backgroundColor: colors.elevated,
                            paddingVertical: 8,
                            paddingHorizontal: 3,
                            gap: 2,
                          }}
                        >
                          <Text style={[typography.bodySmall, { fontSize: 10, color: colors.textMuted }]}>
                            {lbl}
                          </Text>
                          <Text
                            style={[
                              typography.numericTabularMedium,
                              {
                                fontSize: 11,
                                color:
                                  pct === null || pct === undefined
                                    ? colors.textMuted
                                    : pos
                                      ? colors.signalMint
                                      : colors.danger,
                              },
                            ]}
                            numberOfLines={1}
                          >
                            {pct !== null && pct !== undefined ? `${pos ? '+' : ''}${pct.toFixed(1)}%` : '—'}
                          </Text>
                        </View>
                      )
                    })}
                  </View>
                </View>
              ) : null}

              {/* Market & Liquidity Snapshot */}
              <View
                style={{
                  borderRadius: 16,
                  borderWidth: 1,
                  borderColor: colors.divider,
                  backgroundColor: colors.surface,
                  padding: 16,
                  gap: 10,
                }}
              >
                <Text
                  style={[
                    typography.label,
                    { fontSize: 12, textTransform: 'uppercase', letterSpacing: 0.5, color: colors.textSecondary },
                  ]}
                >
                  {data.isRwa ? 'RWA Market Snapshot' : 'Market & Liquidity Snapshot'}
                </Text>
                {data.isRwa ? (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    <StatTile
                      label="24h High / Low"
                      value={
                        data.high24hUsd != null && data.low24hUsd != null
                          ? `${formatPrice(data.high24hUsd)} / ${formatPrice(data.low24hUsd)}`
                          : '—'
                      }
                    />
                    <StatTile label="24h Volume" value={formatCompact(data.volume24hUsd)} />
                    <StatTile
                      label="Market Cap"
                      value={
                        data.marketCapChange24hPct != null
                          ? `${formatCompact(data.marketCapUsd)} (${formatSignedPct(data.marketCapChange24hPct)})`
                          : formatCompact(data.marketCapUsd)
                      }
                    />
                    <StatTile
                      label="Asset Class"
                      value={
                        data.rwaAssetType
                          ? data.rwaAssetType.toUpperCase()
                          : 'RWA LISTED'
                      }
                    />
                    {data.perpsMarketData?.volume24hUsd != null ? (
                      <StatTile
                        label="Perps 24h Volume"
                        value={formatCompact(data.perpsMarketData.volume24hUsd)}
                      />
                    ) : null}
                    {data.perpsMarketData?.openInterest24hUsd != null ? (
                      <StatTile
                        label="Perps Open Interest"
                        value={formatCompact(data.perpsMarketData.openInterest24hUsd)}
                      />
                    ) : null}
                  </View>
                ) : (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    <StatTile label="Liquidity" value={formatCompact(data.liquidityUsd)} />
                    <StatTile label="24h Volume" value={formatCompact(data.volume24hUsd)} />
                    <StatTile label="Market Cap" value={formatCompact(data.marketCapUsd)} />
                    <StatTile label="FDV" value={formatCompact(data.fdvUsd)} />
                  </View>
                )}
              </View>

              {/* RWA Tokenized Variants & Regulated Issuers */}
              {data.isRwa && (data.rwaTokens?.length ?? 0) > 0 ? (
                <View
                  style={{
                    borderRadius: 16,
                    borderWidth: 1,
                    borderColor: colors.divider,
                    backgroundColor: colors.surface,
                    padding: 16,
                    gap: 10,
                  }}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                    <Text
                      style={[
                        typography.label,
                        { fontSize: 12, textTransform: 'uppercase', letterSpacing: 0.5, color: colors.textSecondary },
                      ]}
                    >
                      Tokenized Issuers &amp; Chains
                    </Text>
                    <Text style={[typography.numericTabular, { fontSize: 11, color: colors.textMuted }]}>
                      {data.rwaTokens!.length} {data.rwaTokens!.length === 1 ? 'token' : 'tokens'}
                    </Text>
                  </View>
                  {data.rwaTokens!.slice(0, 8).map((tok, idx) => (
                    <View
                      key={`${tok.id || tok.symbol}-${idx}`}
                      style={{
                        borderRadius: 12,
                        borderWidth: 1,
                        borderColor: colors.divider,
                        backgroundColor: colors.elevated,
                        padding: 11,
                        gap: 6,
                      }}
                    >
                      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                        <View style={{ flex: 1 }}>
                          <Text style={[typography.label, { fontSize: 13, color: colors.textStrong }]} numberOfLines={1}>
                            {tok.name} ({tok.symbol})
                          </Text>
                          <Text style={[typography.bodySmall, { fontSize: 11, color: colors.textSecondary }]} numberOfLines={1}>
                            Issuer: {tok.issuerName || 'Regulated RWA Issuer'}
                            {tok.chains.length > 0 ? ` · ${tok.chains.length} ${tok.chains.length === 1 ? 'chain' : 'chains'}` : ''}
                          </Text>
                        </View>
                        {tok.solanaAddress ? (
                          <Pressable
                            onPress={() =>
                              router.push({
                                pathname: '/token/[id]',
                                params: { id: tok.solanaAddress!, type: 'solana_token' },
                              })
                            }
                            style={({ pressed }) => ({
                              flexDirection: 'row',
                              alignItems: 'center',
                              gap: 4,
                              borderRadius: 999,
                              backgroundColor: colors.mintSoft,
                              borderWidth: 1,
                              borderColor: colors.mintBorder,
                              paddingHorizontal: 9,
                              paddingVertical: 5,
                              opacity: pressed ? 0.78 : 1,
                            })}
                          >
                            <Ionicons color={colors.signalMint} name="analytics-outline" size={12} />
                            <Text style={[typography.label, { fontSize: 11, color: colors.signalMint }]}>
                              Solana Intel
                            </Text>
                          </Pressable>
                        ) : null}
                      </View>
                      {tok.chains.length > 0 ? (
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5 }}>
                          {tok.chains.slice(0, 5).map((chain) => (
                            <View
                              key={chain}
                              style={{
                                borderRadius: 999,
                                backgroundColor: chain === 'solana' ? colors.mintSoft : colors.surface,
                                borderWidth: 1,
                                borderColor: chain === 'solana' ? colors.mintBorder : colors.divider,
                                paddingHorizontal: 8,
                                paddingVertical: 2,
                              }}
                            >
                              <Text
                                style={[
                                  typography.bodySmall,
                                  {
                                    fontSize: 10,
                                    color: chain === 'solana' ? colors.signalMint : colors.textSecondary,
                                  },
                                ]}
                              >
                                {chain}
                              </Text>
                            </View>
                          ))}
                          {tok.chains.length > 5 ? (
                            <Text style={[typography.bodySmall, { fontSize: 10, color: colors.textMuted, alignSelf: 'center' }]}>
                              +{tok.chains.length - 5} more
                            </Text>
                          ) : null}
                        </View>
                      ) : null}
                    </View>
                  ))}
                </View>
              ) : null}

              {/* Top CEX & DEX Markets for RWA */}
              {data.isRwa && (data.rwaTickers?.length ?? 0) > 0 ? (
                <View
                  style={{
                    borderRadius: 16,
                    borderWidth: 1,
                    borderColor: colors.divider,
                    backgroundColor: colors.surface,
                    padding: 16,
                    gap: 8,
                  }}
                >
                  <Text
                    style={[
                      typography.label,
                      { fontSize: 12, textTransform: 'uppercase', letterSpacing: 0.5, color: colors.textSecondary },
                    ]}
                  >
                    Top CEX &amp; DEX Markets
                  </Text>
                  {data.rwaTickers!.slice(0, 8).map((tk, idx) => (
                    <Pressable
                      key={`${tk.marketName}-${tk.pair}-${idx}`}
                      disabled={!tk.tradeUrl}
                      onPress={() => {
                        if (tk.tradeUrl) void Linking.openURL(tk.tradeUrl)
                      }}
                      style={({ pressed }) => ({
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        borderRadius: 11,
                        backgroundColor: colors.elevated,
                        paddingHorizontal: 11,
                        paddingVertical: 9,
                        opacity: pressed && tk.tradeUrl ? 0.78 : 1,
                      })}
                    >
                      <View style={{ flex: 1 }}>
                        <Text style={[typography.label, { fontSize: 13, color: colors.textStrong }]} numberOfLines={1}>
                          {tk.marketName}
                        </Text>
                        <Text style={[typography.numericTabular, { fontSize: 11, color: colors.textSecondary }]} numberOfLines={1}>
                          {tk.pair}
                          {tk.spreadPct != null ? ` · Spread ${tk.spreadPct.toFixed(2)}%` : ''}
                        </Text>
                      </View>
                      <View style={{ alignItems: 'flex-end' }}>
                        <Text style={[typography.numericTabularMedium, { fontSize: 13, color: colors.textStrong }]}>
                          {formatPrice(tk.priceUsd)}
                        </Text>
                        <Text style={[typography.numericTabular, { fontSize: 11, color: colors.textSecondary }]}>
                          Vol {formatCompact(tk.volume24hUsd)}
                        </Text>
                      </View>
                      {tk.tradeUrl ? (
                        <Ionicons color={colors.textMuted} name="open-outline" size={14} />
                      ) : null}
                    </Pressable>
                  ))}
                </View>
              ) : null}

              {/* Official CoinGecko / GeckoTerminal Trust Rating & On-Chain Facts */}
              <View
                style={{
                  borderRadius: 16,
                  borderWidth: 1,
                  borderColor: colors.divider,
                  backgroundColor: colors.surface,
                  padding: 16,
                  gap: 12,
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <Text
                    style={[
                      typography.label,
                      { fontSize: 12, textTransform: 'uppercase', letterSpacing: 0.5, color: colors.textSecondary },
                    ]}
                  >
                    {data.isRwa ? 'RWA Issuer Controls' : 'GeckoTerminal Rating & Facts'}
                  </Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    {data.gtVerified && !data.isRwa ? (
                      <View
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 4,
                          borderRadius: 999,
                          backgroundColor: colors.mintSoft,
                          paddingHorizontal: 9,
                          paddingVertical: 3,
                        }}
                      >
                        <Ionicons color={colors.signalMint} name="checkmark-circle" size={13} />
                        <Text style={[typography.label, { fontSize: 11, color: colors.signalMint }]}>
                          GT Verified
                        </Text>
                      </View>
                    ) : null}
                    {!data.isRwa && data.gtScore !== null ? (
                      <View
                        style={{
                          borderRadius: 999,
                          backgroundColor: colors.tabActiveFill,
                          paddingHorizontal: 10,
                          paddingVertical: 3,
                        }}
                      >
                        <Text style={[typography.numericTabularMedium, { fontSize: 11, color: colors.primary }]}>
                          GT {data.gtScore.toFixed(1)}/100
                        </Text>
                      </View>
                    ) : null}
                  </View>
                </View>

                {data.isRwa ? (
                  <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
                    <Ionicons color={colors.primary} name="shield-checkmark-outline" size={16} />
                    <Text style={[typography.bodySmall, { flex: 1, color: colors.textPrimary }]}>
                      Regulated RWA issuer — mint and freeze controls are standard compliance mechanisms and are not flagged as risk.
                    </Text>
                  </View>
                ) : (
                  <>
                    {/* 5-Pillar Official GT Score Breakdown */}
                    {gtPillars.length > 0 ? (
                      <View style={{ gap: 7 }}>
                        {gtPillars.map(([pillarLabel, score]) => (
                          <BucketBar
                            key={pillarLabel}
                            label={pillarLabel}
                            pct={score ?? 0}
                            color={
                              (score ?? 0) >= 70
                                ? colors.signalMint
                                : (score ?? 0) >= 40
                                  ? colors.primary
                                  : colors.warning
                            }
                            suffix="/100"
                          />
                        ))}
                      </View>
                    ) : null}

                    {/* Neutral, Factual Authority Chips with Clean Spacing */}
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      <AuthorityChip label="Mint Authority" active={data.mintAuthorityActive} />
                      <AuthorityChip label="Freeze Authority" active={data.freezeAuthorityActive} />
                    </View>

                    {/* Pool & Developer Metadata */}
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                      {data.developerHoldingPct !== null && data.developerHoldingPct !== undefined ? (
                        <StatTile label="Dev Holding" value={`${data.developerHoldingPct.toFixed(2)}%`} />
                      ) : null}
                      {data.poolCreatedAt ? (
                        <StatTile label="Pool Age" value={formatRelativeAge(data.poolCreatedAt)} />
                      ) : null}
                      {data.poolName ? (
                        <StatTile
                          label={data.poolDex ? `Top Pool (${data.poolDex})` : 'Top Pool'}
                          value={data.poolName}
                        />
                      ) : null}
                      {data.launchpadDetails ? (
                        <StatTile
                          label="Launchpad"
                          value={
                            data.launchpadDetails.completed
                              ? 'Graduated'
                              : data.launchpadDetails.graduationPercentage !== null
                                ? `${data.launchpadDetails.graduationPercentage.toFixed(0)}% Bonded`
                                : 'Active'
                          }
                        />
                      ) : null}
                    </View>
                  </>
                )}
              </View>

              {/* Full CoinGecko Market Fundamentals */}
              {data.fundamentals ? (
                <View
                  style={{
                    borderRadius: 16,
                    borderWidth: 1,
                    borderColor: colors.divider,
                    backgroundColor: colors.surface,
                    padding: 16,
                    gap: 10,
                  }}
                >
                  <Text
                    style={[
                      typography.label,
                      { fontSize: 12, textTransform: 'uppercase', letterSpacing: 0.5, color: colors.textSecondary },
                    ]}
                  >
                    CoinGecko Fundamentals
                  </Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    <StatTile
                      label="24h High / Low"
                      value={`${formatPrice(data.fundamentals.high24hUsd)} / ${formatPrice(data.fundamentals.low24hUsd)}`}
                    />
                    <StatTile
                      label="All-Time High"
                      value={`${formatPrice(data.fundamentals.athUsd)} (${formatSignedPct(data.fundamentals.athChangePct)})`}
                    />
                    <StatTile label="All-Time Low" value={formatPrice(data.fundamentals.atlUsd)} />
                    <StatTile
                      label="Circulating Supply"
                      value={formatSupply(data.fundamentals.circulatingSupply)}
                    />
                    <StatTile label="Total Supply" value={formatSupply(data.fundamentals.totalSupply)} />
                    <StatTile
                      label="Max Supply"
                      value={
                        data.fundamentals.maxSupply !== null
                          ? formatSupply(data.fundamentals.maxSupply)
                          : 'Uncapped'
                      }
                    />
                  </View>

                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    {(
                      [
                        ['7D', data.fundamentals.change7dPct],
                        ['30D', data.fundamentals.change30dPct],
                        ['1Y', data.fundamentals.change1yPct],
                      ] as const
                    ).map(([lbl, pct]) => {
                      const pos = (pct ?? 0) >= 0
                      return (
                        <View
                          key={lbl}
                          style={{
                            flex: 1,
                            alignItems: 'center',
                            borderRadius: 10,
                            borderWidth: 1,
                            borderColor: colors.divider,
                            backgroundColor: colors.elevated,
                            paddingVertical: 7,
                          }}
                        >
                          <Text style={[typography.bodySmall, { fontSize: 10, color: colors.textMuted }]}>{lbl}</Text>
                          <Text
                            style={[
                              typography.numericTabularMedium,
                              {
                                fontSize: 12,
                                color:
                                  pct === null || pct === undefined
                                    ? colors.textMuted
                                    : pos
                                      ? colors.signalMint
                                      : colors.danger,
                              },
                            ]}
                          >
                            {formatSignedPct(pct)}
                          </Text>
                        </View>
                      )
                    })}
                  </View>
                </View>
              ) : null}

              {/* Solana Holder Distribution + Top 10 Whale Wallets */}
              {data.holderBuckets && !data.isRwa ? (
                <View
                  style={{
                    borderRadius: 16,
                    borderWidth: 1,
                    borderColor: colors.divider,
                    backgroundColor: colors.surface,
                    padding: 16,
                    gap: 10,
                  }}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                    <Text
                      style={[
                        typography.label,
                        { fontSize: 12, textTransform: 'uppercase', letterSpacing: 0.5, color: colors.textSecondary },
                      ]}
                    >
                      Solana Holder Distribution
                    </Text>
                    <Text style={[typography.numericTabular, { fontSize: 12, color: colors.textSecondary }]}>
                      {data.holdersCount !== null ? `${data.holdersCount.toLocaleString()} holders` : 'Top 40'}
                    </Text>
                  </View>

                  <BucketBar label="Top 10" pct={data.holderBuckets.top_10} color={colors.signalMint} />
                  <BucketBar label="Rank 11–20" pct={data.holderBuckets['11_20']} color={colors.primary} />
                  <BucketBar label="Rank 21–40" pct={data.holderBuckets['21_40']} color={colors.titaniumSheen} />
                  <BucketBar label="Rest" pct={data.holderBuckets.rest} color={colors.textMuted} />

                  {data.topHolders.length > 0 ? (
                    <View style={{ marginTop: 6, gap: 6 }}>
                      <Text
                        style={[
                          typography.label,
                          { fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.5, color: colors.textSecondary },
                        ]}
                      >
                        Top 10 Whale Wallets
                      </Text>
                      {data.topHolders.slice(0, 10).map((holder) => (
                        <Pressable
                          key={`${holder.rank}-${holder.address}`}
                          onPress={() => void Linking.openURL(`https://solscan.io/account/${holder.address}`)}
                          style={({ pressed }) => ({
                            flexDirection: 'row',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 8,
                            borderRadius: 10,
                            backgroundColor: colors.elevated,
                            paddingHorizontal: 10,
                            paddingVertical: 8,
                            opacity: pressed ? 0.78 : 1,
                          })}
                        >
                          <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                            <Text style={[typography.numericTabularMedium, { fontSize: 11, color: colors.textMuted, width: 22 }]}>
                              #{holder.rank}
                            </Text>
                            <View style={{ flex: 1 }}>
                              <Text style={[typography.label, { fontSize: 12, color: colors.textStrong }]} numberOfLines={1}>
                                {holder.label || `${holder.address.slice(0, 4)}…${holder.address.slice(-4)}`}
                              </Text>
                              {holder.label ? (
                                <Text style={[typography.numericTabular, { fontSize: 10, color: colors.textMuted }]}>
                                  {holder.address.slice(0, 4)}…{holder.address.slice(-4)}
                                </Text>
                              ) : null}
                            </View>
                          </View>
                          <View style={{ alignItems: 'flex-end' }}>
                            <Text style={[typography.numericTabularMedium, { fontSize: 12, color: colors.signalMint }]}>
                              {holder.percentage !== null ? `${holder.percentage.toFixed(2)}%` : '—'}
                            </Text>
                            <Text style={[typography.numericTabular, { fontSize: 10, color: colors.textSecondary }]}>
                              {formatCompact(holder.valueUsd)}
                            </Text>
                          </View>
                        </Pressable>
                      ))}
                    </View>
                  ) : null}
                </View>
              ) : null}

              {/* Live On-Chain Trades Feed (Last 10 Swaps) */}
              {!data.isRwa && (data.trades?.length ?? 0) > 0 ? (
                <View
                  style={{
                    borderRadius: 16,
                    borderWidth: 1,
                    borderColor: colors.divider,
                    backgroundColor: colors.surface,
                    padding: 16,
                    gap: 8,
                  }}
                >
                  <Text
                    style={[
                      typography.label,
                      { fontSize: 12, textTransform: 'uppercase', letterSpacing: 0.5, color: colors.textSecondary },
                    ]}
                  >
                    Live On-Chain Trades
                  </Text>
                  {data.trades!.slice(0, 10).map((tr) => {
                    const isBuy = tr.kind === 'buy'
                    return (
                      <Pressable
                        key={tr.id}
                        onPress={() => void Linking.openURL(`https://solscan.io/tx/${tr.txHash}`)}
                        style={({ pressed }) => ({
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 8,
                          borderRadius: 10,
                          backgroundColor: colors.elevated,
                          paddingHorizontal: 11,
                          paddingVertical: 8,
                          opacity: pressed ? 0.78 : 1,
                        })}
                      >
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                          <View
                            style={{
                              borderRadius: 6,
                              backgroundColor: isBuy ? colors.mintSoft : colors.dangerSoft,
                              paddingHorizontal: 7,
                              paddingVertical: 2,
                            }}
                          >
                            <Text
                              style={[
                                typography.label,
                                { fontSize: 10, color: isBuy ? colors.signalMint : colors.danger },
                              ]}
                            >
                              {isBuy ? 'BUY' : 'SELL'}
                            </Text>
                          </View>
                          <View style={{ flex: 1 }}>
                            <Text style={[typography.numericTabularMedium, { fontSize: 13, color: colors.textStrong }]}>
                              {formatCompact(tr.volumeUsd)}
                            </Text>
                            <Text style={[typography.bodySmall, { fontSize: 10, color: colors.textSecondary }]} numberOfLines={1}>
                              {tr.dex || 'Solana DEX'} · {formatRelativeAge(tr.blockTimestamp)}
                            </Text>
                          </View>
                        </View>
                        <Ionicons color={colors.textMuted} name="open-outline" size={14} />
                      </Pressable>
                    )
                  })}
                </View>
              ) : null}

              {/* Recent Liquidity / LP Events */}
              {poolAddress && !data.isRwa ? (
                <View
                  style={{
                    borderRadius: 16,
                    borderWidth: 1,
                    borderColor: colors.divider,
                    backgroundColor: colors.surface,
                    padding: 16,
                    gap: 10,
                  }}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                    <Text
                      style={[
                        typography.label,
                        { fontSize: 12, textTransform: 'uppercase', letterSpacing: 0.5, color: colors.textSecondary },
                      ]}
                    >
                      Recent Liquidity Events
                    </Text>
                    {lpQuery.data?.lpDrainWarning ? (
                      <View
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 4,
                          borderRadius: 999,
                          backgroundColor: colors.dangerSoft,
                          paddingHorizontal: 10,
                          paddingVertical: 3,
                        }}
                      >
                        <Ionicons color={colors.danger} name="warning-outline" size={13} />
                        <Text style={[typography.label, { fontSize: 11, color: colors.danger }]}>
                          LP Drain Detected
                        </Text>
                      </View>
                    ) : null}
                  </View>

                  {lpQuery.isLoading ? (
                    <Text style={[typography.bodySmall, { color: colors.textSecondary }]}>
                      Checking recent LP adds and removes…
                    </Text>
                  ) : (lpQuery.data?.events.length ?? 0) === 0 ? (
                    <Text style={[typography.bodySmall, { color: colors.textSecondary }]}>
                      No recent liquidity events recorded.
                    </Text>
                  ) : (
                    lpQuery.data!.events.slice(0, 5).map((ev) => (
                      <Pressable
                        key={ev.id}
                        onPress={() => void Linking.openURL(`https://solscan.io/tx/${ev.txHash}`)}
                        style={({ pressed }) => ({
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          borderRadius: 12,
                          backgroundColor: colors.elevated,
                          paddingHorizontal: 12,
                          paddingVertical: 9,
                          opacity: pressed ? 0.78 : 1,
                        })}
                      >
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                          <Ionicons
                            color={ev.kind === 'remove' ? colors.danger : colors.signalMint}
                            name={ev.kind === 'remove' ? 'arrow-down-circle-outline' : 'arrow-up-circle-outline'}
                            size={15}
                          />
                          <Text
                            style={[
                              typography.label,
                              {
                                fontSize: 12,
                                textTransform: 'uppercase',
                                color: ev.kind === 'remove' ? colors.danger : colors.signalMint,
                              },
                            ]}
                          >
                            LP {ev.kind}
                          </Text>
                        </View>
                        <Text style={[typography.numericTabularMedium, { fontSize: 13, color: colors.textStrong }]}>
                          {formatCompact(ev.volumeUsd)}
                        </Text>
                      </Pressable>
                    ))
                  )}
                </View>
              ) : null}

              {/* About, Categories & Official Links */}
              {data.description || (data.categories?.length ?? 0) > 0 || data.links ? (
                <View
                  style={{
                    borderRadius: 16,
                    borderWidth: 1,
                    borderColor: colors.divider,
                    backgroundColor: colors.surface,
                    padding: 16,
                    gap: 10,
                  }}
                >
                  <Text
                    style={[
                      typography.label,
                      { fontSize: 12, textTransform: 'uppercase', letterSpacing: 0.5, color: colors.textSecondary },
                    ]}
                  >
                    About &amp; Official Links
                  </Text>

                  {data.description ? (
                    <Text style={[typography.bodySmall, { color: colors.textPrimary, lineHeight: 20 }]}>
                      {data.description}
                    </Text>
                  ) : null}

                  {(data.categories?.length ?? 0) > 0 ? (
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                      {data.categories!.map((cat) => (
                        <View
                          key={cat}
                          style={{
                            borderRadius: 999,
                            borderWidth: 1,
                            borderColor: colors.divider,
                            backgroundColor: colors.elevated,
                            paddingHorizontal: 10,
                            paddingVertical: 4,
                          }}
                        >
                          <Text style={[typography.bodySmall, { fontSize: 11, color: colors.textSecondary }]}>
                            {cat}
                          </Text>
                        </View>
                      ))}
                    </View>
                  ) : null}

                  {data.links ? (
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                      {data.links.website ? (
                        <LinkPill icon="globe-outline" label="Website" url={data.links.website} />
                      ) : null}
                      {data.links.twitter ? (
                        <LinkPill icon="logo-twitter" label="X" url={data.links.twitter} />
                      ) : null}
                      {data.links.discord ? (
                        <LinkPill icon="logo-discord" label="Discord" url={data.links.discord} />
                      ) : null}
                      {data.links.solscan ? (
                        <LinkPill icon="compass-outline" label="Solscan" url={data.links.solscan} />
                      ) : null}
                    </View>
                  ) : null}
                </View>
              ) : null}

              {/* Official Clickable CoinGecko Brand Kit Attribution */}
              <CoinGeckoAttribution
                source={data.attribution.source}
                label={data.attribution.label}
                url={data.attribution.url}
              />
            </>
          )}
        </ScrollView>
      </View>

      {/* Share to Chat Room Modal */}
      <Modal animationType="slide" transparent visible={shareOpen} onRequestClose={() => setShareOpen(false)}>
        <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.65)' }}>
          <View
            style={{
              borderTopLeftRadius: 24,
              borderTopRightRadius: 24,
              borderTopWidth: 1,
              borderColor: colors.divider,
              backgroundColor: colors.surface,
              padding: 20,
              paddingBottom: Math.max(insets.bottom, 16) + 8,
              gap: 12,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Text style={[typography.title, { fontSize: 18, color: colors.textStrong }]}>
                Share Card to Room
              </Text>
              <Pressable onPress={() => setShareOpen(false)} style={{ padding: 4 }}>
                <Ionicons color={colors.textSecondary} name="close" size={22} />
              </Pressable>
            </View>

            {shareError ? (
              <Text style={[typography.bodySmall, { color: colors.danger }]}>{shareError}</Text>
            ) : null}

            {(roomsQuery.data?.rooms ?? []).map((room) => {
              const disabled = Boolean(room.isSgtGated && !user?.hasSgt) || Boolean(sharingRoomId)
              return (
                <Pressable
                  key={room.id}
                  disabled={disabled}
                  onPress={() => void handleShareToRoom(room.id)}
                  style={({ pressed }) => ({
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    borderRadius: 14,
                    borderWidth: 1,
                    borderColor: colors.divider,
                    backgroundColor: colors.elevated,
                    padding: 14,
                    opacity: disabled ? 0.45 : pressed ? 0.8 : 1,
                  })}
                >
                  <Text style={[typography.bodyMedium, { color: colors.textStrong }]}>{room.title}</Text>
                  <Text style={[typography.label, { fontSize: 13, color: colors.primary }]}>
                    {sharingRoomId === room.id
                      ? 'Sending…'
                      : room.isSgtGated && !user?.hasSgt
                        ? 'SGT Only'
                        : 'Share Card'}
                  </Text>
                </Pressable>
              )
            })}
          </View>
        </View>
      </Modal>

      {data ? (
        <>
          <CreateAlphaCallSheet
            visible={alphaCallOpen}
            assetType={assetType}
            tokenAddress={data.tokenAddress}
            coingeckoId={data.coingeckoCoinId ?? (assetType === 'rwa' ? data.id : null)}
            symbol={data.symbol}
            onClose={() => setAlphaCallOpen(false)}
          />
          <SetAlertSheet
            visible={alertOpen}
            assetType={assetType}
            tokenAddress={data.tokenAddress}
            poolAddress={data.poolAddress}
            coingeckoId={data.coingeckoCoinId ?? (assetType === 'rwa' ? data.id : null)}
            symbol={data.symbol}
            currentPriceUsd={data.priceUsd}
            currentLiquidityUsd={data.liquidityUsd}
            onClose={() => setAlertOpen(false)}
          />
        </>
      ) : null}
    </View>
  )
}

function StatTile({ label, value }: { label: string; value: string }) {
  const { colors, typography } = useVyronaTheme()
  return (
    <View
      style={{
        minWidth: '47%',
        flex: 1,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: colors.divider,
        backgroundColor: colors.elevated,
        padding: 11,
      }}
    >
      <Text style={[typography.bodySmall, { fontSize: 11, color: colors.textSecondary }]}>{label}</Text>
      <Text
        style={[typography.numericTabularMedium, { marginTop: 2, fontSize: 14, color: colors.textStrong }]}
        numberOfLines={1}
      >
        {value}
      </Text>
    </View>
  )
}

function AuthorityChip({ label, active }: { label: string; active: boolean }) {
  const { colors, typography } = useVyronaTheme()
  return (
    <View
      style={{
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 8,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: active ? colors.divider : colors.mintBorder,
        backgroundColor: active ? colors.elevated : colors.mintSoft,
        paddingHorizontal: 11,
        paddingVertical: 9,
      }}
    >
      <Text style={[typography.bodySmall, { fontSize: 11, color: colors.textSecondary, flexShrink: 1 }]} numberOfLines={1}>
        {label}
      </Text>
      <Text
        style={[
          typography.label,
          { fontSize: 11, color: active ? colors.textStrong : colors.signalMint, flexShrink: 0 },
        ]}
      >
        {active ? 'Active' : 'Revoked'}
      </Text>
    </View>
  )
}

function LinkPill({
  icon,
  label,
  url,
}: {
  icon: keyof typeof Ionicons.glyphMap
  label: string
  url: string
}) {
  const { colors, typography } = useVyronaTheme()
  return (
    <Pressable
      onPress={() => void Linking.openURL(url)}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        borderRadius: 999,
        borderWidth: 1,
        borderColor: colors.outgoingBubbleBorder,
        backgroundColor: colors.tabActiveFill,
        paddingHorizontal: 12,
        paddingVertical: 6,
        opacity: pressed ? 0.78 : 1,
      })}
    >
      <Ionicons color={colors.primary} name={icon} size={14} />
      <Text style={[typography.label, { fontSize: 12, color: colors.primary }]}>{label}</Text>
    </Pressable>
  )
}

function BucketBar({
  label,
  pct,
  color,
  suffix = '%',
}: {
  label: string
  pct: number | null
  color: string
  suffix?: string
}) {
  const { colors, typography } = useVyronaTheme()
  const safePct = pct !== null ? Math.min(Math.max(pct, 0), 100) : 0
  return (
    <View style={{ gap: 4 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Text style={[typography.bodySmall, { fontSize: 12, color: colors.textPrimary }]}>{label}</Text>
        <Text style={[typography.numericTabularMedium, { fontSize: 12, color: colors.textStrong }]}>
          {pct !== null ? `${pct.toFixed(1)}${suffix}` : '—'}
        </Text>
      </View>
      <View
        style={{
          height: 7,
          overflow: 'hidden',
          borderRadius: 999,
          backgroundColor: colors.elevated,
        }}
      >
        <View style={{ width: `${safePct}%`, height: '100%', borderRadius: 999, backgroundColor: color }} />
      </View>
    </View>
  )
}
