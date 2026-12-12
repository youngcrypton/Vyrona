import Ionicons from '@expo/vector-icons/Ionicons'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { useRouter } from 'expo-router'
import { useMemo, useRef, useState, type ComponentRef } from 'react'
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { CoinGeckoAttribution } from '@/components/CoinGeckoAttribution'
import { SparklineSvg } from '@/components/SparklineSvg'
import { TokenAvatar } from '@/components/TokenAvatar'
import {
  fetchRwaMarkets,
  fetchSkrSnapshot,
  fetchSolanaPulse,
  searchVyronaAssets,
  type PulsePoolItem,
  type RwaMarketItem,
} from '@/lib/api'
import { useVyronaTheme } from '@/theme/vyrona-theme'

type PulseTab = 'trending' | 'new' | 'radar' | 'rwas'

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

export default function PulseTabScreen() {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { chrome, colors, typography } = useVyronaTheme()

  const scrollRef = useRef<ComponentRef<typeof ScrollView> | null>(null)
  const searchInputRef = useRef<ComponentRef<typeof TextInput> | null>(null)

  const [activeTab, setActiveTab] = useState<PulseTab>('trending')
  const [searchText, setSearchText] = useState('')
  const trimmedSearch = searchText.trim()

  const skrQuery = useQuery({
    queryKey: ['cg', 'skr'],
    queryFn: fetchSkrSnapshot,
    staleTime: 60_000,
  })

  const pulseQuery = useInfiniteQuery({
    queryKey: ['cg', 'pulse', activeTab],
    initialPageParam: 1,
    queryFn: ({ pageParam }) =>
      fetchSolanaPulse(activeTab as 'trending' | 'new' | 'radar', pageParam),
    getNextPageParam: (lastPage) =>
      lastPage.hasMore && lastPage.page < 10 ? lastPage.page + 1 : undefined,
    enabled: activeTab !== 'rwas' && trimmedSearch.length < 2,
    staleTime: 60_000,
  })

  const rwaQuery = useInfiniteQuery({
    queryKey: ['cg', 'rwa', 'markets'],
    initialPageParam: 1,
    queryFn: ({ pageParam }) => fetchRwaMarkets(pageParam),
    getNextPageParam: (lastPage) =>
      lastPage.hasMore && lastPage.page < 5 ? lastPage.page + 1 : undefined,
    enabled: activeTab === 'rwas' && trimmedSearch.length < 2,
    staleTime: 60_000,
  })

  const searchQuery = useQuery({
    queryKey: ['cg', 'search', trimmedSearch],
    queryFn: () => searchVyronaAssets(trimmedSearch),
    enabled: trimmedSearch.length >= 2,
    staleTime: 30_000,
  })

  // Deduplicate tokens cleanly across loaded pages (keep highest-liquidity pool per mint)
  const dedupedPulseItems = useMemo(() => {
    const byMint = new Map<string, PulsePoolItem>()
    for (const page of pulseQuery.data?.pages ?? []) {
      for (const item of page.items) {
        const existing = byMint.get(item.tokenAddress)
        if (!existing || (item.liquidityUsd ?? -1) > (existing.liquidityUsd ?? -1)) {
          byMint.set(item.tokenAddress, item)
        }
      }
    }
    return Array.from(byMint.values())
  }, [pulseQuery.data?.pages])

  const dedupedRwaItems = useMemo(() => {
    const byId = new Map<string, RwaMarketItem>()
    for (const page of rwaQuery.data?.pages ?? []) {
      for (const item of page.items) {
        if (!byId.has(item.id)) {
          byId.set(item.id, item)
        }
      }
    }
    return Array.from(byId.values())
  }, [rwaQuery.data?.pages])

  const rwaIssuersCount = rwaQuery.data?.pages?.[0]?.issuersCount ?? null

  function openToken(id: string, type: 'solana_token' | 'rwa') {
    router.push({ pathname: '/token/[id]', params: { id, type } })
  }

  function focusSearchFromFooter() {
    scrollRef.current?.scrollTo({ y: 0, animated: true })
    setTimeout(() => searchInputRef.current?.focus(), 180)
  }

  const isRefreshing =
    (pulseQuery.isRefetching && !pulseQuery.isFetchingNextPage) ||
    (rwaQuery.isRefetching && !rwaQuery.isFetchingNextPage) ||
    skrQuery.isRefetching

  const bottomClearance =
    Math.max(insets.bottom, 0) +
    chrome.floatingBottomNavHeight +
    chrome.floatingBottomNavBottomInset +
    28

  return (
    <View style={{ flex: 1, backgroundColor: colors.page }}>
      {/* Top 40dp Search Pill + Quick Camera QR Scanner Button */}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: chrome.searchFieldSideMargin,
          paddingTop: 4,
          paddingBottom: 8,
          gap: 8,
        }}
      >
        <View
          style={{
            flex: 1,
            height: chrome.searchFieldHeight,
            borderRadius: 999,
            backgroundColor: colors.searchFill,
            flexDirection: 'row',
            alignItems: 'center',
            paddingHorizontal: 14,
            gap: 8,
          }}
        >
          <Ionicons color={colors.textMuted} name="search-outline" size={17} />
          <TextInput
            ref={searchInputRef}
            autoCapitalize="none"
            autoCorrect={false}
            style={[
              typography.body,
              {
                flex: 1,
                fontSize: 14,
                lineHeight: 18,
                paddingVertical: 0,
                color: colors.textPrimary,
              },
            ]}
            placeholder="Search token, Solana address, or RWA"
            placeholderTextColor={colors.textMuted}
            value={searchText}
            onChangeText={setSearchText}
          />
          {trimmedSearch.length > 0 ? (
            <Pressable onPress={() => setSearchText('')} hitSlop={8}>
              <Ionicons color={colors.textMuted} name="close-circle" size={17} />
            </Pressable>
          ) : null}
        </View>

        <Pressable
          onPress={() => router.push('/scanner')}
          accessibilityLabel="Scan token QR code"
          style={({ pressed }) => ({
            width: chrome.searchFieldHeight,
            height: chrome.searchFieldHeight,
            borderRadius: 999,
            borderWidth: 1,
            borderColor: colors.divider,
            backgroundColor: colors.surface,
            alignItems: 'center',
            justifyContent: 'center',
            opacity: pressed ? 0.75 : 1,
          })}
        >
          <Ionicons color={colors.signalMint} name="scan-outline" size={19} />
        </Pressable>
      </View>

      {/* 28dp Rounded Category Pill Strip (Hidden while actively searching) */}
      {trimmedSearch.length < 2 ? (
        <View
          style={{
            borderBottomWidth: 1,
            borderBottomColor: colors.divider,
            paddingBottom: 10,
          }}
        >
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ paddingHorizontal: 12, gap: 8 }}
          >
            {(
              [
                ['trending', 'Trending'],
                ['new', 'New'],
                ['radar', 'Radar'],
                ['rwas', 'RWAs'],
              ] as const
            ).map(([key, label]) => {
              const active = activeTab === key
              return (
                <Pressable
                  key={key}
                  onPress={() => setActiveTab(key)}
                  style={{
                    height: chrome.folderTabSelectedPillHeight,
                    borderRadius: 999,
                    paddingHorizontal: 14,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: active ? colors.primary : colors.elevated,
                  }}
                >
                  <Text
                    style={[
                      typography.label,
                      {
                        fontSize: 13,
                        lineHeight: 16,
                        color: active ? colors.onPrimary : colors.textSecondary,
                      },
                    ]}
                  >
                    {label}
                  </Text>
                </Pressable>
              )
            })}
          </ScrollView>
        </View>
      ) : null}

      <ScrollView
        ref={scrollRef}
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: bottomClearance }}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={() => {
              void skrQuery.refetch()
              if (activeTab === 'rwas') void rwaQuery.refetch()
              else void pulseQuery.refetch()
            }}
            tintColor={colors.primary}
          />
        }
      >
        {trimmedSearch.length >= 2 ? (
          <View style={{ paddingTop: 10 }}>
            <Text
              style={[
                typography.label,
                {
                  paddingHorizontal: 16,
                  paddingBottom: 8,
                  fontSize: 12,
                  textTransform: 'uppercase',
                  letterSpacing: 0.5,
                  color: colors.textSecondary,
                },
              ]}
            >
              Results for &ldquo;{trimmedSearch}&rdquo;
            </Text>

            {searchQuery.isLoading ? (
              <Text style={[typography.bodySmall, { paddingHorizontal: 16, paddingVertical: 20, color: colors.textSecondary }]}>
                Searching CoinGecko &amp; GeckoTerminal…
              </Text>
            ) : searchQuery.isError ? (
              <Text style={[typography.bodySmall, { paddingHorizontal: 16, paddingVertical: 14, color: colors.danger }]}>
                {searchQuery.error instanceof Error ? searchQuery.error.message : 'Search failed'}
              </Text>
            ) : (
              <>
                {(searchQuery.data?.solanaTokens ?? []).map((tok, idx) => (
                  <View key={tok.tokenAddress}>
                    {idx > 0 ? (
                      <View style={{ marginLeft: 68, height: 1, backgroundColor: colors.divider }} />
                    ) : null}
                    <Pressable
                      onPress={() => openToken(tok.tokenAddress, 'solana_token')}
                      style={({ pressed }) => ({
                        flexDirection: 'row',
                        alignItems: 'center',
                        paddingHorizontal: 16,
                        paddingVertical: 11,
                        gap: 12,
                        backgroundColor: pressed ? colors.surface : colors.page,
                      })}
                    >
                      <TokenAvatar imageUrl={tok.imageUrl} symbol={tok.symbol} size={40} />
                      <View style={{ flex: 1 }}>
                        <Text style={[typography.bodyMedium, { color: colors.textStrong }]} numberOfLines={1}>
                          {tok.symbol}
                        </Text>
                        <Text style={[typography.bodySmall, { color: colors.textSecondary }]} numberOfLines={1}>
                          {tok.name}
                        </Text>
                      </View>
                      <View style={{ alignItems: 'flex-end' }}>
                        <Text style={[typography.numericTabularMedium, { fontSize: 14, color: colors.textStrong }]}>
                          {formatPrice(tok.priceUsd)}
                        </Text>
                        <Text style={[typography.numericTabular, { fontSize: 12, color: colors.textSecondary }]}>
                          Liq {formatCompact(tok.liquidityUsd)}
                        </Text>
                      </View>
                    </Pressable>
                  </View>
                ))}

                {(searchQuery.data?.rwas ?? []).map((rwa) => (
                  <View key={rwa.id}>
                    <View style={{ marginLeft: 68, height: 1, backgroundColor: colors.divider }} />
                    <Pressable
                      onPress={() => openToken(rwa.id, 'rwa')}
                      style={({ pressed }) => ({
                        flexDirection: 'row',
                        alignItems: 'center',
                        paddingHorizontal: 16,
                        paddingVertical: 11,
                        gap: 12,
                        backgroundColor: pressed ? colors.surface : colors.page,
                      })}
                    >
                      <TokenAvatar imageUrl={rwa.imageUrl} symbol={rwa.symbol} size={40} isRwa />
                      <View style={{ flex: 1 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                          <Text style={[typography.bodyMedium, { color: colors.textStrong }]} numberOfLines={1}>
                            {rwa.symbol}
                          </Text>
                          <View
                            style={{
                              borderRadius: 999,
                              backgroundColor: colors.tabActiveFill,
                              paddingHorizontal: 6,
                              paddingVertical: 1,
                            }}
                          >
                            <Text style={[typography.label, { fontSize: 9, color: colors.primary }]}>RWA</Text>
                          </View>
                        </View>
                        <Text style={[typography.bodySmall, { color: colors.textSecondary }]} numberOfLines={1}>
                          {rwa.name}
                        </Text>
                      </View>
                      <Text style={[typography.numericTabularMedium, { fontSize: 14, color: colors.textStrong }]}>
                        {formatPrice(rwa.priceUsd)}
                      </Text>
                    </Pressable>
                  </View>
                ))}

                {(searchQuery.data?.solanaTokens.length ?? 0) === 0 &&
                (searchQuery.data?.rwas.length ?? 0) === 0 ? (
                  <Text style={[typography.bodySmall, { paddingHorizontal: 16, paddingVertical: 20, color: colors.textSecondary }]}>
                    No matching Solana tokens or RWAs found. Try pasting the exact Solana mint address.
                  </Text>
                ) : null}

                <View style={{ paddingHorizontal: 12, marginTop: 10 }}>
                  <CoinGeckoAttribution source="geckoterminal" />
                </View>
              </>
            )}
          </View>
        ) : (
          <>
            {/* Compact SKR Ecosystem Spotlight Card */}
            {skrQuery.data ? (
              <View style={{ paddingHorizontal: 12, paddingTop: 10 }}>
                <Pressable
                  onPress={() => openToken(skrQuery.data.mint, 'solana_token')}
                  style={({ pressed }) => ({
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    borderRadius: 16,
                    borderWidth: 1,
                    borderColor: colors.mintBorder,
                    backgroundColor: colors.mintSoft,
                    paddingHorizontal: 14,
                    paddingVertical: 12,
                    opacity: pressed ? 0.85 : 1,
                  })}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <TokenAvatar
                      imageUrl={skrQuery.data.imageUrl}
                      symbol={skrQuery.data.symbol}
                      size={40}
                    />
                    <View>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <Text style={[typography.bodyMedium, { color: colors.textStrong }]}>SKR</Text>
                        <Text style={[typography.label, { fontSize: 11, color: colors.signalMint }]}>
                          Seeker Ecosystem
                        </Text>
                      </View>
                      <Text style={[typography.numericTabular, { fontSize: 12, color: colors.textSecondary }]}>
                        Liq {formatCompact(skrQuery.data.totalReserveUsd)} · GT{' '}
                        {skrQuery.data.gtScore !== null ? skrQuery.data.gtScore.toFixed(0) : '—'}
                      </Text>
                    </View>
                  </View>

                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={[typography.numericTabularMedium, { fontSize: 15, color: colors.textStrong }]}>
                      {formatPrice(skrQuery.data.priceUsd)}
                    </Text>
                    <Text
                      style={[
                        typography.numericTabularMedium,
                        {
                          fontSize: 12,
                          color:
                            (skrQuery.data.change24hPct ?? 0) >= 0
                              ? colors.signalMint
                              : colors.danger,
                        },
                      ]}
                    >
                      {skrQuery.data.change24hPct !== null
                        ? `${skrQuery.data.change24hPct >= 0 ? '+' : ''}${skrQuery.data.change24hPct.toFixed(2)}%`
                        : '—'}
                    </Text>
                  </View>
                </Pressable>
              </View>
            ) : null}

            {activeTab === 'rwas' ? (
              <View style={{ paddingTop: 10 }}>
                <Text
                  style={[
                    typography.bodySmall,
                    { paddingHorizontal: 16, paddingBottom: 8, fontSize: 12, color: colors.textSecondary },
                  ]}
                >
                  Regulated RWA &amp; tokenized stocks ({rwaIssuersCount ?? '—'} issuers tracked; mint/freeze controls exempt).
                </Text>

                {rwaQuery.isLoading ? (
                  <Text style={[typography.bodySmall, { paddingHorizontal: 16, paddingVertical: 28, color: colors.textSecondary }]}>
                    Loading CoinGecko RWA markets…
                  </Text>
                ) : rwaQuery.isError ? (
                  <Text style={[typography.bodySmall, { paddingHorizontal: 16, paddingVertical: 14, color: colors.danger }]}>
                    {rwaQuery.error instanceof Error ? rwaQuery.error.message : 'Failed to load RWAs'}
                  </Text>
                ) : (
                  <View style={{ borderTopWidth: 1, borderTopColor: colors.divider }}>
                    {dedupedRwaItems.map((item, idx) => {
                      const isUp = (item.change24hPct ?? 0) >= 0
                      return (
                        <View key={item.id}>
                          {idx > 0 ? (
                            <View style={{ marginLeft: 68, height: 1, backgroundColor: colors.divider }} />
                          ) : null}
                          <Pressable
                            onPress={() => openToken(item.id, 'rwa')}
                            style={({ pressed }) => ({
                              flexDirection: 'row',
                              alignItems: 'center',
                              paddingHorizontal: 16,
                              paddingVertical: 11,
                              gap: 12,
                              backgroundColor: pressed ? colors.surface : colors.page,
                            })}
                          >
                            <TokenAvatar imageUrl={item.imageUrl} symbol={item.symbol} size={40} isRwa />

                            <View style={{ flex: 1, paddingRight: 6 }}>
                              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                <Text style={[typography.bodyMedium, { color: colors.textStrong }]} numberOfLines={1}>
                                  {item.symbol}
                                </Text>
                                <View
                                  style={{
                                    borderRadius: 999,
                                    backgroundColor: colors.tabActiveFill,
                                    paddingHorizontal: 6,
                                    paddingVertical: 1,
                                  }}
                                >
                                  <Text
                                    style={[
                                      typography.label,
                                      { fontSize: 9, textTransform: 'uppercase', color: colors.primary },
                                    ]}
                                  >
                                    {item.rwaAssetType}
                                  </Text>
                                </View>
                              </View>
                              <Text style={[typography.bodySmall, { color: colors.textSecondary }]} numberOfLines={1}>
                                {item.name}
                              </Text>
                            </View>

                            {item.sparkline7d.length >= 2 ? (
                              <SparklineSvg values={item.sparkline7d} width={56} height={22} positive={isUp} />
                            ) : null}

                            <View style={{ alignItems: 'flex-end', minWidth: 78 }}>
                              <Text style={[typography.numericTabularMedium, { fontSize: 14, color: colors.textStrong }]}>
                                {formatPrice(item.priceUsd)}
                              </Text>
                              <Text
                                style={[
                                  typography.numericTabular,
                                  { fontSize: 12, color: isUp ? colors.signalMint : colors.danger },
                                ]}
                              >
                                {item.change24hPct !== null
                                  ? `${isUp ? '+' : ''}${item.change24hPct.toFixed(2)}%`
                                  : '—'}
                              </Text>
                            </View>
                          </Pressable>
                        </View>
                      )
                    })}
                  </View>
                )}

                {rwaQuery.hasNextPage ? (
                  <View style={{ paddingHorizontal: 16, paddingTop: 14 }}>
                    <Pressable
                      disabled={rwaQuery.isFetchingNextPage}
                      onPress={() => void rwaQuery.fetchNextPage()}
                      style={({ pressed }) => ({
                        height: 42,
                        borderRadius: 999,
                        borderWidth: 1,
                        borderColor: colors.outgoingBubbleBorder,
                        backgroundColor: colors.tabActiveFill,
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 8,
                        opacity: pressed || rwaQuery.isFetchingNextPage ? 0.75 : 1,
                      })}
                    >
                      {rwaQuery.isFetchingNextPage ? (
                        <ActivityIndicator color={colors.primary} size="small" />
                      ) : (
                        <Ionicons color={colors.primary} name="add-circle-outline" size={17} />
                      )}
                      <Text style={[typography.label, { fontSize: 13, color: colors.primary }]}>
                        {rwaQuery.isFetchingNextPage ? 'Loading More RWAs…' : 'Load More Coins'}
                      </Text>
                    </Pressable>
                  </View>
                ) : null}

                <View style={{ paddingHorizontal: 16, paddingTop: 10 }}>
                  <Pressable
                    onPress={focusSearchFromFooter}
                    style={({ pressed }) => ({
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 6,
                      borderRadius: 12,
                      borderWidth: 1,
                      borderColor: colors.divider,
                      backgroundColor: colors.surface,
                      paddingHorizontal: 12,
                      paddingVertical: 10,
                      opacity: pressed ? 0.8 : 1,
                    })}
                  >
                    <Ionicons color={colors.textSecondary} name="search-outline" size={15} />
                    <Text style={[typography.bodySmall, { fontSize: 12, color: colors.textSecondary }]}>
                      Looking for another token? Search all Solana tokens or paste any address
                    </Text>
                  </Pressable>
                </View>

                <View style={{ paddingHorizontal: 12, marginTop: 10 }}>
                  <CoinGeckoAttribution source="coingecko" />
                </View>
              </View>
            ) : (
              <View style={{ paddingTop: 10 }}>
                {activeTab === 'radar' ? (
                  <Text
                    style={[
                      typography.bodySmall,
                      { paddingHorizontal: 16, paddingBottom: 8, fontSize: 12, color: colors.textSecondary },
                    ]}
                  >
                    Solana Megafilter Radar: good GT Score and liquidity at least $10K.
                  </Text>
                ) : null}

                {pulseQuery.isLoading ? (
                  <Text style={[typography.bodySmall, { paddingHorizontal: 16, paddingVertical: 28, color: colors.textSecondary }]}>
                    Loading live Solana pools…
                  </Text>
                ) : pulseQuery.isError ? (
                  <Text style={[typography.bodySmall, { paddingHorizontal: 16, paddingVertical: 14, color: colors.danger }]}>
                    {pulseQuery.error instanceof Error ? pulseQuery.error.message : 'Failed to load pools'}
                  </Text>
                ) : (
                  <View style={{ borderTopWidth: 1, borderTopColor: colors.divider }}>
                    {dedupedPulseItems.map((item, idx) => {
                      const isUp = (item.change24hPct ?? 0) >= 0
                      return (
                        <View key={item.tokenAddress}>
                          {idx > 0 ? (
                            <View style={{ marginLeft: 68, height: 1, backgroundColor: colors.divider }} />
                          ) : null}
                          <Pressable
                            onPress={() => openToken(item.tokenAddress, 'solana_token')}
                            style={({ pressed }) => ({
                              flexDirection: 'row',
                              alignItems: 'center',
                              paddingHorizontal: 16,
                              paddingVertical: 11,
                              gap: 12,
                              backgroundColor: pressed ? colors.surface : colors.page,
                            })}
                          >
                            <TokenAvatar imageUrl={item.imageUrl} symbol={item.symbol} size={40} />

                            <View style={{ flex: 1, paddingRight: 8 }}>
                              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                                <Text style={[typography.bodyMedium, { color: colors.textStrong }]} numberOfLines={1}>
                                  {item.symbol}
                                </Text>
                                {item.coingeckoCoinId ? (
                                  <Ionicons color={colors.signalMint} name="checkmark-circle" size={13} />
                                ) : null}
                              </View>
                              <Text style={[typography.bodySmall, { color: colors.textSecondary }]} numberOfLines={1}>
                                {item.poolName}
                              </Text>
                            </View>

                            <View style={{ alignItems: 'flex-end' }}>
                              <Text style={[typography.numericTabularMedium, { fontSize: 14, color: colors.textStrong }]}>
                                {formatPrice(item.priceUsd)}
                              </Text>
                              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                <Text
                                  style={[
                                    typography.numericTabular,
                                    { fontSize: 12, color: isUp ? colors.signalMint : colors.danger },
                                  ]}
                                >
                                  {item.change24hPct !== null
                                    ? `${isUp ? '+' : ''}${item.change24hPct.toFixed(2)}%`
                                    : '—'}
                                </Text>
                                <Text style={[typography.numericTabular, { fontSize: 11, color: colors.textMuted }]}>
                                  Liq {formatCompact(item.liquidityUsd)}
                                </Text>
                              </View>
                            </View>
                          </Pressable>
                        </View>
                      )
                    })}
                  </View>
                )}

                {pulseQuery.hasNextPage ? (
                  <View style={{ paddingHorizontal: 16, paddingTop: 14 }}>
                    <Pressable
                      disabled={pulseQuery.isFetchingNextPage}
                      onPress={() => void pulseQuery.fetchNextPage()}
                      style={({ pressed }) => ({
                        height: 42,
                        borderRadius: 999,
                        borderWidth: 1,
                        borderColor: colors.outgoingBubbleBorder,
                        backgroundColor: colors.tabActiveFill,
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 8,
                        opacity: pressed || pulseQuery.isFetchingNextPage ? 0.75 : 1,
                      })}
                    >
                      {pulseQuery.isFetchingNextPage ? (
                        <ActivityIndicator color={colors.primary} size="small" />
                      ) : (
                        <Ionicons color={colors.primary} name="add-circle-outline" size={17} />
                      )}
                      <Text style={[typography.label, { fontSize: 13, color: colors.primary }]}>
                        {pulseQuery.isFetchingNextPage ? 'Loading More Coins…' : 'Load More Coins'}
                      </Text>
                    </Pressable>
                  </View>
                ) : null}

                <View style={{ paddingHorizontal: 16, paddingTop: 10 }}>
                  <Pressable
                    onPress={focusSearchFromFooter}
                    style={({ pressed }) => ({
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 6,
                      borderRadius: 12,
                      borderWidth: 1,
                      borderColor: colors.divider,
                      backgroundColor: colors.surface,
                      paddingHorizontal: 12,
                      paddingVertical: 10,
                      opacity: pressed ? 0.8 : 1,
                    })}
                  >
                    <Ionicons color={colors.textSecondary} name="search-outline" size={15} />
                    <Text style={[typography.bodySmall, { fontSize: 12, color: colors.textSecondary }]}>
                      Looking for another token? Search all Solana tokens or paste any address
                    </Text>
                  </Pressable>
                </View>

                <View style={{ paddingHorizontal: 12, marginTop: 10 }}>
                  <CoinGeckoAttribution source="geckoterminal" />
                </View>
              </View>
            )}
          </>
        )}
      </ScrollView>
    </View>
  )
}
