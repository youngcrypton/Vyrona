import { Ionicons } from '@expo/vector-icons'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { useRouter } from 'expo-router'
import React, { useMemo, useRef, useState } from 'react'
import {
  ActivityIndicator,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { CoinGeckoAttribution } from '../../components/CoinGeckoAttribution'
import {
  countActivePulseFilters,
  DEFAULT_PULSE_FILTERS,
  PulseFilterSheet,
  type PulseDiscoverFilters,
} from '../../components/PulseFilterSheet'
import { TokenAvatar } from '../../components/TokenAvatar'
import {
  fetchRwaMarkets,
  fetchSkrSnapshot,
  fetchSolanaDiscover,
  fetchSolanaPulse,
  searchVyronaAssets,
  type GroupedSearchTokenItem,
  type PulsePoolItem,
  type RwaMarketItem,
  type SearchMarketPoolItem,
  type SolanaDiscoverCoinItem,
  type SolanaDiscoverPoolItem,
} from '../../lib/api'
import { useVyronaTheme } from '../../theme/vyrona-theme'

const VYRONA_FONT_FAMILY = Platform.select({ android: 'Roboto', default: undefined })

type PulseTab = 'trending' | 'new' | 'radar' | 'rwas'
type SearchMode = 'tokens' | 'markets'

function formatUsd(val: number | null): string {
  if (val === null || !Number.isFinite(val)) return '—'
  if (val >= 1_000_000_000) return `$${(val / 1_000_000_000).toFixed(2)}B`
  if (val >= 1_000_000) return `$${(val / 1_000_000).toFixed(2)}M`
  if (val >= 1_000) return `$${(val / 1_000).toFixed(1)}K`
  if (val >= 1) return `$${val.toFixed(2)}`
  if (val >= 0.0001) return `$${val.toFixed(6)}`
  return `$${val.toExponential(2)}`
}

function formatPrice(val: number | null): string {
  if (val === null || !Number.isFinite(val)) return '—'
  if (val >= 1) return `$${val.toLocaleString(undefined, { maximumFractionDigits: 4 })}`
  if (val >= 0.0001) return `$${val.toFixed(6)}`
  return `$${val.toExponential(2)}`
}

function shortenAddress(addr: string): string {
  if (!addr || addr.length <= 12) return addr
  return `${addr.slice(0, 5)}...${addr.slice(-4)}`
}

function summarizeActiveFilters(f: PulseDiscoverFilters): string {
  if (f.mode === 'coins') {
    const parts = ['Solana Ecosystem Coins']
    if (f.minMarketCap > 0) parts.push(`MCap >= ${formatUsd(f.minMarketCap)}`)
    if (f.minVolume > 0) parts.push(`Vol >= ${formatUsd(f.minVolume)}`)
    parts.push(f.coinSort === 'volume_desc' ? '24h Vol' : 'Market Cap')
    return parts.join(' · ')
  }
  const parts = ['Solana Pools']
  if (f.dex !== 'all') parts.push(f.dex.charAt(0).toUpperCase() + f.dex.slice(1))
  if (f.minLiquidity > 0) parts.push(`Liq >= ${formatUsd(f.minLiquidity)}`)
  if (f.minVolume > 0) parts.push(`Vol >= ${formatUsd(f.minVolume)}`)
  if (f.goodGtScore) parts.push('Good GT Score')
  return parts.join(' · ')
}

export default function PulseScreen() {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { colors: palette } = useVyronaTheme()
  const [activeTab, setActiveTab] = useState<PulseTab>('trending')
  const [searchQuery, setSearchQuery] = useState('')
  const [searchMode, setSearchMode] = useState<SearchMode>('tokens')
  const [expandedTokens, setExpandedTokens] = useState<Record<string, boolean>>({})
  const [filterSheetVisible, setFilterSheetVisible] = useState(false)
  const [filters, setFilters] = useState<PulseDiscoverFilters>(DEFAULT_PULSE_FILTERS)
  const [filtersActive, setFiltersActive] = useState(false)

  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null)
  const searchInputRef = useRef<React.ComponentRef<typeof TextInput>>(null)

  const trimmedQuery = searchQuery.trim()
  const isSearching = trimmedQuery.length >= 2
  const activeFilterCount = countActivePulseFilters(filters, filtersActive)

  const skrQuery = useQuery({
    queryKey: ['skr-snapshot'],
    queryFn: fetchSkrSnapshot,
    staleTime: 30_000,
  })

  const pulseQuery = useInfiniteQuery({
    queryKey: ['solana-pulse', activeTab],
    queryFn: ({ pageParam }) =>
      fetchSolanaPulse(activeTab === 'rwas' ? 'trending' : activeTab, pageParam),
    initialPageParam: 1,
    getNextPageParam: (lastPage) => (lastPage.hasMore ? lastPage.page + 1 : undefined),
    enabled: !isSearching && !filtersActive && activeTab !== 'rwas',
    staleTime: 60_000,
  })

  const rwaQuery = useInfiniteQuery({
    queryKey: ['rwa-markets'],
    queryFn: ({ pageParam }) => fetchRwaMarkets(pageParam),
    initialPageParam: 1,
    getNextPageParam: (lastPage) => (lastPage.hasMore ? lastPage.page + 1 : undefined),
    enabled: !isSearching && !filtersActive && activeTab === 'rwas',
    staleTime: 60_000,
  })

  const discoverQuery = useInfiniteQuery({
    queryKey: ['solana-discover', filters],
    queryFn: ({ pageParam }) =>
      fetchSolanaDiscover({
        mode: filters.mode,
        dex: filters.mode === 'pools' ? filters.dex : undefined,
        minLiquidity: filters.mode === 'pools' ? filters.minLiquidity : undefined,
        minMarketCap: filters.mode === 'coins' ? filters.minMarketCap : undefined,
        minVolume: filters.minVolume,
        sort: filters.mode === 'pools' ? filters.poolSort : filters.coinSort,
        goodGtScore: filters.mode === 'pools' ? filters.goodGtScore : undefined,
        page: pageParam,
      }),
    initialPageParam: 1,
    getNextPageParam: (lastPage) => (lastPage.hasMore ? lastPage.page + 1 : undefined),
    enabled: !isSearching && filtersActive,
    staleTime: 45_000,
  })

  const searchQueryResult = useQuery({
    queryKey: ['vyrona-search', trimmedQuery],
    queryFn: () => searchVyronaAssets(trimmedQuery),
    enabled: isSearching,
    staleTime: 25_000,
  })

  const pulseItems = useMemo(() => {
    const map = new Map<string, PulsePoolItem>()
    for (const page of pulseQuery.data?.pages ?? []) {
      for (const item of page.items) {
        if (!map.has(item.tokenAddress)) {
          map.set(item.tokenAddress, item)
        }
      }
    }
    return Array.from(map.values())
  }, [pulseQuery.data])

  const rwaItems = useMemo(() => {
    const map = new Map<string, RwaMarketItem>()
    for (const page of rwaQuery.data?.pages ?? []) {
      for (const item of page.items) {
        if (!map.has(item.id)) {
          map.set(item.id, item)
        }
      }
    }
    return Array.from(map.values())
  }, [rwaQuery.data])

  const discoverPoolItems = useMemo(() => {
    if (filters.mode !== 'pools') return [] as SolanaDiscoverPoolItem[]
    const map = new Map<string, SolanaDiscoverPoolItem>()
    for (const page of discoverQuery.data?.pages ?? []) {
      if (page.mode !== 'pools') continue
      for (const item of page.items as SolanaDiscoverPoolItem[]) {
        if (!map.has(item.tokenAddress)) {
          map.set(item.tokenAddress, item)
        }
      }
    }
    return Array.from(map.values())
  }, [discoverQuery.data, filters.mode])

  const discoverCoinItems = useMemo(() => {
    if (filters.mode !== 'coins') return [] as SolanaDiscoverCoinItem[]
    const map = new Map<string, SolanaDiscoverCoinItem>()
    for (const page of discoverQuery.data?.pages ?? []) {
      if (page.mode !== 'coins') continue
      for (const item of page.items as SolanaDiscoverCoinItem[]) {
        if (!map.has(item.id)) {
          map.set(item.id, item)
        }
      }
    }
    return Array.from(map.values())
  }, [discoverQuery.data, filters.mode])

  const searchTokens: GroupedSearchTokenItem[] = useMemo(() => {
    const data = searchQueryResult.data
    if (!data) return []
    if (data.tokens && data.tokens.length > 0) return data.tokens
    return (data.solanaTokens ?? []).map((t) => ({
      ...t,
      change24hPct: null,
      volume24hUsd: null,
      coingeckoCoinId: null,
      isVerified: false,
      isWrapped: false,
      poolCount: t.poolAddress ? 1 : 0,
      pools: [],
    }))
  }, [searchQueryResult.data])

  const searchMarkets: SearchMarketPoolItem[] = useMemo(
    () => searchQueryResult.data?.markets ?? [],
    [searchQueryResult.data],
  )

  const filteredSpoofCount = searchQueryResult.data?.filteredSpoofCount ?? 0

  const isRefreshing =
    skrQuery.isRefetching ||
    pulseQuery.isRefetching ||
    rwaQuery.isRefetching ||
    discoverQuery.isRefetching ||
    searchQueryResult.isRefetching

  const handleRefresh = () => {
    void skrQuery.refetch()
    if (isSearching) {
      void searchQueryResult.refetch()
    } else if (filtersActive) {
      void discoverQuery.refetch()
    } else if (activeTab === 'rwas') {
      void rwaQuery.refetch()
    } else {
      void pulseQuery.refetch()
    }
  }

  const openSolanaToken = (tokenAddress: string) => {
    router.push({ pathname: '/token/[id]', params: { id: tokenAddress, type: 'solana_token' } })
  }

  const openRwaToken = (rwaId: string) => {
    router.push({ pathname: '/token/[id]', params: { id: rwaId, type: 'rwa' } })
  }

  const focusGlobalSearch = () => {
    scrollRef.current?.scrollTo({ y: 0, animated: true })
    setTimeout(() => searchInputRef.current?.focus(), 200)
  }

  const toggleTokenPools = (tokenAddress: string) => {
    setExpandedTokens((prev) => ({
      ...prev,
      [tokenAddress]: !prev[tokenAddress],
    }))
  }

  const skr = skrQuery.data
  const skrPositive = (skr?.change24hPct ?? 0) >= 0

  return (
    <View style={[styles.container, { backgroundColor: palette.page, paddingTop: insets.top }]}>
      {/* Clean Pulse Header */}
      <View style={styles.header}>
        <Text style={[styles.headerTitle, { color: palette.textPrimary }]}>Pulse</Text>
      </View>

      {/* 40dp Search Pill + QR Scanner Icon */}
      <View style={styles.searchRow}>
        <View
          style={[
            styles.searchPill,
            { backgroundColor: palette.searchFill, borderColor: palette.divider },
          ]}
        >
          <Ionicons name="search-outline" size={18} color={palette.textSecondary} />
          <TextInput
            ref={searchInputRef}
            style={[styles.searchInput, { color: palette.textPrimary }]}
            placeholder="Search Solana tokens, $ticker, address, or RWAs..."
            placeholderTextColor={palette.textSecondary}
            value={searchQuery}
            onChangeText={setSearchQuery}
            autoCapitalize="none"
            autoCorrect={false}
          />
          {searchQuery.length > 0 ? (
            <Pressable onPress={() => setSearchQuery('')} hitSlop={8}>
              <Ionicons name="close-circle" size={18} color={palette.textSecondary} />
            </Pressable>
          ) : null}
        </View>
        <Pressable
          onPress={() => router.push('/scanner')}
          style={[
            styles.scanBtn,
            { backgroundColor: palette.searchFill, borderColor: palette.divider },
          ]}
          accessibilityLabel="Scan Solana token QR"
        >
          <Ionicons name="scan-outline" size={20} color={palette.signalMint} />
        </Pressable>
      </View>

      {/* Category Pills + Solana Discovery Filters Pill */}
      {!isSearching ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.tabStripScroll}
          contentContainerStyle={styles.tabStrip}
        >
          {(
            [
              { id: 'trending', label: 'Trending' },
              { id: 'new', label: 'New' },
              { id: 'radar', label: 'Radar' },
              { id: 'rwas', label: 'RWAs' },
            ] as const
          ).map((tab) => {
            const active = !filtersActive && activeTab === tab.id
            return (
              <Pressable
                key={tab.id}
                style={[
                  styles.tabPill,
                  {
                    backgroundColor: active ? palette.primary : palette.searchFill,
                    borderColor: active ? palette.primary : palette.divider,
                  },
                ]}
                onPress={() => {
                  setFiltersActive(false)
                  setActiveTab(tab.id)
                }}
              >
                <Text
                  style={[
                    styles.tabPillText,
                    { color: active ? palette.onPrimary : palette.textSecondary },
                  ]}
                >
                  {tab.label}
                </Text>
              </Pressable>
            )
          })}

          <Pressable
            style={[
              styles.tabPill,
              styles.filterPill,
              {
                backgroundColor: filtersActive ? palette.primary : palette.searchFill,
                borderColor: filtersActive ? palette.primary : palette.divider,
              },
            ]}
            onPress={() => setFilterSheetVisible(true)}
          >
            <Ionicons
              name="options-outline"
              size={14}
              color={filtersActive ? palette.onPrimary : palette.primary}
            />
            <Text
              style={[
                styles.tabPillText,
                { color: filtersActive ? palette.onPrimary : palette.textPrimary },
              ]}
            >
              {activeFilterCount > 0 ? `Filters (${activeFilterCount})` : 'Filters'}
            </Text>
          </Pressable>
        </ScrollView>
      ) : null}

      <ScrollView
        ref={scrollRef}
        contentContainerStyle={[
          styles.listContent,
          { paddingBottom: Math.max(insets.bottom + 88, 108) },
        ]}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={handleRefresh}
            tintColor={palette.primary}
          />
        }
      >
        {/* Pinned Compact SKR Ecosystem Spotlight */}
        {!isSearching && !filtersActive && skr ? (
          <Pressable
            style={[
              styles.skrCard,
              {
                backgroundColor: palette.surface,
                borderColor: palette.divider,
              },
            ]}
            onPress={() => openSolanaToken(skr.mint)}
          >
            <TokenAvatar imageUrl={skr.imageUrl} symbol="SKR" size={40} />
            <View style={styles.rowBody}>
              <View style={styles.skrTitleRow}>
                <Text style={[styles.rowTitle, { color: palette.textPrimary }]}>SKR</Text>
                <View style={[styles.ecoPill, { backgroundColor: palette.tabActiveFill }]}>
                  <Text style={[styles.ecoPillText, { color: palette.primary }]}>
                    Seeker Ecosystem
                  </Text>
                </View>
              </View>
              <Text style={[styles.rowSub, { color: palette.textSecondary }]} numberOfLines={1}>
                Vol {formatUsd(skr.volume24hUsd)} · Tap for full intel
              </Text>
            </View>
            <View style={styles.rightCol}>
              <Text style={[styles.priceText, { color: palette.textPrimary }]}>
                {formatPrice(skr.priceUsd)}
              </Text>
              <Text
                style={[
                  styles.changeText,
                  { color: skrPositive ? palette.signalMint : palette.danger },
                ]}
              >
                {skr.change24hPct !== null
                  ? `${skrPositive ? '+' : ''}${skr.change24hPct.toFixed(2)}%`
                  : 'Live'}
              </Text>
            </View>
          </Pressable>
        ) : null}

        {/* Active Solana Discovery Filter Banner */}
        {!isSearching && filtersActive ? (
          <View
            style={[
              styles.activeFilterBanner,
              { backgroundColor: palette.tabActiveFill, borderColor: palette.outgoingBubbleBorder },
            ]}
          >
            <View style={styles.activeFilterTextWrap}>
              <Ionicons name="funnel" size={14} color={palette.primary} />
              <Text
                style={[styles.activeFilterText, { color: palette.textPrimary }]}
                numberOfLines={1}
              >
                {summarizeActiveFilters(filters)}
              </Text>
            </View>
            <Pressable
              onPress={() => {
                setFiltersActive(false)
                setFilters(DEFAULT_PULSE_FILTERS)
              }}
              hitSlop={8}
            >
              <Text style={[styles.clearFilterText, { color: palette.primary }]}>Clear</Text>
            </Pressable>
          </View>
        ) : null}

        {/* SEARCH RESULTS — TOKENS | MARKETS */}
        {isSearching ? (
          <View>
            <View style={styles.searchHeaderRow}>
              <Text style={[styles.sectionHeader, { color: palette.textSecondary }]}>
                SOLANA RESULTS FOR &ldquo;{trimmedQuery.replace(/^\$/, '')}&rdquo;
              </Text>
              <Text style={[styles.freshnessText, { color: palette.textSecondary }]}>
                Updated just now
              </Text>
            </View>

            {/* Tokens | Markets Segmented Toggle */}
            <View
              style={[
                styles.segmentedBar,
                { backgroundColor: palette.searchFill, borderColor: palette.divider },
              ]}
            >
              <Pressable
                onPress={() => setSearchMode('tokens')}
                style={[
                  styles.segmentedBtn,
                  searchMode === 'tokens' && { backgroundColor: palette.primary },
                ]}
              >
                <Text
                  style={[
                    styles.segmentedBtnText,
                    {
                      color:
                        searchMode === 'tokens' ? palette.onPrimary : palette.textSecondary,
                    },
                  ]}
                >
                  Tokens ({searchTokens.length})
                </Text>
              </Pressable>
              <Pressable
                onPress={() => setSearchMode('markets')}
                style={[
                  styles.segmentedBtn,
                  searchMode === 'markets' && { backgroundColor: palette.primary },
                ]}
              >
                <Text
                  style={[
                    styles.segmentedBtnText,
                    {
                      color:
                        searchMode === 'markets' ? palette.onPrimary : palette.textSecondary,
                    },
                  ]}
                >
                  Markets ({searchMarkets.length})
                </Text>
              </Pressable>
            </View>

            {/* Spoof Copycat Filter Notice */}
            {filteredSpoofCount > 0 ? (
              <View
                style={[
                  styles.spoofNotice,
                  { backgroundColor: palette.mintSoft, borderColor: palette.mintBorder },
                ]}
              >
                <Ionicons name="shield-checkmark-outline" size={14} color={palette.signalMint} />
                <Text style={[styles.spoofNoticeText, { color: palette.textPrimary }]}>
                  {filteredSpoofCount} unverified copycat{' '}
                  {filteredSpoofCount === 1 ? 'pool' : 'pools'} filtered
                </Text>
              </View>
            ) : null}

            {searchQueryResult.isLoading ? (
              <ActivityIndicator color={palette.primary} style={styles.loader} />
            ) : (
              <>
                {searchMode === 'tokens' ? (
                  searchTokens.map((tok) => {
                    const isExpanded = Boolean(expandedTokens[tok.tokenAddress])
                    const positive = (tok.change24hPct ?? 0) >= 0
                    return (
                      <View
                        key={tok.tokenAddress}
                        style={[styles.tokenGroupWrap, { borderBottomColor: palette.divider }]}
                      >
                        <Pressable
                          style={styles.tokenRowInner}
                          onPress={() => openSolanaToken(tok.tokenAddress)}
                        >
                          <TokenAvatar imageUrl={tok.imageUrl} symbol={tok.symbol} size={40} />
                          <View style={styles.rowBody}>
                            <View style={styles.symbolLine}>
                              <Text
                                style={[styles.rowTitle, { color: palette.textPrimary }]}
                                numberOfLines={1}
                              >
                                {tok.symbol}
                              </Text>
                              {tok.isVerified ? (
                                <Ionicons
                                  name="checkmark-circle"
                                  size={14}
                                  color={palette.signalMint}
                                />
                              ) : null}
                              {tok.isWrapped ? (
                                <View
                                  style={[
                                    styles.metaPill,
                                    { backgroundColor: palette.tabActiveFill },
                                  ]}
                                >
                                  <Text style={[styles.metaPillText, { color: palette.primary }]}>
                                    Wrapped
                                  </Text>
                                </View>
                              ) : null}
                            </View>
                            <Text
                              style={[styles.rowSub, { color: palette.textSecondary }]}
                              numberOfLines={1}
                            >
                              {tok.name} · {shortenAddress(tok.tokenAddress)}
                            </Text>
                            {tok.pools.length > 0 ? (
                              <Pressable
                                onPress={() => toggleTokenPools(tok.tokenAddress)}
                                style={[
                                  styles.poolsTogglePill,
                                  {
                                    backgroundColor: palette.searchFill,
                                    borderColor: palette.divider,
                                  },
                                ]}
                                hitSlop={6}
                              >
                                <Text
                                  style={[
                                    styles.poolsToggleText,
                                    { color: palette.textSecondary },
                                  ]}
                                >
                                  {tok.poolCount} {tok.poolCount === 1 ? 'pool' : 'pools'}
                                </Text>
                                <Ionicons
                                  name={isExpanded ? 'chevron-up' : 'chevron-down'}
                                  size={12}
                                  color={palette.textSecondary}
                                />
                              </Pressable>
                            ) : null}
                          </View>
                          <View style={styles.rightCol}>
                            <Text style={[styles.priceText, { color: palette.textPrimary }]}>
                              {formatPrice(tok.priceUsd)}
                            </Text>
                            {tok.change24hPct !== null ? (
                              <Text
                                style={[
                                  styles.changeText,
                                  { color: positive ? palette.signalMint : palette.danger },
                                ]}
                              >
                                {`${positive ? '+' : ''}${tok.change24hPct.toFixed(2)}%`}
                              </Text>
                            ) : null}
                            <Text style={[styles.subMetric, { color: palette.textSecondary }]}>
                              Liq {formatUsd(tok.liquidityUsd)}
                            </Text>
                          </View>
                        </Pressable>

                        {/* Expandable Inline Solana DEX Pools */}
                        {isExpanded && tok.pools.length > 0 ? (
                          <View
                            style={[
                              styles.expandedPoolsBox,
                              {
                                backgroundColor: palette.searchFill,
                                borderColor: palette.divider,
                              },
                            ]}
                          >
                            {tok.pools.slice(0, 5).map((pool) => (
                              <Pressable
                                key={pool.poolAddress}
                                style={[
                                  styles.subPoolRow,
                                  { borderBottomColor: palette.divider },
                                ]}
                                onPress={() => openSolanaToken(tok.tokenAddress)}
                              >
                                <View style={styles.subPoolLeft}>
                                  <View
                                    style={[
                                      styles.dexBadge,
                                      { backgroundColor: palette.tabActiveFill },
                                    ]}
                                  >
                                    <Text style={[styles.dexBadgeText, { color: palette.primary }]}>
                                      {pool.dex}
                                    </Text>
                                  </View>
                                  <Text
                                    style={[styles.subPoolPair, { color: palette.textPrimary }]}
                                    numberOfLines={1}
                                  >
                                    {pool.pair}
                                  </Text>
                                </View>
                                <Text
                                  style={[styles.subPoolMetric, { color: palette.textSecondary }]}
                                >
                                  Liq {formatUsd(pool.liquidityUsd)} · Vol{' '}
                                  {formatUsd(pool.volume24hUsd)}
                                </Text>
                              </Pressable>
                            ))}
                          </View>
                        ) : null}
                      </View>
                    )
                  })
                ) : (
                  searchMarkets.map((market) => {
                    const positive = (market.change24hPct ?? 0) >= 0
                    return (
                      <Pressable
                        key={market.poolAddress}
                        style={[styles.tokenRow, { borderBottomColor: palette.divider }]}
                        onPress={() => openSolanaToken(market.tokenAddress)}
                      >
                        <TokenAvatar imageUrl={market.imageUrl} symbol={market.symbol} size={40} />
                        <View style={styles.rowBody}>
                          <View style={styles.symbolLine}>
                            <Text
                              style={[styles.rowTitle, { color: palette.textPrimary }]}
                              numberOfLines={1}
                            >
                              {market.pair}
                            </Text>
                            {market.isVerified ? (
                              <Ionicons name="checkmark-circle" size={14} color={palette.signalMint} />
                            ) : null}
                          </View>
                          <View style={styles.marketSubRow}>
                            <View
                              style={[styles.dexBadge, { backgroundColor: palette.tabActiveFill }]}
                            >
                              <Text style={[styles.dexBadgeText, { color: palette.primary }]}>
                                {market.dex}
                              </Text>
                            </View>
                            <Text
                              style={[styles.rowSubInline, { color: palette.textSecondary }]}
                              numberOfLines={1}
                            >
                              Vol {formatUsd(market.volume24hUsd)}
                            </Text>
                          </View>
                        </View>
                        <View style={styles.rightCol}>
                          <Text style={[styles.priceText, { color: palette.textPrimary }]}>
                            {formatPrice(market.priceUsd)}
                          </Text>
                          <Text
                            style={[
                              styles.changeText,
                              { color: positive ? palette.signalMint : palette.danger },
                            ]}
                          >
                            {market.change24hPct !== null
                              ? `${positive ? '+' : ''}${market.change24hPct.toFixed(2)}%`
                              : '—'}
                          </Text>
                          <Text style={[styles.subMetric, { color: palette.textSecondary }]}>
                            Liq {formatUsd(market.liquidityUsd)}
                          </Text>
                        </View>
                      </Pressable>
                    )
                  })
                )}

                {(searchQueryResult.data?.rwas ?? []).length > 0 ? (
                  <>
                    <Text
                      style={[
                        styles.sectionHeader,
                        styles.rwaSectionGap,
                        { color: palette.textSecondary },
                      ]}
                    >
                      MATCHING RWAS & XSTOCKS
                    </Text>
                    {(searchQueryResult.data?.rwas ?? []).map((rwa) => (
                      <Pressable
                        key={rwa.id}
                        style={[styles.tokenRow, { borderBottomColor: palette.divider }]}
                        onPress={() => openRwaToken(rwa.id)}
                      >
                        <TokenAvatar imageUrl={rwa.imageUrl} symbol={rwa.symbol} size={40} />
                        <View style={styles.rowBody}>
                          <View style={styles.skrTitleRow}>
                            <Text style={[styles.rowTitle, { color: palette.textPrimary }]}>
                              {rwa.symbol}
                            </Text>
                            <View style={[styles.metaPill, { backgroundColor: palette.tabActiveFill }]}>
                              <Text style={[styles.metaPillText, { color: palette.primary }]}>
                                RWA
                              </Text>
                            </View>
                          </View>
                          <Text
                            style={[styles.rowSub, { color: palette.textSecondary }]}
                            numberOfLines={1}
                          >
                            {rwa.name}
                          </Text>
                        </View>
                        <View style={styles.rightCol}>
                          <Text style={[styles.priceText, { color: palette.textPrimary }]}>
                            {formatPrice(rwa.priceUsd)}
                          </Text>
                          <Text style={[styles.subMetric, { color: palette.textSecondary }]}>
                            {rwa.assetType}
                          </Text>
                        </View>
                      </Pressable>
                    ))}
                  </>
                ) : null}

                {searchTokens.length === 0 &&
                searchMarkets.length === 0 &&
                (searchQueryResult.data?.rwas.length ?? 0) === 0 ? (
                  <Text style={[styles.emptyText, { color: palette.textSecondary }]}>
                    No matching Solana tokens or RWAs found. Try pasting the exact Solana mint
                    address.
                  </Text>
                ) : null}
              </>
            )}
          </View>
        ) : filtersActive ? (
          /* FILTERED SOLANA DISCOVERY RESULTS (POOLS OR ECOSYSTEM COINS) */
          discoverQuery.isLoading ? (
            <ActivityIndicator color={palette.primary} style={styles.loader} />
          ) : filters.mode === 'pools' ? (
            <>
              {discoverPoolItems.map((item) => {
                const positive = (item.change24hPct ?? 0) >= 0
                return (
                  <Pressable
                    key={`${item.poolAddress}-${item.tokenAddress}`}
                    style={[styles.tokenRow, { borderBottomColor: palette.divider }]}
                    onPress={() => openSolanaToken(item.tokenAddress)}
                  >
                    <TokenAvatar imageUrl={item.imageUrl} symbol={item.symbol} size={40} />
                    <View style={styles.rowBody}>
                      <View style={styles.symbolLine}>
                        <Text
                          style={[styles.rowTitle, { color: palette.textPrimary }]}
                          numberOfLines={1}
                        >
                          {item.symbol}
                        </Text>
                        <View style={[styles.dexBadge, { backgroundColor: palette.tabActiveFill }]}>
                          <Text style={[styles.dexBadgeText, { color: palette.primary }]}>
                            {item.dex}
                          </Text>
                        </View>
                      </View>
                      <Text
                        style={[styles.rowSub, { color: palette.textSecondary }]}
                        numberOfLines={1}
                      >
                        {item.poolName} · Vol {formatUsd(item.volume24hUsd)}
                      </Text>
                    </View>
                    <View style={styles.rightCol}>
                      <Text style={[styles.priceText, { color: palette.textPrimary }]}>
                        {formatPrice(item.priceUsd)}
                      </Text>
                      <Text
                        style={[
                          styles.changeText,
                          { color: positive ? palette.signalMint : palette.danger },
                        ]}
                      >
                        {item.change24hPct !== null
                          ? `${positive ? '+' : ''}${item.change24hPct.toFixed(2)}%`
                          : '—'}
                      </Text>
                      <Text style={[styles.subMetric, { color: palette.textSecondary }]}>
                        Liq {formatUsd(item.liquidityUsd)}
                      </Text>
                    </View>
                  </Pressable>
                )
              })}

              {discoverPoolItems.length === 0 ? (
                <Text style={[styles.emptyText, { color: palette.textSecondary }]}>
                  No Solana pools matched those filters. Try lowering the minimum liquidity or
                  volume.
                </Text>
              ) : null}

              {discoverQuery.hasNextPage ? (
                <Pressable
                  style={[
                    styles.loadMoreBtn,
                    { backgroundColor: palette.tabActiveFill, borderColor: palette.outgoingBubbleBorder },
                  ]}
                  onPress={() => void discoverQuery.fetchNextPage()}
                  disabled={discoverQuery.isFetchingNextPage}
                >
                  {discoverQuery.isFetchingNextPage ? (
                    <ActivityIndicator size="small" color={palette.primary} />
                  ) : (
                    <Ionicons name="add-circle-outline" size={16} color={palette.primary} />
                  )}
                  <Text style={[styles.loadMoreText, { color: palette.primary }]}>
                    {discoverQuery.isFetchingNextPage ? 'Loading more pools...' : 'Load More Pools'}
                  </Text>
                </Pressable>
              ) : null}
            </>
          ) : (
            <>
              {discoverCoinItems.map((coin) => {
                const positive = (coin.change24hPct ?? 0) >= 0
                return (
                  <Pressable
                    key={coin.id}
                    style={[styles.tokenRow, { borderBottomColor: palette.divider }]}
                    onPress={() => openSolanaToken(coin.tokenAddress)}
                  >
                    <TokenAvatar imageUrl={coin.imageUrl} symbol={coin.symbol} size={40} />
                    <View style={styles.rowBody}>
                      <View style={styles.symbolLine}>
                        <Text
                          style={[styles.rowTitle, { color: palette.textPrimary }]}
                          numberOfLines={1}
                        >
                          {coin.symbol}
                        </Text>
                        {coin.marketCapRank ? (
                          <View style={[styles.metaPill, { backgroundColor: palette.tabActiveFill }]}>
                            <Text style={[styles.metaPillText, { color: palette.primary }]}>
                              #{coin.marketCapRank}
                            </Text>
                          </View>
                        ) : null}
                      </View>
                      <Text
                        style={[styles.rowSub, { color: palette.textSecondary }]}
                        numberOfLines={1}
                      >
                        {coin.name} · Vol {formatUsd(coin.volume24hUsd)}
                      </Text>
                    </View>
                    <View style={styles.rightCol}>
                      <Text style={[styles.priceText, { color: palette.textPrimary }]}>
                        {formatPrice(coin.priceUsd)}
                      </Text>
                      <Text
                        style={[
                          styles.changeText,
                          { color: positive ? palette.signalMint : palette.danger },
                        ]}
                      >
                        {coin.change24hPct !== null
                          ? `${positive ? '+' : ''}${coin.change24hPct.toFixed(2)}%`
                          : '—'}
                      </Text>
                      <Text style={[styles.subMetric, { color: palette.textSecondary }]}>
                        MCap {formatUsd(coin.marketCapUsd)}
                      </Text>
                    </View>
                  </Pressable>
                )
              })}

              {discoverCoinItems.length === 0 ? (
                <Text style={[styles.emptyText, { color: palette.textSecondary }]}>
                  No Solana ecosystem coins matched those filters.
                </Text>
              ) : null}

              {discoverQuery.hasNextPage ? (
                <Pressable
                  style={[
                    styles.loadMoreBtn,
                    { backgroundColor: palette.tabActiveFill, borderColor: palette.outgoingBubbleBorder },
                  ]}
                  onPress={() => void discoverQuery.fetchNextPage()}
                  disabled={discoverQuery.isFetchingNextPage}
                >
                  {discoverQuery.isFetchingNextPage ? (
                    <ActivityIndicator size="small" color={palette.primary} />
                  ) : (
                    <Ionicons name="add-circle-outline" size={16} color={palette.primary} />
                  )}
                  <Text style={[styles.loadMoreText, { color: palette.primary }]}>
                    {discoverQuery.isFetchingNextPage ? 'Loading more coins...' : 'Load More Coins'}
                  </Text>
                </Pressable>
              ) : null}
            </>
          )
        ) : activeTab === 'rwas' ? (
          rwaQuery.isLoading ? (
            <ActivityIndicator color={palette.primary} style={styles.loader} />
          ) : (
            <>
              {rwaItems.map((item) => {
                const positive = (item.change24hPct ?? 0) >= 0
                return (
                  <Pressable
                    key={item.id}
                    style={[styles.tokenRow, { borderBottomColor: palette.divider }]}
                    onPress={() => openRwaToken(item.id)}
                  >
                    <TokenAvatar imageUrl={item.imageUrl} symbol={item.symbol} size={40} />
                    <View style={styles.rowBody}>
                      <View style={styles.skrTitleRow}>
                        <Text
                          style={[styles.rowTitle, { color: palette.textPrimary }]}
                          numberOfLines={1}
                        >
                          {item.symbol}
                        </Text>
                        <View style={[styles.metaPill, { backgroundColor: palette.tabActiveFill }]}>
                          <Text style={[styles.metaPillText, { color: palette.primary }]}>
                            {item.rwaAssetType}
                          </Text>
                        </View>
                      </View>
                      <Text
                        style={[styles.rowSub, { color: palette.textSecondary }]}
                        numberOfLines={1}
                      >
                        {item.name} · MCap {formatUsd(item.marketCapUsd)}
                      </Text>
                    </View>
                    <View style={styles.rightCol}>
                      <Text style={[styles.priceText, { color: palette.textPrimary }]}>
                        {formatPrice(item.priceUsd)}
                      </Text>
                      <Text
                        style={[
                          styles.changeText,
                          { color: positive ? palette.signalMint : palette.danger },
                        ]}
                      >
                        {item.change24hPct !== null
                          ? `${positive ? '+' : ''}${item.change24hPct.toFixed(2)}%`
                          : '—'}
                      </Text>
                    </View>
                  </Pressable>
                )
              })}

              {rwaQuery.hasNextPage ? (
                <Pressable
                  style={[
                    styles.loadMoreBtn,
                    { backgroundColor: palette.tabActiveFill, borderColor: palette.outgoingBubbleBorder },
                  ]}
                  onPress={() => void rwaQuery.fetchNextPage()}
                  disabled={rwaQuery.isFetchingNextPage}
                >
                  {rwaQuery.isFetchingNextPage ? (
                    <ActivityIndicator size="small" color={palette.primary} />
                  ) : (
                    <Ionicons name="add-circle-outline" size={16} color={palette.primary} />
                  )}
                  <Text style={[styles.loadMoreText, { color: palette.primary }]}>
                    {rwaQuery.isFetchingNextPage ? 'Loading more RWAs...' : 'Load More RWAs'}
                  </Text>
                </Pressable>
              ) : null}

              <Pressable
                style={[
                  styles.searchPromptBtn,
                  { backgroundColor: palette.surface, borderColor: palette.divider },
                ]}
                onPress={focusGlobalSearch}
              >
                <Ionicons name="search-outline" size={16} color={palette.textSecondary} />
                <Text style={[styles.searchPromptText, { color: palette.textSecondary }]}>
                  Looking for another token? Search all Solana tokens or paste any address
                </Text>
              </Pressable>
            </>
          )
        ) : pulseQuery.isLoading ? (
          <ActivityIndicator color={palette.primary} style={styles.loader} />
        ) : (
          <>
            {pulseItems.map((item) => {
              const positive = (item.change24hPct ?? 0) >= 0
              return (
                <Pressable
                  key={`${item.poolAddress}-${item.tokenAddress}`}
                  style={[styles.tokenRow, { borderBottomColor: palette.divider }]}
                  onPress={() => openSolanaToken(item.tokenAddress)}
                >
                  <TokenAvatar imageUrl={item.imageUrl} symbol={item.symbol} size={40} />
                  <View style={styles.rowBody}>
                    <Text
                      style={[styles.rowTitle, { color: palette.textPrimary }]}
                      numberOfLines={1}
                    >
                      {item.symbol}
                    </Text>
                    <Text
                      style={[styles.rowSub, { color: palette.textSecondary }]}
                      numberOfLines={1}
                    >
                      {item.poolName} · Liq {formatUsd(item.liquidityUsd)}
                    </Text>
                  </View>
                  <View style={styles.rightCol}>
                    <Text style={[styles.priceText, { color: palette.textPrimary }]}>
                      {formatPrice(item.priceUsd)}
                    </Text>
                    <Text
                      style={[
                        styles.changeText,
                        { color: positive ? palette.signalMint : palette.danger },
                      ]}
                    >
                      {item.change24hPct !== null
                        ? `${positive ? '+' : ''}${item.change24hPct.toFixed(2)}%`
                        : '—'}
                    </Text>
                  </View>
                </Pressable>
              )
            })}

            {pulseQuery.hasNextPage ? (
              <Pressable
                style={[
                  styles.loadMoreBtn,
                  { backgroundColor: palette.tabActiveFill, borderColor: palette.outgoingBubbleBorder },
                ]}
                onPress={() => void pulseQuery.fetchNextPage()}
                disabled={pulseQuery.isFetchingNextPage}
              >
                {pulseQuery.isFetchingNextPage ? (
                  <ActivityIndicator size="small" color={palette.primary} />
                ) : (
                  <Ionicons name="add-circle-outline" size={16} color={palette.primary} />
                )}
                <Text style={[styles.loadMoreText, { color: palette.primary }]}>
                  {pulseQuery.isFetchingNextPage ? 'Loading more coins...' : 'Load More Coins'}
                </Text>
              </Pressable>
            ) : null}

            <Pressable
              style={[
                styles.searchPromptBtn,
                { backgroundColor: palette.surface, borderColor: palette.divider },
              ]}
              onPress={focusGlobalSearch}
            >
              <Ionicons name="search-outline" size={16} color={palette.textSecondary} />
              <Text style={[styles.searchPromptText, { color: palette.textSecondary }]}>
                Looking for another token? Search all Solana tokens or paste any address
              </Text>
            </Pressable>
          </>
        )}

        <View style={styles.footerAttr}>
          <CoinGeckoAttribution
            source={
              activeTab === 'rwas' || (filtersActive && filters.mode === 'coins')
                ? 'coingecko'
                : 'geckoterminal'
            }
          />
        </View>
      </ScrollView>

      <PulseFilterSheet
        visible={filterSheetVisible}
        initialFilters={filters}
        onClose={() => setFilterSheetVisible(false)}
        onApply={(next) => {
          setFilters(next)
          setFiltersActive(true)
          setFilterSheetVisible(false)
        }}
        onReset={() => {
          setFilters(DEFAULT_PULSE_FILTERS)
          setFiltersActive(false)
          setFilterSheetVisible(false)
        }}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 6,
  },
  headerTitle: {
    fontFamily: VYRONA_FONT_FAMILY,
    fontSize: 22,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingBottom: 10,
  },
  searchPill: {
    flex: 1,
    height: 40,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontFamily: VYRONA_FONT_FAMILY,
    fontSize: 15,
    paddingVertical: 0,
  },
  scanBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabStripScroll: {
    flexGrow: 0,
    marginBottom: 8,
  },
  tabStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
  },
  tabPill: {
    height: 30,
    paddingHorizontal: 13,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterPill: {
    flexDirection: 'row',
    gap: 5,
  },
  tabPillText: {
    fontFamily: VYRONA_FONT_FAMILY,
    fontSize: 13,
    fontWeight: '600',
  },
  listContent: {
    paddingHorizontal: 12,
  },
  skrCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderRadius: 16,
    borderWidth: 1,
    marginBottom: 8,
  },
  skrTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  symbolLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  ecoPill: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
  },
  ecoPillText: {
    fontFamily: VYRONA_FONT_FAMILY,
    fontSize: 10,
    fontWeight: '600',
  },
  metaPill: {
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 6,
  },
  metaPillText: {
    fontFamily: VYRONA_FONT_FAMILY,
    fontSize: 10,
    fontWeight: '700',
  },
  dexBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  dexBadgeText: {
    fontFamily: VYRONA_FONT_FAMILY,
    fontSize: 10,
    fontWeight: '700',
  },
  activeFilterBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 8,
  },
  activeFilterTextWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  activeFilterText: {
    flex: 1,
    fontFamily: VYRONA_FONT_FAMILY,
    fontSize: 12,
    fontWeight: '600',
  },
  clearFilterText: {
    fontFamily: VYRONA_FONT_FAMILY,
    fontSize: 12,
    fontWeight: '700',
  },
  searchHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
    marginBottom: 8,
    paddingHorizontal: 4,
  },
  sectionHeader: {
    fontFamily: VYRONA_FONT_FAMILY,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.6,
  },
  freshnessText: {
    fontFamily: VYRONA_FONT_FAMILY,
    fontSize: 11,
  },
  rwaSectionGap: {
    marginTop: 14,
    marginBottom: 6,
    paddingHorizontal: 4,
  },
  segmentedBar: {
    flexDirection: 'row',
    borderRadius: 12,
    borderWidth: 1,
    padding: 3,
    gap: 4,
    marginBottom: 8,
  },
  segmentedBtn: {
    flex: 1,
    height: 34,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentedBtnText: {
    fontFamily: VYRONA_FONT_FAMILY,
    fontSize: 13,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  spoofNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 6,
  },
  spoofNoticeText: {
    fontFamily: VYRONA_FONT_FAMILY,
    fontSize: 12,
    fontWeight: '600',
  },
  tokenGroupWrap: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingVertical: 11,
    paddingHorizontal: 4,
  },
  tokenRowInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  tokenRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 11,
    paddingHorizontal: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  rowBody: {
    flex: 1,
    minWidth: 0,
  },
  rowTitle: {
    fontFamily: VYRONA_FONT_FAMILY,
    fontSize: 15,
    fontWeight: '700',
  },
  rowSub: {
    fontFamily: VYRONA_FONT_FAMILY,
    fontSize: 12.5,
    marginTop: 2,
  },
  marketSubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 3,
  },
  rowSubInline: {
    fontFamily: VYRONA_FONT_FAMILY,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  poolsTogglePill: {
    alignSelf: 'flex-start',
    marginTop: 5,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
  },
  poolsToggleText: {
    fontFamily: VYRONA_FONT_FAMILY,
    fontSize: 11,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  expandedPoolsBox: {
    marginTop: 9,
    marginLeft: 52,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  subPoolRow: {
    paddingVertical: 7,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 3,
  },
  subPoolLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  subPoolPair: {
    flex: 1,
    fontFamily: VYRONA_FONT_FAMILY,
    fontSize: 12.5,
    fontWeight: '600',
  },
  subPoolMetric: {
    fontFamily: VYRONA_FONT_FAMILY,
    fontSize: 11.5,
    fontVariant: ['tabular-nums'],
  },
  rightCol: {
    alignItems: 'flex-end',
  },
  priceText: {
    fontFamily: VYRONA_FONT_FAMILY,
    fontSize: 14.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  changeText: {
    fontFamily: VYRONA_FONT_FAMILY,
    fontSize: 12,
    fontWeight: '700',
    marginTop: 2,
    fontVariant: ['tabular-nums'],
  },
  subMetric: {
    fontFamily: VYRONA_FONT_FAMILY,
    fontSize: 11.5,
    marginTop: 2,
    fontVariant: ['tabular-nums'],
  },
  loader: {
    marginTop: 32,
  },
  emptyText: {
    fontFamily: VYRONA_FONT_FAMILY,
    fontSize: 14,
    textAlign: 'center',
    marginTop: 24,
    lineHeight: 20,
  },
  loadMoreBtn: {
    marginTop: 14,
    height: 40,
    borderRadius: 999,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  loadMoreText: {
    fontFamily: VYRONA_FONT_FAMILY,
    fontSize: 14,
    fontWeight: '700',
  },
  searchPromptBtn: {
    marginTop: 10,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 11,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  searchPromptText: {
    flex: 1,
    fontFamily: VYRONA_FONT_FAMILY,
    fontSize: 12.5,
    lineHeight: 17,
  },
  footerAttr: {
    marginTop: 18,
  },
})
