import { Ionicons } from '@expo/vector-icons'
import React, { useEffect, useState } from 'react'
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useVyronaTheme } from '../theme/vyrona-theme'

const VYRONA_FONT_FAMILY = Platform.select({ android: 'Roboto', default: undefined })

export interface PulseDiscoverFilters {
  mode: 'pools' | 'coins'
  dex: 'all' | 'raydium' | 'orca' | 'meteora' | 'pumpswap'
  minLiquidity: number
  minMarketCap: number
  minVolume: number
  poolSort:
    | 'h24_volume_usd_desc'
    | 'reserve_in_usd_desc'
    | 'h24_price_change_percentage_desc'
    | 'pool_created_at_desc'
    | 'h24_tx_count_desc'
  coinSort: 'market_cap_desc' | 'volume_desc'
  goodGtScore: boolean
}

export const DEFAULT_PULSE_FILTERS: PulseDiscoverFilters = {
  mode: 'pools',
  dex: 'all',
  minLiquidity: 0,
  minMarketCap: 0,
  minVolume: 0,
  poolSort: 'h24_volume_usd_desc',
  coinSort: 'market_cap_desc',
  goodGtScore: false,
}

export function countActivePulseFilters(filters: PulseDiscoverFilters, active: boolean): number {
  if (!active) return 0
  let count = 0
  if (filters.mode === 'coins') {
    count += 1
    if (filters.minMarketCap > 0) count += 1
    if (filters.minVolume > 0) count += 1
    if (filters.coinSort !== 'market_cap_desc') count += 1
    return count
  }
  if (filters.dex !== 'all') count += 1
  if (filters.minLiquidity > 0) count += 1
  if (filters.minVolume > 0) count += 1
  if (filters.poolSort !== 'h24_volume_usd_desc') count += 1
  if (filters.goodGtScore) count += 1
  return Math.max(count, 1)
}

const DEX_OPTIONS: Array<{ value: PulseDiscoverFilters['dex']; label: string }> = [
  { value: 'all', label: 'All DEXs' },
  { value: 'raydium', label: 'Raydium' },
  { value: 'orca', label: 'Orca' },
  { value: 'meteora', label: 'Meteora' },
  { value: 'pumpswap', label: 'PumpSwap' },
]

const MIN_LIQUIDITY_OPTIONS = [
  { value: 0, label: 'Any' },
  { value: 10_000, label: '$10K' },
  { value: 50_000, label: '$50K' },
  { value: 250_000, label: '$250K' },
  { value: 1_000_000, label: '$1M' },
]

const MIN_POOL_VOLUME_OPTIONS = [
  { value: 0, label: 'Any' },
  { value: 50_000, label: '$50K' },
  { value: 250_000, label: '$250K' },
  { value: 1_000_000, label: '$1M' },
]

const POOL_SORT_OPTIONS: Array<{ value: PulseDiscoverFilters['poolSort']; label: string }> = [
  { value: 'h24_volume_usd_desc', label: '24h Volume' },
  { value: 'reserve_in_usd_desc', label: 'Liquidity' },
  { value: 'h24_price_change_percentage_desc', label: '24h Change' },
  { value: 'pool_created_at_desc', label: 'Newest' },
  { value: 'h24_tx_count_desc', label: '24h Txns' },
]

const MIN_MCAP_OPTIONS = [
  { value: 0, label: 'Any' },
  { value: 10_000_000, label: '$10M' },
  { value: 100_000_000, label: '$100M' },
  { value: 1_000_000_000, label: '$1B' },
]

const MIN_COIN_VOLUME_OPTIONS = [
  { value: 0, label: 'Any' },
  { value: 1_000_000, label: '$1M' },
  { value: 10_000_000, label: '$10M' },
  { value: 100_000_000, label: '$100M' },
]

const COIN_SORT_OPTIONS: Array<{ value: PulseDiscoverFilters['coinSort']; label: string }> = [
  { value: 'market_cap_desc', label: 'Market Cap' },
  { value: 'volume_desc', label: '24h Volume' },
]

export function PulseFilterSheet({
  visible,
  initialFilters,
  onClose,
  onApply,
  onReset,
}: {
  visible: boolean
  initialFilters: PulseDiscoverFilters
  onClose: () => void
  onApply: (filters: PulseDiscoverFilters) => void
  onReset: () => void
}) {
  const { colors: palette } = useVyronaTheme()
  const insets = useSafeAreaInsets()
  const [draft, setDraft] = useState<PulseDiscoverFilters>(initialFilters)

  useEffect(() => {
    if (visible) {
      setDraft(initialFilters)
    }
  }, [visible, initialFilters])

  const renderChip = (label: string, selected: boolean, onPress: () => void) => (
    <Pressable
      key={label}
      onPress={onPress}
      style={[
        styles.chip,
        {
          backgroundColor: selected ? palette.primary : palette.searchFill,
          borderColor: selected ? palette.primary : palette.divider,
        },
      ]}
    >
      <Text
        style={[
          styles.chipText,
          { color: selected ? palette.onPrimary : palette.textPrimary },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  )

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable style={styles.backdropTap} onPress={onClose} />
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: palette.surface,
              borderColor: palette.divider,
              paddingBottom: Math.max(insets.bottom + 14, 22),
            },
          ]}
        >
          <View style={[styles.handle, { backgroundColor: palette.divider }]} />

          <View style={styles.headerRow}>
            <View>
              <Text style={[styles.title, { color: palette.textPrimary }]}>
                Solana Discovery Filters
              </Text>
              <Text style={[styles.subtitle, { color: palette.textSecondary }]}>
                Powered by CoinGecko & GeckoTerminal (Solana)
              </Text>
            </View>
            <Pressable
              onPress={onClose}
              style={[styles.closeBtn, { backgroundColor: palette.searchFill }]}
              hitSlop={8}
            >
              <Ionicons name="close" size={18} color={palette.textPrimary} />
            </Pressable>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.scrollContent}
          >
            {/* Discovery Mode Toggle */}
            <Text style={[styles.sectionLabel, { color: palette.textSecondary }]}>
              DISCOVERY MODE
            </Text>
            <View
              style={[
                styles.modeBar,
                { backgroundColor: palette.searchFill, borderColor: palette.divider },
              ]}
            >
              <Pressable
                onPress={() => setDraft((prev) => ({ ...prev, mode: 'pools' }))}
                style={[
                  styles.modeBtn,
                  draft.mode === 'pools' && { backgroundColor: palette.primary },
                ]}
              >
                <Text
                  style={[
                    styles.modeBtnText,
                    {
                      color:
                        draft.mode === 'pools' ? palette.onPrimary : palette.textSecondary,
                    },
                  ]}
                >
                  Solana DEX Pools
                </Text>
              </Pressable>
              <Pressable
                onPress={() => setDraft((prev) => ({ ...prev, mode: 'coins' }))}
                style={[
                  styles.modeBtn,
                  draft.mode === 'coins' && { backgroundColor: palette.primary },
                ]}
              >
                <Text
                  style={[
                    styles.modeBtnText,
                    {
                      color:
                        draft.mode === 'coins' ? palette.onPrimary : palette.textSecondary,
                    },
                  ]}
                >
                  Solana Ecosystem Coins
                </Text>
              </Pressable>
            </View>

            {draft.mode === 'pools' ? (
              <>
                <Text style={[styles.sectionLabel, { color: palette.textSecondary }]}>
                  SOLANA DEX
                </Text>
                <View style={styles.chipWrap}>
                  {DEX_OPTIONS.map((opt) =>
                    renderChip(opt.label, draft.dex === opt.value, () =>
                      setDraft((prev) => ({ ...prev, dex: opt.value })),
                    ),
                  )}
                </View>

                <Text style={[styles.sectionLabel, { color: palette.textSecondary }]}>
                  MIN LIQUIDITY
                </Text>
                <View style={styles.chipWrap}>
                  {MIN_LIQUIDITY_OPTIONS.map((opt) =>
                    renderChip(opt.label, draft.minLiquidity === opt.value, () =>
                      setDraft((prev) => ({ ...prev, minLiquidity: opt.value })),
                    ),
                  )}
                </View>

                <Text style={[styles.sectionLabel, { color: palette.textSecondary }]}>
                  MIN 24H VOLUME
                </Text>
                <View style={styles.chipWrap}>
                  {MIN_POOL_VOLUME_OPTIONS.map((opt) =>
                    renderChip(opt.label, draft.minVolume === opt.value, () =>
                      setDraft((prev) => ({ ...prev, minVolume: opt.value })),
                    ),
                  )}
                </View>

                <Text style={[styles.sectionLabel, { color: palette.textSecondary }]}>
                  SORT BY
                </Text>
                <View style={styles.chipWrap}>
                  {POOL_SORT_OPTIONS.map((opt) =>
                    renderChip(opt.label, draft.poolSort === opt.value, () =>
                      setDraft((prev) => ({ ...prev, poolSort: opt.value })),
                    ),
                  )}
                </View>

                <View
                  style={[
                    styles.toggleCard,
                    { backgroundColor: palette.searchFill, borderColor: palette.divider },
                  ]}
                >
                  <View style={styles.toggleTextCol}>
                    <Text style={[styles.toggleTitle, { color: palette.textPrimary }]}>
                      Good GT Score Only
                    </Text>
                    <Text style={[styles.toggleSub, { color: palette.textSecondary }]}>
                      Informational filter — not a safety guarantee
                    </Text>
                  </View>
                  <Switch
                    value={draft.goodGtScore}
                    onValueChange={(val) => setDraft((prev) => ({ ...prev, goodGtScore: val }))}
                    trackColor={{ false: palette.divider, true: palette.primary }}
                    thumbColor="#FFFFFF"
                  />
                </View>
              </>
            ) : (
              <>
                <View
                  style={[
                    styles.infoBanner,
                    { backgroundColor: palette.tabActiveFill, borderColor: palette.outgoingBubbleBorder },
                  ]}
                >
                  <Ionicons name="information-circle-outline" size={16} color={palette.primary} />
                  <Text style={[styles.infoBannerText, { color: palette.textPrimary }]}>
                    Shows CoinGecko coin-level Market Cap and 24h Volume for Solana ecosystem assets
                    (distinct from individual DEX pool reserves).
                  </Text>
                </View>

                <Text style={[styles.sectionLabel, { color: palette.textSecondary }]}>
                  MIN MARKET CAP
                </Text>
                <View style={styles.chipWrap}>
                  {MIN_MCAP_OPTIONS.map((opt) =>
                    renderChip(opt.label, draft.minMarketCap === opt.value, () =>
                      setDraft((prev) => ({ ...prev, minMarketCap: opt.value })),
                    ),
                  )}
                </View>

                <Text style={[styles.sectionLabel, { color: palette.textSecondary }]}>
                  MIN 24H VOLUME
                </Text>
                <View style={styles.chipWrap}>
                  {MIN_COIN_VOLUME_OPTIONS.map((opt) =>
                    renderChip(opt.label, draft.minVolume === opt.value, () =>
                      setDraft((prev) => ({ ...prev, minVolume: opt.value })),
                    ),
                  )}
                </View>

                <Text style={[styles.sectionLabel, { color: palette.textSecondary }]}>
                  SORT BY
                </Text>
                <View style={styles.chipWrap}>
                  {COIN_SORT_OPTIONS.map((opt) =>
                    renderChip(opt.label, draft.coinSort === opt.value, () =>
                      setDraft((prev) => ({ ...prev, coinSort: opt.value })),
                    ),
                  )}
                </View>
              </>
            )}
          </ScrollView>

          <View style={[styles.footerRow, { borderTopColor: palette.divider }]}>
            <Pressable
              onPress={() => {
                setDraft(DEFAULT_PULSE_FILTERS)
                onReset()
              }}
              style={[
                styles.resetBtn,
                { backgroundColor: palette.searchFill, borderColor: palette.divider },
              ]}
            >
              <Text style={[styles.resetBtnText, { color: palette.textPrimary }]}>Reset</Text>
            </Pressable>
            <Pressable
              onPress={() => onApply(draft)}
              style={[styles.applyBtn, { backgroundColor: palette.primary }]}
            >
              <Ionicons name="funnel-outline" size={15} color={palette.onPrimary} />
              <Text style={[styles.applyBtnText, { color: palette.onPrimary }]}>
                Apply Solana Filters
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'flex-end',
  },
  backdropTap: {
    flex: 1,
  },
  sheet: {
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderTopWidth: 1,
    paddingHorizontal: 16,
    paddingTop: 10,
    maxHeight: '86%',
  },
  handle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    marginBottom: 12,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  title: {
    fontFamily: VYRONA_FONT_FAMILY,
    fontSize: 18,
    fontWeight: '700',
  },
  subtitle: {
    fontFamily: VYRONA_FONT_FAMILY,
    fontSize: 12,
    marginTop: 2,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: {
    paddingBottom: 12,
  },
  sectionLabel: {
    fontFamily: VYRONA_FONT_FAMILY,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.6,
    marginTop: 12,
    marginBottom: 8,
  },
  modeBar: {
    flexDirection: 'row',
    borderRadius: 12,
    borderWidth: 1,
    padding: 3,
    gap: 4,
  },
  modeBtn: {
    flex: 1,
    height: 36,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  modeBtnText: {
    fontFamily: VYRONA_FONT_FAMILY,
    fontSize: 13,
    fontWeight: '600',
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    height: 32,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipText: {
    fontFamily: VYRONA_FONT_FAMILY,
    fontSize: 13,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  toggleCard: {
    marginTop: 16,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  toggleTextCol: {
    flex: 1,
  },
  toggleTitle: {
    fontFamily: VYRONA_FONT_FAMILY,
    fontSize: 14,
    fontWeight: '600',
  },
  toggleSub: {
    fontFamily: VYRONA_FONT_FAMILY,
    fontSize: 12,
    marginTop: 2,
  },
  infoBanner: {
    marginTop: 12,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 9,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  infoBannerText: {
    flex: 1,
    fontFamily: VYRONA_FONT_FAMILY,
    fontSize: 12,
    lineHeight: 17,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  resetBtn: {
    height: 44,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resetBtnText: {
    fontFamily: VYRONA_FONT_FAMILY,
    fontSize: 14,
    fontWeight: '600',
  },
  applyBtn: {
    flex: 1,
    height: 44,
    borderRadius: 999,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  applyBtnText: {
    fontFamily: VYRONA_FONT_FAMILY,
    fontSize: 14,
    fontWeight: '700',
  },
})
