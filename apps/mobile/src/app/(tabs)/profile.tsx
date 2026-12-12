import Ionicons from '@expo/vector-icons/Ionicons'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import * as Linking from 'expo-linking'
import { useRouter } from 'expo-router'
import { useState } from 'react'
import { Image, Pressable, ScrollView, Share, Switch, Text, View } from 'react-native'
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context'

import { AlphaCallCard } from '@/components/AlphaCallCard'
import { BotManagerSheet } from '@/components/BotManagerSheet'
import { CoinGeckoAttribution } from '@/components/CoinGeckoAttribution'
import { DeleteAccountDialog } from '@/components/DeleteAccountDialog'
import { EditProfileSheet } from '@/components/EditProfileSheet'
import { TokenAvatar } from '@/components/TokenAvatar'
import { ENV } from '@/config/env'
import { fireLocalAlertNotification } from '@/features/alerts/useAlertNotifications'
import { useVyronaAuth } from '@/features/auth/auth-context'
import { useAppCluster } from '@/features/cluster/data-access/cluster-provider'
import {
  deletePriceAlert,
  fetchAlerts,
  fetchAlphaCalls,
  fetchBlockedWallets,
  fetchSkrSnapshot,
  fetchWalletSummary,
  unblockUserWallet,
} from '@/lib/api'
import { useVyronaTheme } from '@/theme/vyrona-theme'

const VYRONA_LOGO_DARK = require('../../../assets/brand/vyrona-logo-dark.png')
const VYRONA_LOGO_LIGHT = require('../../../assets/brand/vyrona-logo-light.png')

function formatUsd(val: number | null | undefined): string {
  if (val === null || val === undefined) return '—'
  const sign = val < 0 ? '-' : ''
  return `${sign}$${Math.abs(val).toLocaleString(undefined, { maximumFractionDigits: 2 })}`
}

function initialsForUser(label: string): string {
  const clean = label.replace(/\.skr$/i, '').trim()
  if (!clean) return 'VY'
  return clean.slice(0, 2).toUpperCase()
}

export default function ProfileTabScreen() {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const queryClient = useQueryClient()
  const { cluster } = useAppCluster()
  const { chrome, colors, isDay, mode, setMode, typography } = useVyronaTheme()
  const {
    authError,
    deleteMyAccount,
    isSigningIn,
    signInWithSiws,
    signOut,
    token,
    updateProfile,
    user,
  } = useVyronaAuth()

  const [editProfileOpen, setEditProfileOpen] = useState(false)
  const [botManagerOpen, setBotManagerOpen] = useState(false)
  const [togglingPnl, setTogglingPnl] = useState(false)
  const [togglingPrivacy, setTogglingPrivacy] = useState(false)
  const [privacyError, setPrivacyError] = useState<string | null>(null)
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false)
  const [expandedSection, setExpandedSection] = useState<'calls' | 'alerts' | 'privacy' | null>(null)
  const [walletCopied, setWalletCopied] = useState(false)

  const skrQuery = useQuery({
    queryKey: ['cg', 'skr'],
    queryFn: fetchSkrSnapshot,
    staleTime: 20_000,
  })

  const myCallsQuery = useQuery({
    queryKey: ['alpha-calls', 'caller', user?.walletAddress],
    queryFn: () => fetchAlphaCalls({ callerWallet: user!.walletAddress, limit: 15 }),
    enabled: Boolean(user?.walletAddress),
  })

  const walletSummaryQuery = useQuery({
    queryKey: ['cg', 'wallet-summary', user?.walletAddress],
    queryFn: () => fetchWalletSummary(token!, user!.walletAddress),
    enabled: Boolean(token && user?.walletAddress && user?.pnlOptIn),
    staleTime: 30_000,
  })

  const blocksQuery = useQuery({
    queryKey: ['blocked-wallets', token],
    queryFn: () => fetchBlockedWallets(token!),
    enabled: Boolean(token),
  })

  const alertsQuery = useQuery({
    queryKey: ['alerts', token],
    queryFn: () => fetchAlerts(token!),
    enabled: Boolean(token),
  })

  async function handleCopyWallet() {
    if (!user?.walletAddress) return
    try {
      await Share.share({ message: user.walletAddress })
      setWalletCopied(true)
      setTimeout(() => setWalletCopied(false), 1800)
    } catch {
      // User dismissed share sheet
    }
  }

  async function handleDeleteAlert(alertId: string) {
    if (!token) return
    await deletePriceAlert(token, alertId)
    await queryClient.invalidateQueries({ queryKey: ['alerts'] })
  }

  async function handleTogglePnlOptIn(nextValue: boolean) {
    if (!token || togglingPnl) return
    setTogglingPnl(true)
    try {
      await updateProfile({ pnlOptIn: nextValue })
    } finally {
      setTogglingPnl(false)
    }
  }

  async function handleTogglePrivacy(field: 'readReceiptsEnabled' | 'lastSeenEnabled', nextValue: boolean) {
    if (!token || togglingPrivacy) return
    setTogglingPrivacy(true)
    setPrivacyError(null)
    try {
      await updateProfile({ [field]: nextValue })
    } catch (err) {
      setPrivacyError(err instanceof Error ? err.message : 'Could not save privacy setting')
    } finally {
      setTogglingPrivacy(false)
    }
  }

  async function handleUnblock(walletAddress: string) {
    if (!token) return
    await unblockUserWallet(token, walletAddress)
    await queryClient.invalidateQueries({ queryKey: ['blocked-wallets'] })
  }

  const primaryHandle = user
    ? user.displayName ?? user.skrDomain ?? `${user.walletAddress.slice(0, 4)}…${user.walletAddress.slice(-4)}`
    : 'Vyrona Guest'

  const subHandle = user
    ? [
        `${user.walletAddress.slice(0, 5)}…${user.walletAddress.slice(-5)}`,
        user.skrDomain ? user.skrDomain : cluster.id,
      ].join(' · ')
    : null

  const callsCount = myCallsQuery.data?.calls.length ?? 0
  const alertsCount = alertsQuery.data?.alerts.length ?? 0
  const blocksCount = blocksQuery.data?.blockedWallets.length ?? 0
  const bottomClearance =
    Math.max(insets.bottom, 0) +
    chrome.floatingBottomNavHeight +
    chrome.floatingBottomNavBottomInset +
    32

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: colors.recessed }}>
      {/* Clean Vyrona Settings Top Bar (QR Left, Edit Right) */}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          paddingHorizontal: 14,
          paddingTop: 6,
          paddingBottom: 2,
        }}
      >
        <Pressable
          onPress={() => router.push('/scanner')}
          accessibilityLabel="Open QR scanner"
          style={({ pressed }) => ({
            width: 38,
            height: 38,
            borderRadius: 999,
            alignItems: 'center',
            justifyContent: 'center',
            opacity: pressed ? 0.65 : 1,
          })}
        >
          <Ionicons color={colors.textStrong} name="qr-code-outline" size={22} />
        </Pressable>

        {user ? (
          <Pressable
            onPress={() => setEditProfileOpen(true)}
            accessibilityLabel="Edit profile"
            style={({ pressed }) => ({
              flexDirection: 'row',
              alignItems: 'center',
              gap: 5,
              borderRadius: 999,
              paddingHorizontal: 12,
              paddingVertical: 6,
              backgroundColor: colors.surface,
              borderWidth: 1,
              borderColor: colors.divider,
              opacity: pressed ? 0.75 : 1,
            })}
          >
            <Ionicons color={colors.primary} name="create-outline" size={16} />
            <Text style={[typography.label, { fontSize: 13, color: colors.textStrong }]}>Edit</Text>
          </Pressable>
        ) : (
          <View style={{ width: 38 }} />
        )}
      </View>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: bottomClearance, gap: 14 }}
      >
        {/* Centered Vyrona Profile Hero with Camera Badge */}
        <View style={{ alignItems: 'center', paddingHorizontal: 22, paddingTop: 4, paddingBottom: 6 }}>
          <Pressable
            onPress={() => {
              if (user) setEditProfileOpen(true)
              else router.push('/auth')
            }}
            accessibilityLabel={user ? 'Change profile photo' : 'Sign in'}
          >
            <View
              style={{
                width: 88,
                height: 88,
                borderRadius: 999,
                borderWidth: 1.5,
                borderColor: user ? colors.outgoingBubbleBorder : colors.divider,
                backgroundColor: user ? colors.tabActiveFill : colors.surface,
                alignItems: 'center',
                justifyContent: 'center',
                overflow: 'hidden',
              }}
            >
              {user?.avatarUrl ? (
                <Image
                  source={{ uri: user.avatarUrl }}
                  style={{ width: 88, height: 88 }}
                  resizeMode="cover"
                />
              ) : user ? (
                <Text style={[typography.display, { fontSize: 28, fontWeight: '500', color: colors.primary }]}>
                  {initialsForUser(primaryHandle)}
                </Text>
              ) : (
                <Image
                  source={isDay ? VYRONA_LOGO_LIGHT : VYRONA_LOGO_DARK}
                  style={{ width: 88, height: 88 }}
                  resizeMode="cover"
                  accessibilityLabel="Vyrona Logo"
                />
              )}
            </View>

            {user ? (
              <View
                style={{
                  position: 'absolute',
                  right: -2,
                  bottom: -2,
                  width: 30,
                  height: 30,
                  borderRadius: 999,
                  backgroundColor: colors.primary,
                  borderWidth: 2.5,
                  borderColor: colors.recessed,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Ionicons color={colors.onPrimary} name="camera-outline" size={15} />
              </View>
            ) : null}
          </Pressable>

          <View style={{ marginTop: 12, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Text style={[typography.title, { fontSize: 22, color: colors.textStrong }]}>
              {primaryHandle}
            </Text>
            {user?.hasSgt ? (
              <Ionicons color={colors.signalMint} name="shield-checkmark" size={18} />
            ) : null}
          </View>

          {user && subHandle ? (
            <Pressable
              onPress={() => void handleCopyWallet()}
              style={({ pressed }) => ({
                marginTop: 4,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 5,
                opacity: pressed ? 0.7 : 1,
              })}
            >
              <Text style={[typography.numericTabular, { fontSize: 13, color: colors.textSecondary }]}>
                {walletCopied ? 'Wallet address ready to copy' : subHandle}
              </Text>
              <Ionicons color={colors.textMuted} name="copy-outline" size={13} />
            </Pressable>
          ) : null}

          {user?.bio ? (
            <Text
              style={[
                typography.bodySmall,
                {
                  marginTop: 8,
                  maxWidth: 300,
                  textAlign: 'center',
                  color: colors.textPrimary,
                },
              ]}
            >
              {user.bio}
            </Text>
          ) : user ? (
            <Pressable onPress={() => setEditProfileOpen(true)} style={{ marginTop: 6 }}>
              <Text style={[typography.bodySmall, { fontSize: 12, color: colors.primary }]}>
                Add a bio or profile photo
              </Text>
            </Pressable>
          ) : (
            <View style={{ marginTop: 12, width: '100%', alignItems: 'center', gap: 12 }}>
              <Text style={[typography.bodySmall, { textAlign: 'center', color: colors.textSecondary }]}>
                Sign in with your Solana wallet to customize your profile, verify your .skr name, and track signed alpha calls.
              </Text>
              <Pressable
                disabled={isSigningIn}
                onPress={() => void signInWithSiws()}
                style={({ pressed }) => ({
                  width: '100%',
                  height: 48,
                  borderRadius: 999,
                  backgroundColor: pressed ? colors.primaryHover : colors.primary,
                  alignItems: 'center',
                  justifyContent: 'center',
                  opacity: isSigningIn ? 0.7 : 1,
                })}
              >
                <Text style={[typography.label, { fontSize: 15, color: colors.onPrimary }]}>
                  {isSigningIn ? 'Opening Solana Wallet…' : 'Sign In with Solana Wallet'}
                </Text>
              </Pressable>
            </View>
          )}

          {authError ? (
            <Text style={[typography.bodySmall, { marginTop: 8, color: colors.danger }]}>{authError}</Text>
          ) : null}
        </View>

        {/* Seeker Ecosystem Card (SKR Live Price + SGT Status) */}
        {skrQuery.data ? (
          <View style={{ paddingHorizontal: chrome.settingsGroupedCardSideMargin }}>
            <View
              style={{
                overflow: 'hidden',
                borderRadius: chrome.settingsGroupedCardCornerRadius,
                borderWidth: 1,
                borderColor: colors.divider,
                backgroundColor: colors.surface,
                paddingHorizontal: 14,
                paddingVertical: 12,
              }}
            >
              <Text
                style={[
                  typography.label,
                  { fontSize: 12, color: colors.primary, marginBottom: 8 },
                ]}
              >
                Seeker Ecosystem
              </Text>

              <Pressable
                onPress={() =>
                  router.push({
                    pathname: '/token/[id]',
                    params: { id: skrQuery.data!.mint, type: 'solana_token' },
                  })
                }
                style={({ pressed }) => ({
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  opacity: pressed ? 0.8 : 1,
                })}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  <TokenAvatar
                    imageUrl={skrQuery.data.imageUrl}
                    symbol={skrQuery.data.symbol}
                    size={36}
                  />
                  <View>
                    <Text style={[typography.bodyMedium, { color: colors.textStrong }]}>SKR Token</Text>
                    <Text style={[typography.bodySmall, { fontSize: 12, color: colors.textSecondary }]}>
                      {user?.hasSgt ? 'Seeker Genesis Token Verified' : 'Tap for live SKR liquidity & intel'}
                    </Text>
                  </View>
                </View>

                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={[typography.numericTabularMedium, { fontSize: 14, color: colors.textStrong }]}>
                    {skrQuery.data.priceUsd !== null ? `$${skrQuery.data.priceUsd.toFixed(6)}` : 'Unpriced'}
                  </Text>
                  <Text
                    style={[
                      typography.numericTabular,
                      {
                        fontSize: 12,
                        color:
                          (skrQuery.data.change24hPct ?? 0) >= 0 ? colors.signalMint : colors.danger,
                      },
                    ]}
                  >
                    {skrQuery.data.change24hPct !== null
                      ? `${skrQuery.data.change24hPct >= 0 ? '+' : ''}${skrQuery.data.change24hPct.toFixed(2)}% 24h`
                      : '—'}
                  </Text>
                </View>
              </Pressable>

              <CoinGeckoAttribution
                compact
                source={skrQuery.data.attribution.source}
                label={skrQuery.data.attribution.label}
                url={skrQuery.data.attribution.url}
              />
            </View>
          </View>
        ) : null}

        {/* Main Vyrona Grouped Settings Card */}
        <View style={{ paddingHorizontal: chrome.settingsGroupedCardSideMargin }}>
          <View
            style={{
              overflow: 'hidden',
              borderRadius: chrome.settingsGroupedCardCornerRadius,
              borderWidth: 1,
              borderColor: colors.divider,
              backgroundColor: colors.surface,
            }}
          >
            {/* Row 1: Account (Display Name, Bio, Profile Picture) */}
            {user ? (
              <>
                <SettingsRow
                  icon="person-outline"
                  iconColor={colors.onPrimary}
                  iconBg={colors.primary}
                  title="Account"
                  subtitle={user.bio ? user.bio : 'Display name, bio, profile picture'}
                  onPress={() => setEditProfileOpen(true)}
                  trailing={<Ionicons color={colors.textMuted} name="chevron-forward" size={16} />}
                />
                <RowDivider />
              </>
            ) : null}

            {/* Row 2: Chat Settings / Appearance (Night & Day Mode) */}
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                paddingHorizontal: 14,
                paddingVertical: 12,
                gap: 10,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 }}>
                <SettingsBadge
                  icon={isDay ? 'sunny-outline' : 'moon-outline'}
                  color="#FFFFFF"
                  bg="#F59E0B"
                />
                <View style={{ flex: 1 }}>
                  <Text style={[typography.bodyMedium, { color: colors.textStrong }]}>
                    Chat Settings
                  </Text>
                  <Text style={[typography.bodySmall, { fontSize: 12, color: colors.textSecondary }]}>
                    Night / Day theme
                  </Text>
                </View>
              </View>

              <View
                style={{
                  flexDirection: 'row',
                  borderRadius: 999,
                  borderWidth: 1,
                  borderColor: colors.divider,
                  backgroundColor: colors.elevated,
                  padding: 3,
                }}
              >
                {(
                  [
                    ['night', 'Night'],
                    ['day', 'Day'],
                  ] as const
                ).map(([key, label]) => {
                  const active = mode === key
                  return (
                    <Pressable
                      key={key}
                      onPress={() => setMode(key)}
                      style={{
                        borderRadius: 999,
                        paddingHorizontal: 11,
                        paddingVertical: 5,
                        backgroundColor: active ? colors.primary : 'transparent',
                      }}
                    >
                      <Text
                        style={[
                          typography.label,
                          { fontSize: 12, color: active ? colors.onPrimary : colors.textSecondary },
                        ]}
                      >
                        {label}
                      </Text>
                    </Pressable>
                  )
                })}
              </View>
            </View>

            {/* Row 3: Signed Alpha Calls */}
            {user ? (
              <>
                <RowDivider />
                <SettingsRow
                  icon="key-outline"
                  iconColor={colors.onMint}
                  iconBg={colors.signalMint}
                  title="Signed Alpha Calls"
                  subtitle="Wallet-signed calls & live ROI track record"
                  onPress={() => setExpandedSection(expandedSection === 'calls' ? null : 'calls')}
                  trailing={
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Text style={[typography.numericTabularMedium, { fontSize: 13, color: colors.textSecondary }]}>
                        {callsCount}
                      </Text>
                      <Ionicons
                        color={colors.textMuted}
                        name={expandedSection === 'calls' ? 'chevron-down' : 'chevron-forward'}
                        size={16}
                      />
                    </View>
                  }
                />

                {expandedSection === 'calls' ? (
                  <View
                    style={{
                      borderTopWidth: 1,
                      borderTopColor: colors.divider,
                      backgroundColor: colors.recessed,
                      padding: 12,
                      gap: 8,
                    }}
                  >
                    {callsCount === 0 ? (
                      <Text style={[typography.bodySmall, { paddingHorizontal: 4, color: colors.textSecondary }]}>
                        No signed alpha calls yet. Open any token in Pulse and tap Post Signed Alpha Call.
                      </Text>
                    ) : (
                      myCallsQuery.data!.calls.slice(0, 5).map((call) => (
                        <AlphaCallCard key={call.id} call={call} />
                      ))
                    )}
                  </View>
                ) : null}

                {/* Row 4: Opt-In Solana Wallet PnL */}
                <RowDivider />
                <View style={{ paddingHorizontal: 14, paddingVertical: 12 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 }}>
                      <SettingsBadge icon="analytics-outline" color="#FFFFFF" bg="#6366F1" />
                      <View style={{ flex: 1 }}>
                        <Text style={[typography.bodyMedium, { color: colors.textStrong }]}>
                          Solana Wallet PnL
                        </Text>
                        <Text style={[typography.bodySmall, { fontSize: 12, color: colors.textSecondary }]}>
                          Opt-in balances &amp; DEX trade PnL
                        </Text>
                      </View>
                    </View>
                    <Switch
                      disabled={togglingPnl}
                      trackColor={{ false: colors.divider, true: colors.mintSoft }}
                      thumbColor={user.pnlOptIn ? colors.signalMint : colors.textMuted}
                      value={user.pnlOptIn}
                      onValueChange={(v) => void handleTogglePnlOptIn(v)}
                    />
                  </View>

                  {user.pnlOptIn ? (
                    <View style={{ marginTop: 12, gap: 8 }}>
                      {walletSummaryQuery.isLoading ? (
                        <Text style={[typography.bodySmall, { color: colors.textSecondary }]}>
                          Fetching Solana wallet summary…
                        </Text>
                      ) : walletSummaryQuery.isError ? (
                        <Text style={[typography.bodySmall, { color: colors.danger }]}>
                          {walletSummaryQuery.error instanceof Error
                            ? walletSummaryQuery.error.message
                            : 'Could not load wallet summary'}
                        </Text>
                      ) : walletSummaryQuery.data ? (
                        <>
                          <View style={{ flexDirection: 'row', gap: 8 }}>
                            <View
                              style={{
                                flex: 1,
                                borderRadius: 12,
                                borderWidth: 1,
                                borderColor: colors.divider,
                                backgroundColor: colors.elevated,
                                padding: 10,
                              }}
                            >
                              <Text style={[typography.bodySmall, { fontSize: 11, color: colors.textSecondary }]}>
                                Filtered Solana Total
                              </Text>
                              <Text
                                style={[
                                  typography.numericTabularMedium,
                                  { marginTop: 2, fontSize: 15, color: colors.textStrong },
                                ]}
                              >
                                {formatUsd(walletSummaryQuery.data.filteredTotalUsd)}
                              </Text>
                            </View>
                            <View
                              style={{
                                flex: 1,
                                borderRadius: 12,
                                borderWidth: 1,
                                borderColor: colors.divider,
                                backgroundColor: colors.elevated,
                                padding: 10,
                              }}
                            >
                              <Text style={[typography.bodySmall, { fontSize: 11, color: colors.textSecondary }]}>
                                Realized PnL
                              </Text>
                              <Text
                                style={[
                                  typography.numericTabularMedium,
                                  {
                                    marginTop: 2,
                                    fontSize: 15,
                                    color:
                                      (walletSummaryQuery.data.pnl.realizedPnlUsd ?? 0) >= 0
                                        ? colors.signalMint
                                        : colors.danger,
                                  },
                                ]}
                              >
                                {formatUsd(walletSummaryQuery.data.pnl.realizedPnlUsd)}
                              </Text>
                            </View>
                          </View>

                          {walletSummaryQuery.data.holdings.slice(0, 5).map((h) => (
                            <View
                              key={h.address}
                              style={{
                                flexDirection: 'row',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                borderRadius: 10,
                                backgroundColor: colors.elevated,
                                paddingHorizontal: 12,
                                paddingVertical: 8,
                              }}
                            >
                              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                                <TokenAvatar imageUrl={h.imageUrl} symbol={h.symbol} size={30} />
                                <View>
                                  <Text style={[typography.label, { fontSize: 13, color: colors.textStrong }]}>
                                    {h.symbol}
                                  </Text>
                                  <Text style={[typography.numericTabular, { fontSize: 11, color: colors.textSecondary }]}>
                                    {h.balance.toLocaleString(undefined, { maximumFractionDigits: 4 })}
                                  </Text>
                                </View>
                              </View>
                              <Text style={[typography.numericTabularMedium, { fontSize: 13, color: colors.textStrong }]}>
                                {formatUsd(h.valueUsd)}
                              </Text>
                            </View>
                          ))}

                          <Text style={[typography.bodySmall, { fontSize: 11, color: colors.textSecondary }]}>
                            {walletSummaryQuery.data.filterNote} ({walletSummaryQuery.data.excludedHoldingsCount} filtered)
                          </Text>
                          <Text style={[typography.bodySmall, { fontSize: 11, fontStyle: 'italic', color: colors.warning }]}>
                            {walletSummaryQuery.data.pnl.disclaimer}
                          </Text>

                          <CoinGeckoAttribution
                            compact
                            source={walletSummaryQuery.data.attribution.source}
                            label={walletSummaryQuery.data.attribution.label}
                            url={walletSummaryQuery.data.attribution.url}
                          />
                        </>
                      ) : null}
                    </View>
                  ) : null}
                </View>

                {/* Row 5: Notifications & Price Alerts */}
                <RowDivider />
                <SettingsRow
                  icon="notifications-outline"
                  iconColor="#FFFFFF"
                  iconBg={colors.danger}
                  title="Notifications"
                  subtitle="Price & liquidity threshold alerts"
                  onPress={() => setExpandedSection(expandedSection === 'alerts' ? null : 'alerts')}
                  trailing={
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Text style={[typography.numericTabularMedium, { fontSize: 13, color: colors.textSecondary }]}>
                        {alertsCount}
                      </Text>
                      <Ionicons
                        color={colors.textMuted}
                        name={expandedSection === 'alerts' ? 'chevron-down' : 'chevron-forward'}
                        size={16}
                      />
                    </View>
                  }
                />

                {expandedSection === 'alerts' ? (
                  <View
                    style={{
                      borderTopWidth: 1,
                      borderTopColor: colors.divider,
                      backgroundColor: colors.recessed,
                      padding: 12,
                      gap: 10,
                    }}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                      <Text style={[typography.bodySmall, { fontSize: 12, color: colors.textSecondary }]}>
                        Test local Android alerts anytime
                      </Text>
                      <Pressable
                        onPress={() =>
                          void fireLocalAlertNotification({
                            title: 'Vyrona Alert · $SKR',
                            body: 'Live Android notification test — tap to open SKR Intel.',
                            tokenAddress: 'SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3',
                          })
                        }
                        style={({ pressed }) => ({
                          borderRadius: 999,
                          backgroundColor: colors.tabActiveFill,
                          paddingHorizontal: 12,
                          paddingVertical: 5,
                          opacity: pressed ? 0.8 : 1,
                        })}
                      >
                        <Text style={[typography.label, { fontSize: 11, color: colors.primary }]}>
                          Test Alert
                        </Text>
                      </Pressable>
                    </View>

                    {alertsCount === 0 ? (
                      <Text style={[typography.bodySmall, { color: colors.textSecondary }]}>
                        No alerts yet. Open any token in Pulse and tap Set Alert.
                      </Text>
                    ) : (
                      alertsQuery.data!.alerts.map((al) => (
                        <View
                          key={al.id}
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            borderRadius: 12,
                            borderWidth: 1,
                            borderColor: colors.divider,
                            backgroundColor: colors.surface,
                            paddingHorizontal: 12,
                            paddingVertical: 10,
                          }}
                        >
                          <View style={{ flex: 1, paddingRight: 8 }}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                              <Text style={[typography.label, { fontSize: 13, color: colors.textStrong }]}>
                                ${al.symbol}
                              </Text>
                              <View
                                style={{
                                  borderRadius: 999,
                                  backgroundColor: al.isActive ? colors.mintSoft : colors.elevated,
                                  paddingHorizontal: 7,
                                  paddingVertical: 2,
                                }}
                              >
                                <Text
                                  style={[
                                    typography.label,
                                    {
                                      fontSize: 9,
                                      color: al.isActive ? colors.signalMint : colors.textSecondary,
                                    },
                                  ]}
                                >
                                  {al.isActive ? 'ACTIVE' : 'TRIGGERED'}
                                </Text>
                              </View>
                            </View>
                            <Text style={[typography.numericTabular, { marginTop: 2, fontSize: 12, color: colors.textSecondary }]}>
                              {al.condition === 'price_above'
                                ? `Above $${al.thresholdValue}`
                                : al.condition === 'price_below'
                                  ? `Below $${al.thresholdValue}`
                                  : `Liquidity drop >= ${al.thresholdValue}%`}
                            </Text>
                          </View>
                          <Pressable
                            onPress={() => void handleDeleteAlert(al.id)}
                            style={({ pressed }) => ({
                              borderRadius: 999,
                              backgroundColor: colors.dangerSoft,
                              paddingHorizontal: 10,
                              paddingVertical: 5,
                              opacity: pressed ? 0.8 : 1,
                            })}
                          >
                            <Text style={[typography.label, { fontSize: 11, color: colors.danger }]}>
                              Remove
                            </Text>
                          </Pressable>
                        </View>
                      ))
                    )}
                  </View>
                ) : null}
              </>
            ) : null}

            {/* Row 5.5: Bots & Developer API */}
            <RowDivider />
            <SettingsRow
              icon="hardware-chip-outline"
              iconColor="#FFFFFF"
              iconBg="#8B5CF6"
              title="Bots & Developer API"
              subtitle="Built-in @vyronaintelbot, custom bots & webhooks"
              onPress={() => setBotManagerOpen(true)}
              trailing={<Ionicons color={colors.textMuted} name="chevron-forward" size={16} />}
            />

            {/* Row 6: Privacy & Security (Blocked Wallets, Policy, Terms, TLS Info) */}
            <RowDivider />
            <SettingsRow
              icon="shield-checkmark-outline"
              iconColor="#FFFFFF"
              iconBg="#10B981"
              title="Privacy & Security"
              subtitle={`Blocked (${blocksCount}), TLS chat notice, legal`}
              onPress={() => setExpandedSection(expandedSection === 'privacy' ? null : 'privacy')}
              trailing={
                <Ionicons
                  color={colors.textMuted}
                  name={expandedSection === 'privacy' ? 'chevron-down' : 'chevron-forward'}
                  size={16}
                />
              }
            />

            {expandedSection === 'privacy' ? (
              <View
                style={{
                  borderTopWidth: 1,
                  borderTopColor: colors.divider,
                  backgroundColor: colors.recessed,
                  padding: 14,
                  gap: 10,
                }}
              >
                <Text style={[typography.bodySmall, { fontSize: 12, color: colors.textSecondary }]}>
                  MVP uses TLS + encrypted-at-rest messaging; Stage 2 E2EE planned.
                </Text>

                {user ? (
                  <View
                    style={{
                      borderRadius: 12,
                      borderWidth: 1,
                      borderColor: colors.divider,
                      backgroundColor: colors.surface,
                      overflow: 'hidden',
                    }}
                  >
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        paddingHorizontal: 12,
                        paddingVertical: 10,
                        gap: 10,
                      }}
                    >
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                        <Ionicons color={colors.signalMint} name="checkmark-done-outline" size={18} />
                        <View style={{ flex: 1 }}>
                          <Text style={[typography.label, { fontSize: 13, color: colors.textStrong }]}>
                            Read Receipts
                          </Text>
                          <Text style={[typography.bodySmall, { fontSize: 11, color: colors.textSecondary }]}>
                            Let others see when you&apos;ve read their messages
                          </Text>
                        </View>
                      </View>
                      <Switch
                        disabled={togglingPrivacy}
                        trackColor={{ false: colors.divider, true: colors.mintSoft }}
                        thumbColor={user.readReceiptsEnabled !== false ? colors.signalMint : colors.textMuted}
                        value={user.readReceiptsEnabled !== false}
                        onValueChange={(v) => void handleTogglePrivacy('readReceiptsEnabled', v)}
                      />
                    </View>

                    <View style={{ marginLeft: 40, height: 1, backgroundColor: colors.divider }} />

                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        paddingHorizontal: 12,
                        paddingVertical: 10,
                        gap: 10,
                      }}
                    >
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                        <Ionicons color={colors.primary} name="eye-outline" size={18} />
                        <View style={{ flex: 1 }}>
                          <Text style={[typography.label, { fontSize: 13, color: colors.textStrong }]}>
                            Last Seen &amp; Online
                          </Text>
                          <Text style={[typography.bodySmall, { fontSize: 11, color: colors.textSecondary }]}>
                            Show when you were last active
                          </Text>
                        </View>
                      </View>
                      <Switch
                        disabled={togglingPrivacy}
                        trackColor={{ false: colors.divider, true: colors.tabActiveFill }}
                        thumbColor={user.lastSeenEnabled !== false ? colors.primary : colors.textMuted}
                        value={user.lastSeenEnabled !== false}
                        onValueChange={(v) => void handleTogglePrivacy('lastSeenEnabled', v)}
                      />
                    </View>
                  </View>
                ) : null}

                {privacyError ? (
                  <Text style={[typography.bodySmall, { fontSize: 12, color: colors.danger }]}>
                    {privacyError}
                  </Text>
                ) : null}

                {user ? (
                  <View style={{ gap: 6 }}>
                    <Text style={[typography.label, { fontSize: 12, color: colors.textStrong }]}>
                      Blocked Wallets ({blocksCount})
                    </Text>
                    {blocksCount === 0 ? (
                      <Text style={[typography.bodySmall, { fontSize: 12, color: colors.textSecondary }]}>
                        No blocked wallets.
                      </Text>
                    ) : (
                      blocksQuery.data!.blockedWallets.map((item) => (
                        <View
                          key={item.walletAddress}
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            borderRadius: 10,
                            borderWidth: 1,
                            borderColor: colors.divider,
                            backgroundColor: colors.surface,
                            paddingHorizontal: 12,
                            paddingVertical: 8,
                          }}
                        >
                          <Text style={[typography.numericTabular, { fontSize: 12, color: colors.textPrimary }]}>
                            {item.walletAddress.slice(0, 8)}…{item.walletAddress.slice(-6)}
                          </Text>
                          <Pressable
                            onPress={() => void handleUnblock(item.walletAddress)}
                            style={{
                              borderRadius: 999,
                              backgroundColor: colors.elevated,
                              paddingHorizontal: 10,
                              paddingVertical: 4,
                            }}
                          >
                            <Text style={[typography.label, { fontSize: 11, color: colors.textStrong }]}>
                              Unblock
                            </Text>
                          </Pressable>
                        </View>
                      ))
                    )}
                  </View>
                ) : null}

                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <Pressable
                    onPress={() => void Linking.openURL(`${ENV.appIdentityUri}/privacy`)}
                    style={{
                      flex: 1,
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 6,
                      borderRadius: 999,
                      borderWidth: 1,
                      borderColor: colors.divider,
                      backgroundColor: colors.surface,
                      paddingVertical: 9,
                    }}
                  >
                    <Text style={[typography.label, { fontSize: 12, color: colors.textStrong }]}>
                      Privacy Policy
                    </Text>
                    <Ionicons color={colors.textMuted} name="open-outline" size={13} />
                  </Pressable>
                  <Pressable
                    onPress={() => void Linking.openURL(`${ENV.appIdentityUri}/terms`)}
                    style={{
                      flex: 1,
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 6,
                      borderRadius: 999,
                      borderWidth: 1,
                      borderColor: colors.divider,
                      backgroundColor: colors.surface,
                      paddingVertical: 9,
                    }}
                  >
                    <Text style={[typography.label, { fontSize: 12, color: colors.textStrong }]}>
                      Terms of Service
                    </Text>
                    <Ionicons color={colors.textMuted} name="open-outline" size={13} />
                  </Pressable>
                </View>
              </View>
            ) : null}
          </View>
        </View>

        {/* Separated Account Actions Card */}
        {user ? (
          <View style={{ paddingHorizontal: chrome.settingsGroupedCardSideMargin }}>
            <View
              style={{
                overflow: 'hidden',
                borderRadius: chrome.settingsGroupedCardCornerRadius,
                borderWidth: 1,
                borderColor: colors.divider,
                backgroundColor: colors.surface,
              }}
            >
              <SettingsRow
                icon="log-out-outline"
                iconColor={colors.textStrong}
                iconBg={colors.elevated}
                title="Sign Out"
                subtitle="Disconnect wallet session from this device"
                onPress={() => void signOut()}
              />
              <RowDivider />
              <SettingsRow
                icon="trash-outline"
                iconColor={colors.danger}
                iconBg={colors.dangerSoft}
                title="Delete Account & Off-Chain Data"
                titleColor={colors.danger}
                subtitle="Permanently erase profile, alerts, and off-chain messages"
                onPress={() => setDeleteDialogOpen(true)}
              />
            </View>
          </View>
        ) : null}
      </ScrollView>

      {user ? (
        <EditProfileSheet
          visible={editProfileOpen}
          initialDisplayName={user.displayName}
          initialBio={user.bio ?? null}
          initialAvatarUrl={user.avatarUrl}
          fallbackInitials={initialsForUser(primaryHandle)}
          onClose={() => setEditProfileOpen(false)}
          onSave={async (payload) => {
            await updateProfile(payload)
          }}
        />
      ) : null}

      <DeleteAccountDialog
        visible={deleteDialogOpen}
        onClose={() => setDeleteDialogOpen(false)}
        onConfirmDelete={deleteMyAccount}
      />

      <BotManagerSheet
        visible={botManagerOpen}
        token={token}
        onClose={() => setBotManagerOpen(false)}
      />
    </SafeAreaView>
  )
}

function RowDivider() {
  const { colors } = useVyronaTheme()
  return <View style={{ marginLeft: 58, height: 1, backgroundColor: colors.divider }} />
}

function SettingsBadge({
  icon,
  color,
  bg,
}: {
  icon: keyof typeof Ionicons.glyphMap
  color: string
  bg: string
}) {
  return (
    <View
      style={{
        width: 32,
        height: 32,
        borderRadius: 999,
        backgroundColor: bg,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Ionicons color={color} name={icon} size={17} />
    </View>
  )
}

function SettingsRow({
  icon,
  iconColor,
  iconBg,
  title,
  titleColor,
  subtitle,
  onPress,
  trailing,
}: {
  icon: keyof typeof Ionicons.glyphMap
  iconColor: string
  iconBg: string
  title: string
  titleColor?: string
  subtitle: string
  onPress: () => void
  trailing?: React.ReactNode
}) {
  const { colors, typography } = useVyronaTheme()
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 14,
        paddingVertical: 12,
        gap: 10,
        backgroundColor: pressed ? colors.elevated : colors.surface,
      })}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 }}>
        <SettingsBadge icon={icon} color={iconColor} bg={iconBg} />
        <View style={{ flex: 1 }}>
          <Text style={[typography.bodyMedium, { color: titleColor ?? colors.textStrong }]} numberOfLines={1}>
            {title}
          </Text>
          <Text
            style={[typography.bodySmall, { fontSize: 12, color: colors.textSecondary }]}
            numberOfLines={1}
          >
            {subtitle}
          </Text>
        </View>
      </View>
      {trailing ?? null}
    </Pressable>
  )
}
