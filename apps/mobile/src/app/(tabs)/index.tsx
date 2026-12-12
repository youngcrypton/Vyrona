import Ionicons from '@expo/vector-icons/Ionicons'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useFocusEffect, useRouter } from 'expo-router'
import { useCallback, useMemo, useState } from 'react'
import {
  FlatList,
  Image,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native'
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context'

import { CreateRoomSheet } from '@/components/CreateRoomSheet'
import { DiscoverRoomsSheet } from '@/components/DiscoverRoomsSheet'
import { useVyronaAuth } from '@/features/auth/auth-context'
import { createGroupRoom, fetchRooms, openDmRoom, type RoomDTO } from '@/lib/api'
import { getRoomDraft } from '@/lib/drafts'
import {
  formatChatTimestamp,
  getRoomLastSeenIso,
  markRoomSeenNow,
  useVyronaTheme,
  type VyronaPalette,
} from '@/theme/vyrona-theme'

const VYRONA_LOGO_DARK = require('../../../assets/brand/vyrona-logo-dark.png')
const VYRONA_LOGO_LIGHT = require('../../../assets/brand/vyrona-logo-light.png')

type FolderTab = 'all' | 'channel' | 'group' | 'dm'

const SEEDED_CHANNEL_AVATARS: Record<string, string> = {
  'seeker-verified-alpha':
    'https://coin-images.coingecko.com/coins/images/70974/large/seeker-logo.jpg?1764922774',
  'solana-pulse':
    'https://coin-images.coingecko.com/coins/images/21629/large/solana.jpg?1696520989',
  'rwa-xstocks':
    'https://coin-images.coingecko.com/coins/images/102173743/large/nvidia-tokenized-bStocks-nvdab.png?1781196662',
}

function cleanRoomTitle(title: string): string {
  return title.replace(/^[\s#]+/, '').trim() || title
}

function roomAvatarInfo(room: RoomDTO, colors: VyronaPalette) {
  if (room.slug === 'solana-pulse') {
    return {
      bg: colors.mintSoft,
      border: colors.mintBorder,
      icon: 'pulse' as const,
      color: colors.signalMint,
      monogram: null,
    }
  }
  if (room.slug === 'rwa-xstocks') {
    return {
      bg: colors.tabActiveFill,
      border: colors.outgoingBubbleBorder,
      icon: 'briefcase-outline' as const,
      color: colors.primary,
      monogram: null,
    }
  }
  if (room.slug === 'seeker-verified-alpha') {
    return {
      bg: colors.mintSoft,
      border: colors.mintBorder,
      icon: 'shield-checkmark' as const,
      color: colors.signalMint,
      monogram: null,
    }
  }
  if (room.kind === 'dm') {
    const clean = room.title.replace(/^DM\s*·\s*/i, '').trim()
    return {
      bg: colors.tabActiveFill,
      border: colors.outgoingBubbleBorder,
      icon: null,
      color: colors.primary,
      monogram: clean.slice(0, 2).toUpperCase() || 'DM',
    }
  }
  const letters = room.title.replace(/^#/, '').trim().slice(0, 2).toUpperCase() || 'GR'
  return {
    bg: colors.elevated,
    border: colors.divider,
    icon: null,
    color: colors.textStrong,
    monogram: letters,
  }
}

export default function ChatsTabScreen() {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const queryClient = useQueryClient()
  const { isSigningIn, signInWithSiws, token, user } = useVyronaAuth()
  const { chrome, colors, isDay, toggleMode, typography } = useVyronaTheme()

  const [folder, setFolder] = useState<FolderTab>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [createOpen, setCreateOpen] = useState(false)
  const [discoverOpen, setDiscoverOpen] = useState(false)
  const [signInPromptOpen, setSignInPromptOpen] = useState(false)
  const [seenVersion, setSeenVersion] = useState(0)

  useFocusEffect(
    useCallback(() => {
      setSeenVersion((v) => v + 1)
    }, []),
  )

  const roomsQuery = useQuery({
    queryKey: ['rooms', token ?? 'anon'],
    queryFn: () => fetchRooms(token),
    refetchInterval: 12_000,
  })

  const allRooms = roomsQuery.data?.rooms ?? []

  const folderCounts = useMemo(() => {
    const counts = { all: allRooms.length, channel: 0, group: 0, dm: 0 }
    for (const r of allRooms) {
      if (r.kind === 'channel') counts.channel += 1
      else if (r.kind === 'group') counts.group += 1
      else if (r.kind === 'dm') counts.dm += 1
    }
    return counts
  }, [allRooms])

  const filteredRooms = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return allRooms.filter((room) => {
      if (folder !== 'all' && room.kind !== folder) return false
      if (q) {
        const hay = `${room.title} ${room.lastMessageBody ?? ''} ${room.description ?? ''}`.toLowerCase()
        return hay.includes(q)
      }
      return true
    })
  }, [allRooms, folder, searchQuery])

  function hasUnread(room: RoomDTO): boolean {
    void seenVersion
    if (!room.lastMessageAt) return false
    const lastSeen = getRoomLastSeenIso(room.id)
    if (!lastSeen) return Boolean(room.lastMessageBody)
    return new Date(room.lastMessageAt).getTime() > new Date(lastSeen).getTime()
  }

  function openRoom(room: RoomDTO) {
    markRoomSeenNow(room.id, room.lastMessageAt ?? new Date().toISOString())
    setSeenVersion((v) => v + 1)
    router.push(`/room/${room.id}`)
  }

  async function handleCreateGroup(payload: {
    kind: 'channel' | 'group'
    title: string
    description?: string
    isSgtGated: boolean
    visibility: 'public' | 'private'
    announcementsOnly: boolean
  }) {
    if (!token) throw new Error('Sign in required')
    const { room } = await createGroupRoom(token, payload)
    markRoomSeenNow(room.id)
    await queryClient.invalidateQueries({ queryKey: ['rooms'] })
    router.push(`/room/${room.id}`)
  }

  async function handleOpenDm(peerWallet: string) {
    if (!token) throw new Error('Sign in required')
    const { room } = await openDmRoom(token, peerWallet)
    markRoomSeenNow(room.id)
    await queryClient.invalidateQueries({ queryKey: ['rooms'] })
    router.push(`/room/${room.id}`)
  }

  async function handleQuickSignIn() {
    const ok = await signInWithSiws()
    if (ok) {
      setSignInPromptOpen(false)
      setCreateOpen(true)
    }
  }

  const fabBottomOffset =
    Math.max(insets.bottom, 0) +
    chrome.floatingBottomNavBottomInset +
    chrome.floatingBottomNavHeight +
    14

  const listBottomPadding = fabBottomOffset + chrome.composeFabSize + chrome.cameraQrFabSize + 24

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: colors.page }}>
      {/* Clean Vyrona Header */}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          paddingHorizontal: 16,
          paddingVertical: 10,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Image
            source={isDay ? VYRONA_LOGO_LIGHT : VYRONA_LOGO_DARK}
            style={{ width: 28, height: 28, borderRadius: 8 }}
            resizeMode="cover"
            accessibilityLabel="Vyrona"
          />
          <Text style={[typography.title, { color: colors.textStrong }]}>Vyrona</Text>
        </View>

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          {!user ? (
            <Pressable
              onPress={() => router.push('/auth')}
              style={({ pressed }) => ({
                borderRadius: 999,
                backgroundColor: pressed ? colors.primaryHover : colors.primary,
                paddingHorizontal: 14,
                paddingVertical: 6,
              })}
            >
              <Text style={[typography.label, { fontSize: 13, color: colors.onPrimary }]}>
                Sign In
              </Text>
            </Pressable>
          ) : user.hasSgt ? (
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
                paddingVertical: 4,
              }}
            >
              <Ionicons color={colors.signalMint} name="shield-checkmark" size={13} />
              <Text style={[typography.label, { fontSize: 12, color: colors.signalMint }]}>
                SGT ✓
              </Text>
            </View>
          ) : null}

          <Pressable
            onPress={() => setDiscoverOpen(true)}
            hitSlop={6}
            accessibilityLabel="Discover public communities or join via invite"
            style={({ pressed }) => ({
              width: 34,
              height: 34,
              borderRadius: 999,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: colors.surface,
              borderWidth: 1,
              borderColor: colors.divider,
              opacity: pressed ? 0.75 : 1,
            })}
          >
            <Ionicons color={colors.primary} name="compass-outline" size={18} />
          </Pressable>

          <Pressable
            onPress={toggleMode}
            hitSlop={6}
            accessibilityLabel={isDay ? 'Switch to Night theme' : 'Switch to Day theme'}
            style={({ pressed }) => ({
              width: 34,
              height: 34,
              borderRadius: 999,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: colors.surface,
              borderWidth: 1,
              borderColor: colors.divider,
              opacity: pressed ? 0.75 : 1,
            })}
          >
            <Ionicons
              color={colors.textSecondary}
              name={isDay ? 'moon-outline' : 'sunny-outline'}
              size={16}
            />
          </Pressable>
        </View>
      </View>

      {/* Scrollable Inbox with Scroll-Away Search Pill & Folder Strip */}
      <FlatList
        data={filteredRooms}
        keyExtractor={(item) => item.id}
        contentContainerStyle={{ paddingBottom: listBottomPadding }}
        refreshControl={
          <RefreshControl
            refreshing={roomsQuery.isRefetching}
            onRefresh={() => void roomsQuery.refetch()}
            tintColor={colors.primary}
          />
        }
        ListHeaderComponent={
          <View style={{ paddingTop: 2, paddingBottom: 6 }}>
            {/* Scroll-Away 40dp Search Pill */}
            <View
              style={{
                height: chrome.searchFieldHeight,
                marginHorizontal: chrome.searchFieldSideMargin,
                borderRadius: 999,
                backgroundColor: colors.searchFill,
                flexDirection: 'row',
                alignItems: 'center',
                paddingHorizontal: 14,
                gap: 8,
              }}
            >
              <Ionicons color={colors.textMuted} name="search" size={17} />
              <TextInput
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
                placeholder="Search chats or tokens"
                placeholderTextColor={colors.textMuted}
                value={searchQuery}
                onChangeText={setSearchQuery}
              />
              {searchQuery.length > 0 ? (
                <Pressable onPress={() => setSearchQuery('')} hitSlop={8}>
                  <Ionicons color={colors.textMuted} name="close-circle" size={17} />
                </Pressable>
              ) : null}
            </View>

            {/* Vyrona Folder Pill Strip (28dp selected pill + count badges) */}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{
                paddingHorizontal: 12,
                paddingTop: 10,
                paddingBottom: 6,
                gap: 6,
              }}
            >
              {(
                [
                  ['all', 'All', folderCounts.all],
                  ['channel', 'Channels', folderCounts.channel],
                  ['group', 'Groups', folderCounts.group],
                  ['dm', 'DMs', folderCounts.dm],
                ] as const
              ).map(([key, label, count]) => {
                const active = folder === key
                return (
                  <Pressable
                    key={key}
                    onPress={() => setFolder(key)}
                    style={{
                      height: chrome.folderTabSelectedPillHeight,
                      borderRadius: 999,
                      paddingHorizontal: 12,
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 6,
                      backgroundColor: active ? colors.tabActiveFill : 'transparent',
                    }}
                  >
                    <Text
                      style={[
                        typography.label,
                        {
                          fontSize: 13,
                          lineHeight: 17,
                          color: active ? colors.tabActiveLabel : colors.textSecondary,
                        },
                      ]}
                    >
                      {label}
                    </Text>
                    {count > 0 ? (
                      <View
                        style={{
                          minWidth: 18,
                          height: 18,
                          borderRadius: 999,
                          paddingHorizontal: 5,
                          alignItems: 'center',
                          justifyContent: 'center',
                          backgroundColor: active ? colors.primary : colors.elevated,
                        }}
                      >
                        <Text
                          style={[
                            typography.numericTabularMedium,
                            {
                              fontSize: 11,
                              color: active ? colors.onPrimary : colors.textSecondary,
                            },
                          ]}
                        >
                          {count}
                        </Text>
                      </View>
                    ) : null}
                  </Pressable>
                )
              })}
            </ScrollView>

            <View style={{ height: 1, backgroundColor: colors.divider }} />
          </View>
        }
        ItemSeparatorComponent={() => (
          <View
            style={{
              marginLeft: 76,
              height: 1,
              backgroundColor: colors.divider,
            }}
          />
        )}
        ListEmptyComponent={
          <View style={{ alignItems: 'center', paddingHorizontal: 28, paddingVertical: 56 }}>
            <Text style={[typography.bodyMedium, { color: colors.textStrong }]}>
              {roomsQuery.isLoading ? 'Loading conversations…' : 'No chats here yet'}
            </Text>
            <Text
              style={[
                typography.bodySmall,
                { marginTop: 6, textAlign: 'center', color: colors.textSecondary },
              ]}
            >
              {folder === 'group' || folder === 'dm'
                ? 'Tap the violet + button below to create a group or message a Solana wallet.'
                : 'Pull down to refresh live CoinGecko channels.'}
            </Text>
          </View>
        }
        renderItem={({ item }) => {
          void seenVersion
          const avatar = roomAvatarInfo(item, colors)
          const savedDraft = getRoomDraft(item.id).trim()
          const preview = item.lastMessageBody?.trim() || item.description || 'Tap to open chat'
          const timeLabel = formatChatTimestamp(item.lastMessageAt ?? item.createdAt)
          const unread = hasUnread(item)

          return (
            <Pressable
              onPress={() => openRoom(item)}
              style={({ pressed }) => ({
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
                paddingHorizontal: 16,
                paddingVertical: 11,
                backgroundColor: pressed ? colors.surface : colors.page,
              })}
            >
              <View
                style={{
                  width: 48,
                  height: 48,
                  borderRadius: 999,
                  overflow: 'hidden',
                  borderWidth: 1,
                  borderColor: avatar.border,
                  backgroundColor: avatar.bg,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {item.avatarUrl || (item.slug ? SEEDED_CHANNEL_AVATARS[item.slug] : null) ? (
                  <Image
                    source={{
                      uri: (item.avatarUrl || (item.slug ? SEEDED_CHANNEL_AVATARS[item.slug] : '')) as string,
                    }}
                    style={{ width: 48, height: 48 }}
                    resizeMode="cover"
                  />
                ) : avatar.icon ? (
                  <Ionicons color={avatar.color} name={avatar.icon} size={21} />
                ) : (
                  <Text style={[typography.label, { color: avatar.color }]}>
                    {avatar.monogram}
                  </Text>
                )}
              </View>

              <View style={{ flex: 1, gap: 2 }}>
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                  }}
                >
                  <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                    <Text
                      style={[
                        typography.bodyMedium,
                        {
                          fontWeight: '700',
                          fontSize: 16,
                          lineHeight: 20,
                          color: colors.textStrong,
                          flexShrink: 1,
                        },
                      ]}
                      numberOfLines={1}
                    >
                      {cleanRoomTitle(item.title)}
                    </Text>
                    {item.isSgtGated ? (
                      <Ionicons color={colors.signalMint} name="checkmark-circle" size={14} />
                    ) : null}
                  </View>
                  <Text
                    style={[
                      typography.numericTabular,
                      { fontSize: 12, color: colors.textMuted },
                    ]}
                  >
                    {timeLabel}
                  </Text>
                </View>

                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                  }}
                >
                  {savedDraft.length > 0 ? (
                    <Text
                      style={[
                        typography.bodySmall,
                        { flex: 1, color: colors.textSecondary },
                      ]}
                      numberOfLines={1}
                    >
                      <Text style={{ color: colors.danger, fontWeight: '500' }}>Draft: </Text>
                      {savedDraft}
                    </Text>
                  ) : (
                    <Text
                      style={[
                        typography.bodySmall,
                        { flex: 1, color: colors.textSecondary },
                      ]}
                      numberOfLines={1}
                    >
                      {preview}
                    </Text>
                  )}
                  {unread ? (
                    <View
                      style={{
                        minWidth: 20,
                        height: 20,
                        borderRadius: 999,
                        paddingHorizontal: 6,
                        backgroundColor: colors.primary,
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <Text
                        style={[
                          typography.numericTabularMedium,
                          { fontSize: 11, color: colors.onPrimary },
                        ]}
                      >
                        1
                      </Text>
                    </View>
                  ) : null}
                </View>
              </View>
            </Pressable>
          )
        }}
      />

      {/* Vyrona Dual Floating Action Stack (40dp Camera QR above 48dp Violet Compose FAB) */}
      <View
        pointerEvents="box-none"
        style={{
          position: 'absolute',
          right: 16,
          bottom: fabBottomOffset,
          alignItems: 'center',
          gap: 10,
        }}
      >
        <Pressable
          onPress={() => router.push('/scanner')}
          accessibilityLabel="Scan QR code or token address"
          style={({ pressed }) => ({
            width: chrome.cameraQrFabSize,
            height: chrome.cameraQrFabSize,
            borderRadius: 999,
            backgroundColor: colors.surface,
            borderWidth: 1,
            borderColor: colors.divider,
            alignItems: 'center',
            justifyContent: 'center',
            opacity: pressed ? 0.8 : 1,
            elevation: 4,
          })}
        >
          <Ionicons color={colors.textPrimary} name="qr-code-outline" size={19} />
        </Pressable>

        <Pressable
          onPress={() => {
            if (user) setCreateOpen(true)
            else setSignInPromptOpen(true)
          }}
          accessibilityLabel="Start a new group or direct message"
          style={({ pressed }) => ({
            width: chrome.composeFabSize,
            height: chrome.composeFabSize,
            borderRadius: 999,
            backgroundColor: pressed ? colors.primaryHover : colors.primary,
            alignItems: 'center',
            justifyContent: 'center',
            elevation: 5,
          })}
        >
          <Ionicons color={colors.onPrimary} name="add" size={26} />
        </Pressable>
      </View>

      {/* Friendly 1-Tap Sign In Prompt if User Taps Compose While Browsing Read-Only */}
      <Modal
        animationType="fade"
        transparent
        visible={signInPromptOpen}
        onRequestClose={() => setSignInPromptOpen(false)}
      >
        <Pressable
          onPress={() => setSignInPromptOpen(false)}
          style={{
            flex: 1,
            backgroundColor: 'rgba(0,0,0,0.65)',
            justifyContent: 'flex-end',
          }}
        >
          <Pressable
            onPress={() => {}}
            style={{
              backgroundColor: colors.surface,
              borderTopLeftRadius: 20,
              borderTopRightRadius: 20,
              borderTopWidth: 1,
              borderColor: colors.divider,
              padding: 20,
              gap: 14,
            }}
          >
            <Text style={[typography.title, { fontSize: 18, color: colors.textStrong }]}>
              Sign in to start a chat
            </Text>
            <Text style={[typography.bodySmall, { color: colors.textSecondary }]}>
              Connect your Solana wallet once to create groups, send direct messages, and post verified token calls.
            </Text>
            <Pressable
              disabled={isSigningIn}
              onPress={() => void handleQuickSignIn()}
              style={({ pressed }) => ({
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
            <Pressable
              onPress={() => setSignInPromptOpen(false)}
              style={{ height: 40, alignItems: 'center', justifyContent: 'center' }}
            >
              <Text style={[typography.label, { color: colors.textSecondary }]}>Not now</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>

      <CreateRoomSheet
        visible={createOpen}
        token={token}
        hasSgt={Boolean(user?.hasSgt)}
        onClose={() => setCreateOpen(false)}
        onCreateGroup={handleCreateGroup}
        onOpenDm={handleOpenDm}
      />

      <DiscoverRoomsSheet
        visible={discoverOpen}
        token={token}
        onClose={() => setDiscoverOpen(false)}
        onJoinedRoom={(room) => {
          void queryClient.invalidateQueries({ queryKey: ['rooms'] })
          openRoom(room)
        }}
        onRequireSignIn={() => {
          setDiscoverOpen(false)
          setSignInPromptOpen(true)
        }}
      />
    </SafeAreaView>
  )
}
