import Ionicons from '@expo/vector-icons/Ionicons'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import {
  ActivityIndicator,
  Image,
  Modal,
  Pressable,
  ScrollView,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { searchUsers, type SearchUserDTO } from '@/lib/api'
import { useVyronaTheme } from '@/theme/vyrona-theme'

const SOLANA_BASE58_REGEX = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/

function shortWallet(addr: string): string {
  return `${addr.slice(0, 5)}…${addr.slice(-4)}`
}

export function CreateRoomSheet({
  visible,
  token,
  hasSgt,
  onClose,
  onCreateGroup,
  onOpenDm,
}: {
  visible: boolean
  token: string | null
  hasSgt: boolean
  onClose: () => void
  onCreateGroup: (payload: {
    kind: 'channel' | 'group'
    title: string
    description?: string
    isSgtGated: boolean
    visibility: 'public' | 'private'
    announcementsOnly: boolean
  }) => Promise<void>
  onOpenDm: (peerWallet: string) => Promise<void>
}) {
  const insets = useSafeAreaInsets()
  const { colors, typography } = useVyronaTheme()
  const [mode, setMode] = useState<'channel' | 'group' | 'dm'>('channel')
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [visibility, setVisibility] = useState<'public' | 'private'>('public')
  const [announcementsOnly, setAnnouncementsOnly] = useState(false)
  const [isSgtGated, setIsSgtGated] = useState(false)
  const [peerQuery, setPeerQuery] = useState('')
  const [debouncedPeerQuery, setDebouncedPeerQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const [openingWallet, setOpeningWallet] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedPeerQuery(peerQuery.trim())
    }, 240)
    return () => clearTimeout(t)
  }, [peerQuery])

  useEffect(() => {
    if (!visible) {
      setErrorMsg(null)
      setOpeningWallet(null)
    }
  }, [visible])

  const trimmedPeerQuery = peerQuery.trim()
  const isDirectWalletInput = SOLANA_BASE58_REGEX.test(trimmedPeerQuery)

  const userSearchQuery = useQuery({
    queryKey: ['users-search', debouncedPeerQuery, token ?? 'anon'],
    queryFn: () => searchUsers(token!, debouncedPeerQuery),
    enabled: Boolean(visible && mode === 'dm' && token && debouncedPeerQuery.length >= 2),
    staleTime: 15_000,
  })

  const matchedUsers = userSearchQuery.data?.users ?? []

  async function handleOpenDmForWallet(walletAddress: string) {
    if (busy) return
    setBusy(true)
    setOpeningWallet(walletAddress)
    setErrorMsg(null)
    try {
      await onOpenDm(walletAddress)
      setPeerQuery('')
      setDebouncedPeerQuery('')
      onClose()
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not open direct message')
    } finally {
      setBusy(false)
      setOpeningWallet(null)
    }
  }

  async function handleSubmit() {
    setBusy(true)
    setErrorMsg(null)
    try {
      if (mode === 'channel' || mode === 'group') {
        const cleanTitle = title.replace(/^[\s#]+/, '').trim()
        await onCreateGroup({
          kind: mode,
          title: cleanTitle,
          description: description.trim() || undefined,
          isSgtGated,
          visibility,
          announcementsOnly: mode === 'channel' ? announcementsOnly : false,
        })
        setTitle('')
        setDescription('')
        setVisibility('public')
        setAnnouncementsOnly(false)
        setIsSgtGated(false)
        onClose()
      } else {
        if (isDirectWalletInput) {
          await onOpenDm(trimmedPeerQuery)
          setPeerQuery('')
          setDebouncedPeerQuery('')
          onClose()
        } else if (matchedUsers.length === 1) {
          await onOpenDm(matchedUsers[0].walletAddress)
          setPeerQuery('')
          setDebouncedPeerQuery('')
          onClose()
        } else {
          setErrorMsg('Tap a matching user above or paste a valid Solana wallet address.')
        }
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not create conversation')
    } finally {
      setBusy(false)
    }
  }

  function renderUserCard(u: SearchUserDTO) {
    const primaryLabel = u.displayName?.trim() || u.skrDomain?.trim() || shortWallet(u.walletAddress)
    const secondaryLabel = u.skrDomain
      ? `${u.skrDomain} · ${shortWallet(u.walletAddress)}`
      : shortWallet(u.walletAddress)
    const initials = primaryLabel.slice(0, 2).toUpperCase()
    const isOpeningThis = openingWallet === u.walletAddress

    return (
      <Pressable
        key={u.walletAddress}
        disabled={busy}
        onPress={() => void handleOpenDmForWallet(u.walletAddress)}
        style={({ pressed }) => ({
          flexDirection: 'row',
          alignItems: 'center',
          gap: 11,
          borderRadius: 14,
          borderWidth: 1,
          borderColor: colors.divider,
          backgroundColor: pressed ? colors.tabActiveFill : colors.elevated,
          paddingHorizontal: 12,
          paddingVertical: 10,
          opacity: busy && !isOpeningThis ? 0.6 : 1,
        })}
      >
        <View
          style={{
            width: 40,
            height: 40,
            borderRadius: 999,
            overflow: 'hidden',
            borderWidth: 1,
            borderColor: u.hasSgt ? colors.mintBorder : colors.outgoingBubbleBorder,
            backgroundColor: u.hasSgt ? colors.mintSoft : colors.tabActiveFill,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {u.avatarUrl ? (
            <Image
              source={{ uri: u.avatarUrl }}
              style={{ width: 40, height: 40 }}
              resizeMode="cover"
            />
          ) : (
            <Text
              style={[
                typography.label,
                { fontSize: 13, color: u.hasSgt ? colors.signalMint : colors.primary },
              ]}
            >
              {initials}
            </Text>
          )}
        </View>

        <View style={{ flex: 1, gap: 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
            <Text
              style={[
                typography.bodyMedium,
                { fontWeight: '700', fontSize: 15, color: colors.textStrong, flexShrink: 1 },
              ]}
              numberOfLines={1}
            >
              {primaryLabel}
            </Text>
            {u.hasSgt ? (
              <Ionicons color={colors.signalMint} name="shield-checkmark" size={14} />
            ) : null}
          </View>
          <Text
            style={[typography.numericTabular, { fontSize: 12, color: colors.textSecondary }]}
            numberOfLines={1}
          >
            {secondaryLabel}
          </Text>
        </View>

        {isOpeningThis ? (
          <ActivityIndicator color={colors.primary} size="small" />
        ) : (
          <Ionicons color={colors.primary} name="chatbubble-ellipses-outline" size={18} />
        )}
      </Pressable>
    )
  }

  return (
    <Modal animationType="slide" transparent visible={visible} onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.65)' }}>
        <View
          style={{
            maxHeight: '88%',
            borderTopLeftRadius: 24,
            borderTopRightRadius: 24,
            borderTopWidth: 1,
            borderColor: colors.divider,
            backgroundColor: colors.surface,
            padding: 20,
            paddingBottom: Math.max(insets.bottom, 16) + 8,
            gap: 16,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text style={[typography.title, { fontSize: 18, color: colors.textStrong }]}>
              New Conversation
            </Text>
            <Pressable onPress={onClose} style={{ padding: 4 }}>
              <Ionicons color={colors.textSecondary} name="close" size={22} />
            </Pressable>
          </View>

          <View
            style={{
              flexDirection: 'row',
              borderRadius: 999,
              borderWidth: 1,
              borderColor: colors.divider,
              backgroundColor: colors.elevated,
              padding: 4,
            }}
          >
            {(
              [
                ['channel', 'Channel'],
                ['group', 'Group'],
                ['dm', 'Direct Message'],
              ] as const
            ).map(([key, label]) => {
              const active = mode === key
              return (
                <Pressable
                  key={key}
                  onPress={() => {
                    setMode(key)
                    setErrorMsg(null)
                  }}
                  style={{
                    flex: 1,
                    alignItems: 'center',
                    borderRadius: 999,
                    paddingVertical: 8,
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

          {mode === 'channel' || mode === 'group' ? (
            <View style={{ gap: 10 }}>
              <TextInput
                style={[
                  typography.body,
                  {
                    borderRadius: 12,
                    borderWidth: 1,
                    borderColor: colors.divider,
                    backgroundColor: colors.searchFill,
                    paddingHorizontal: 14,
                    paddingVertical: 10,
                    fontSize: 14,
                    color: colors.textPrimary,
                  },
                ]}
                placeholder={
                  mode === 'channel'
                    ? 'Channel name (e.g. Solana Alpha)'
                    : 'Group name (e.g. Solana DeFi Watch)'
                }
                placeholderTextColor={colors.textMuted}
                value={title}
                onChangeText={setTitle}
              />
              <TextInput
                style={[
                  typography.body,
                  {
                    borderRadius: 12,
                    borderWidth: 1,
                    borderColor: colors.divider,
                    backgroundColor: colors.searchFill,
                    paddingHorizontal: 14,
                    paddingVertical: 10,
                    fontSize: 14,
                    color: colors.textPrimary,
                  },
                ]}
                placeholder="Short description (optional)"
                placeholderTextColor={colors.textMuted}
                value={description}
                onChangeText={setDescription}
              />

              {/* Public vs Private Segmented Switch */}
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
                    ['public', 'Public (Discoverable)'],
                    ['private', 'Private (Invite-Only)'],
                  ] as const
                ).map(([key, label]) => {
                  const active = visibility === key
                  return (
                    <Pressable
                      key={key}
                      onPress={() => setVisibility(key)}
                      style={{
                        flex: 1,
                        alignItems: 'center',
                        borderRadius: 999,
                        paddingVertical: 7,
                        backgroundColor: active ? colors.tabActiveFill : 'transparent',
                      }}
                    >
                      <Text
                        style={[
                          typography.label,
                          { fontSize: 12, color: active ? colors.primary : colors.textSecondary },
                        ]}
                      >
                        {label}
                      </Text>
                    </Pressable>
                  )
                })}
              </View>

              {mode === 'channel' ? (
                <View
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
                  <View style={{ flex: 1, paddingRight: 10 }}>
                    <Text style={[typography.label, { fontSize: 13, color: colors.textStrong }]}>
                      Announcements Only
                    </Text>
                    <Text style={[typography.bodySmall, { fontSize: 11, color: colors.textSecondary }]}>
                      Only channel admins can post broadcasts
                    </Text>
                  </View>
                  <Switch
                    trackColor={{ false: colors.divider, true: colors.tabActiveFill }}
                    thumbColor={announcementsOnly ? colors.primary : colors.textMuted}
                    value={announcementsOnly}
                    onValueChange={setAnnouncementsOnly}
                  />
                </View>
              ) : null}

              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: colors.divider,
                  backgroundColor: colors.elevated,
                  paddingHorizontal: 12,
                  paddingVertical: 10,
                }}
              >
                <View style={{ flex: 1, paddingRight: 10 }}>
                  <Text style={[typography.label, { fontSize: 13, color: colors.textStrong }]}>
                    Seeker Genesis Token Gate
                  </Text>
                  <Text style={[typography.bodySmall, { fontSize: 11, color: colors.textSecondary }]}>
                    {hasSgt
                      ? 'Only verified Seeker humans can post'
                      : 'Requires a verified Seeker Genesis Token on your wallet'}
                  </Text>
                </View>
                <Switch
                  disabled={!hasSgt}
                  trackColor={{ false: colors.divider, true: colors.mintSoft }}
                  thumbColor={isSgtGated ? colors.signalMint : colors.textMuted}
                  value={isSgtGated}
                  onValueChange={setIsSgtGated}
                />
              </View>
            </View>
          ) : (
            <View style={{ gap: 10 }}>
              <Text style={[typography.bodySmall, { color: colors.textSecondary }]}>
                Find someone by display name, .skr domain, or Solana wallet address:
              </Text>
              <View
                style={{
                  height: 44,
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: colors.divider,
                  backgroundColor: colors.searchFill,
                  flexDirection: 'row',
                  alignItems: 'center',
                  paddingHorizontal: 12,
                  gap: 8,
                }}
              >
                <Ionicons color={colors.textMuted} name="search-outline" size={17} />
                <TextInput
                  autoCapitalize="none"
                  autoCorrect={false}
                  style={[
                    typography.body,
                    {
                      flex: 1,
                      fontSize: 14,
                      color: colors.textPrimary,
                      paddingVertical: 0,
                    },
                  ]}
                  placeholder="Search display name, .skr, or paste wallet"
                  placeholderTextColor={colors.textMuted}
                  value={peerQuery}
                  onChangeText={(text) => {
                    setPeerQuery(text)
                    if (errorMsg) setErrorMsg(null)
                  }}
                />
                {peerQuery.length > 0 ? (
                  <Pressable
                    onPress={() => {
                      setPeerQuery('')
                      setDebouncedPeerQuery('')
                    }}
                    hitSlop={8}
                  >
                    <Ionicons color={colors.textMuted} name="close-circle" size={17} />
                  </Pressable>
                ) : null}
              </View>

              {debouncedPeerQuery.length >= 2 ? (
                <View style={{ gap: 6 }}>
                  {userSearchQuery.isFetching && matchedUsers.length === 0 ? (
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 8,
                        paddingVertical: 14,
                      }}
                    >
                      <ActivityIndicator color={colors.primary} size="small" />
                      <Text style={[typography.bodySmall, { color: colors.textSecondary }]}>
                        Searching Vyrona users…
                      </Text>
                    </View>
                  ) : matchedUsers.length > 0 ? (
                    <ScrollView
                      style={{ maxHeight: 210 }}
                      contentContainerStyle={{ gap: 8 }}
                      keyboardShouldPersistTaps="handled"
                    >
                      {matchedUsers.map(renderUserCard)}
                    </ScrollView>
                  ) : !isDirectWalletInput ? (
                    <Text
                      style={[
                        typography.bodySmall,
                        { textAlign: 'center', paddingVertical: 10, color: colors.textSecondary },
                      ]}
                    >
                      No users found for &ldquo;{debouncedPeerQuery}&rdquo;. You can also paste any
                      Solana wallet address directly.
                    </Text>
                  ) : (
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 8,
                        borderRadius: 12,
                        borderWidth: 1,
                        borderColor: colors.mintBorder,
                        backgroundColor: colors.mintSoft,
                        paddingHorizontal: 12,
                        paddingVertical: 9,
                      }}
                    >
                      <Ionicons color={colors.signalMint} name="wallet-outline" size={16} />
                      <Text style={[typography.bodySmall, { flex: 1, color: colors.textPrimary }]}>
                        Valid Solana address ready: {shortWallet(trimmedPeerQuery)}
                      </Text>
                    </View>
                  )}
                </View>
              ) : null}
            </View>
          )}

          {errorMsg ? (
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 8,
                borderRadius: 12,
                borderWidth: 1,
                borderColor: colors.danger,
                backgroundColor: colors.dangerSoft,
                paddingHorizontal: 12,
                paddingVertical: 8,
              }}
            >
              <Ionicons color={colors.danger} name="alert-circle-outline" size={16} />
              <Text style={[typography.bodySmall, { flex: 1, color: colors.danger }]}>
                {errorMsg}
              </Text>
            </View>
          ) : null}

          <Pressable
            disabled={busy || (mode === 'dm' && !isDirectWalletInput && matchedUsers.length !== 1)}
            onPress={() => void handleSubmit()}
            style={({ pressed }) => ({
              height: 48,
              borderRadius: 999,
              backgroundColor:
                mode === 'dm' && !isDirectWalletInput && matchedUsers.length !== 1
                  ? colors.elevated
                  : pressed
                    ? colors.primaryHover
                    : colors.primary,
              alignItems: 'center',
              justifyContent: 'center',
              opacity: busy ? 0.65 : 1,
            })}
          >
            <Text
              style={[
                typography.label,
                {
                  fontSize: 15,
                  color:
                    mode === 'dm' && !isDirectWalletInput && matchedUsers.length !== 1
                      ? colors.textSecondary
                      : colors.onPrimary,
                },
              ]}
            >
              {busy
                ? mode === 'dm'
                  ? 'Opening…'
                  : 'Creating…'
                : mode === 'channel'
                  ? 'Create Channel'
                  : mode === 'group'
                    ? 'Create Group Room'
                    : isDirectWalletInput
                      ? 'Open Direct Message'
                      : matchedUsers.length === 1
                        ? `Message ${matchedUsers[0].displayName || matchedUsers[0].skrDomain || shortWallet(matchedUsers[0].walletAddress)}`
                        : 'Select User or Paste Wallet'}
            </Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  )
}
