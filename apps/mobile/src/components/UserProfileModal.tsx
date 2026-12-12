import Ionicons from '@expo/vector-icons/Ionicons'
import { useQuery } from '@tanstack/react-query'
import { Image, Modal, Pressable, ScrollView, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { fetchUserIdentity } from '@/lib/api'
import { formatLastSeenRelative } from '@/lib/drafts'
import { useVyronaTheme } from '@/theme/vyrona-theme'

export function UserProfileModal({
  visible,
  walletAddress,
  token,
  isSelf,
  onClose,
  onStartDm,
  onTip,
  onBlock,
}: {
  visible: boolean
  walletAddress: string | null
  token: string | null
  isSelf: boolean
  onClose: () => void
  onStartDm: (wallet: string) => Promise<void>
  onTip: (wallet: string, label: string) => void
  onBlock: (wallet: string) => Promise<void>
}) {
  const insets = useSafeAreaInsets()
  const { colors, typography } = useVyronaTheme()

  const profileQuery = useQuery({
    queryKey: ['identity', walletAddress, token ?? 'anon'],
    queryFn: () => fetchUserIdentity(walletAddress!, token),
    enabled: Boolean(visible && walletAddress),
  })

  const profile = profileQuery.data
  const shortWallet = walletAddress ? `${walletAddress.slice(0, 6)}…${walletAddress.slice(-5)}` : ''
  const displayLabel = profile?.displayName ?? profile?.skrDomain ?? shortWallet
  const initials = displayLabel.replace(/\.skr$/i, '').slice(0, 2).toUpperCase() || 'VY'
  const lastSeenText = formatLastSeenRelative(profile?.lastSeenAt)

  return (
    <Modal animationType="slide" transparent visible={visible} onRequestClose={onClose}>
      <Pressable
        onPress={onClose}
        style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.65)' }}
      >
        <Pressable
          onPress={() => {}}
          style={{
            maxHeight: '85%',
            borderTopLeftRadius: 24,
            borderTopRightRadius: 24,
            borderTopWidth: 1,
            borderColor: colors.divider,
            backgroundColor: colors.surface,
            padding: 20,
            paddingBottom: Math.max(insets.bottom, 16) + 8,
          }}
        >
          <ScrollView contentContainerStyle={{ gap: 16 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
              <Pressable onPress={onClose} style={{ padding: 4 }}>
                <Ionicons color={colors.textSecondary} name="close" size={22} />
              </Pressable>
            </View>

            <View style={{ alignItems: 'center', gap: 8, marginTop: -12 }}>
              <View
                style={{
                  width: 80,
                  height: 80,
                  borderRadius: 999,
                  overflow: 'hidden',
                  borderWidth: 2,
                  borderColor: profile?.hasSgt ? colors.signalMint : colors.primary,
                  backgroundColor: colors.tabActiveFill,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {profile?.avatarUrl ? (
                  <Image source={{ uri: profile.avatarUrl }} style={{ width: 80, height: 80 }} resizeMode="cover" />
                ) : (
                  <Text style={[typography.title, { fontSize: 26, color: colors.primary }]}>
                    {initials}
                  </Text>
                )}
              </View>

              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Text style={[typography.title, { fontSize: 20, color: colors.textStrong }]}>
                  {displayLabel}
                </Text>
                {profile?.hasSgt ? (
                  <Ionicons color={colors.signalMint} name="shield-checkmark" size={18} />
                ) : null}
              </View>

              <Text style={[typography.numericTabular, { fontSize: 12, color: colors.textSecondary }]}>
                {profile?.skrDomain ? `${profile.skrDomain} · ${shortWallet}` : shortWallet}
              </Text>

              {profile?.hasSgt ? (
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 4,
                    borderRadius: 999,
                    borderWidth: 1,
                    borderColor: colors.mintBorder,
                    backgroundColor: colors.mintSoft,
                    paddingHorizontal: 10,
                    paddingVertical: 3,
                  }}
                >
                  <Ionicons color={colors.signalMint} name="shield-checkmark" size={12} />
                  <Text style={[typography.label, { fontSize: 11, color: colors.signalMint }]}>
                    Verified Seeker Human
                  </Text>
                </View>
              ) : null}

              {lastSeenText ? (
                <Text style={[typography.bodySmall, { fontSize: 12, color: colors.textMuted }]}>
                  {lastSeenText}
                </Text>
              ) : null}

              {profile?.bio ? (
                <Text
                  style={[
                    typography.bodySmall,
                    { textAlign: 'center', maxWidth: 300, color: colors.textPrimary, marginTop: 2 },
                  ]}
                >
                  {profile.bio}
                </Text>
              ) : null}
            </View>

            {/* Quick Actions (DM, Tip SOL, Block) */}
            {!isSelf && walletAddress && token ? (
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Pressable
                  onPress={() => {
                    onClose()
                    void onStartDm(walletAddress)
                  }}
                  style={({ pressed }) => ({
                    flex: 1,
                    height: 42,
                    borderRadius: 999,
                    backgroundColor: pressed ? colors.primaryHover : colors.primary,
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 6,
                  })}
                >
                  <Ionicons color={colors.onPrimary} name="chatbubble-outline" size={16} />
                  <Text style={[typography.label, { fontSize: 13, color: colors.onPrimary }]}>
                    Message
                  </Text>
                </Pressable>

                <Pressable
                  onPress={() => {
                    onClose()
                    onTip(walletAddress, displayLabel)
                  }}
                  style={({ pressed }) => ({
                    flex: 1,
                    height: 42,
                    borderRadius: 999,
                    borderWidth: 1,
                    borderColor: colors.mintBorder,
                    backgroundColor: colors.mintSoft,
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 6,
                    opacity: pressed ? 0.8 : 1,
                  })}
                >
                  <Ionicons color={colors.signalMint} name="flash-outline" size={16} />
                  <Text style={[typography.label, { fontSize: 13, color: colors.signalMint }]}>
                    Tip SOL
                  </Text>
                </Pressable>

                <Pressable
                  onPress={() => {
                    onClose()
                    void onBlock(walletAddress)
                  }}
                  accessibilityLabel="Block user"
                  style={({ pressed }) => ({
                    width: 42,
                    height: 42,
                    borderRadius: 999,
                    borderWidth: 1,
                    borderColor: colors.dangerBorder,
                    backgroundColor: colors.dangerSoft,
                    alignItems: 'center',
                    justifyContent: 'center',
                    opacity: pressed ? 0.8 : 1,
                  })}
                >
                  <Ionicons color={colors.danger} name="ban-outline" size={17} />
                </Pressable>
              </View>
            ) : null}

            {/* Stats Row */}
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <View
                style={{
                  flex: 1,
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: colors.divider,
                  backgroundColor: colors.elevated,
                  padding: 10,
                  alignItems: 'center',
                }}
              >
                <Text style={[typography.numericTabularMedium, { fontSize: 16, color: colors.textStrong }]}>
                  {profile?.callsCount ?? 0}
                </Text>
                <Text style={[typography.bodySmall, { fontSize: 11, color: colors.textSecondary }]}>
                  Signed Calls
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
                  alignItems: 'center',
                }}
              >
                <Text
                  style={[
                    typography.numericTabularMedium,
                    {
                      fontSize: 16,
                      color:
                        profile?.avgRoiPct === null || profile?.avgRoiPct === undefined
                          ? colors.textStrong
                          : profile.avgRoiPct >= 0
                            ? colors.signalMint
                            : colors.danger,
                    },
                  ]}
                >
                  {profile?.avgRoiPct !== null && profile?.avgRoiPct !== undefined
                    ? `${profile.avgRoiPct >= 0 ? '+' : ''}${profile.avgRoiPct.toFixed(1)}%`
                    : '—'}
                </Text>
                <Text style={[typography.bodySmall, { fontSize: 11, color: colors.textSecondary }]}>
                  Avg Call ROI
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
                  alignItems: 'center',
                }}
              >
                <Text style={[typography.numericTabularMedium, { fontSize: 16, color: colors.textStrong }]}>
                  {profile?.sharedRoomsCount ?? 0}
                </Text>
                <Text style={[typography.bodySmall, { fontSize: 11, color: colors.textSecondary }]}>
                  Shared Chats
                </Text>
              </View>
            </View>

            {/* Recent Signed Alpha Calls */}
            {profile?.alphaCalls && profile.alphaCalls.length > 0 ? (
              <View style={{ gap: 8 }}>
                <Text style={[typography.label, { fontSize: 13, color: colors.textStrong }]}>
                  Recent Signed Calls
                </Text>
                {profile.alphaCalls.map((call) => (
                  <View
                    key={call.id}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      borderRadius: 12,
                      borderWidth: 1,
                      borderColor: colors.divider,
                      backgroundColor: colors.elevated,
                      paddingHorizontal: 12,
                      paddingVertical: 9,
                    }}
                  >
                    <View style={{ flex: 1, paddingRight: 8 }}>
                      <Text style={[typography.label, { fontSize: 13, color: colors.textStrong }]}>
                        ${call.symbol} · {call.direction.toUpperCase()}
                      </Text>
                      <Text style={[typography.bodySmall, { fontSize: 12, color: colors.textSecondary }]} numberOfLines={1}>
                        {call.thesis}
                      </Text>
                    </View>
                    <Text
                      style={[
                        typography.numericTabularMedium,
                        { fontSize: 13, color: call.currentRoiPct >= 0 ? colors.signalMint : colors.danger },
                      ]}
                    >
                      {call.currentRoiPct >= 0 ? '+' : ''}
                      {call.currentRoiPct.toFixed(1)}%
                    </Text>
                  </View>
                ))}
              </View>
            ) : null}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  )
}
