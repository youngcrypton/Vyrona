import Ionicons from '@expo/vector-icons/Ionicons'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { FlatList, Image, Modal, Pressable, Text, TextInput, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import {
  discoverPublicRooms,
  joinPublicRoom,
  joinRoomByInviteCode,
  type RoomDTO,
} from '@/lib/api'
import { useVyronaTheme } from '@/theme/vyrona-theme'

function extractInviteCode(input: string): string {
  const trimmed = input.trim()
  const match = trimmed.match(/\/join\/([a-zA-Z0-9_-]+)/i)
  if (match?.[1]) return match[1]
  return trimmed.replace(/[^a-zA-Z0-9_-]/g, '')
}

export function DiscoverRoomsSheet({
  visible,
  token,
  onClose,
  onJoinedRoom,
  onRequireSignIn,
}: {
  visible: boolean
  token: string | null
  onClose: () => void
  onJoinedRoom: (room: RoomDTO) => void
  onRequireSignIn: () => void
}) {
  const insets = useSafeAreaInsets()
  const { colors, typography } = useVyronaTheme()

  const [kindFilter, setKindFilter] = useState<'all' | 'channel' | 'group'>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [inviteInput, setInviteInput] = useState('')
  const [joiningId, setJoiningId] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const discoverQuery = useQuery({
    queryKey: ['rooms-discover', kindFilter, searchQuery.trim(), token ?? 'anon'],
    queryFn: () => discoverPublicRooms({ q: searchQuery, kind: kindFilter, token }),
    enabled: visible,
  })

  async function handleJoinByCode() {
    const code = extractInviteCode(inviteInput)
    if (!code) {
      setErrorMsg('Paste an invite link or 12-character invite code.')
      return
    }
    if (!token) {
      onRequireSignIn()
      return
    }
    setJoiningId('invite')
    setErrorMsg(null)
    try {
      const res = await joinRoomByInviteCode(token, code)
      setInviteInput('')
      onJoinedRoom(res.room)
      onClose()
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Invalid or expired invite code')
    } finally {
      setJoiningId(null)
    }
  }

  async function handleJoinPublic(room: RoomDTO) {
    if (room.isJoined) {
      onJoinedRoom(room)
      onClose()
      return
    }
    if (!token) {
      if (room.kind === 'channel') {
        onJoinedRoom(room)
        onClose()
        return
      }
      onRequireSignIn()
      return
    }
    setJoiningId(room.id)
    setErrorMsg(null)
    try {
      const res = await joinPublicRoom(token, room.id)
      onJoinedRoom(res.room)
      onClose()
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not join room')
    } finally {
      setJoiningId(null)
    }
  }

  const rooms = discoverQuery.data?.rooms ?? []

  return (
    <Modal animationType="slide" transparent visible={visible} onRequestClose={onClose}>
      <Pressable
        onPress={onClose}
        style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.65)' }}
      >
        <Pressable
          onPress={() => {}}
          style={{
            maxHeight: '88%',
            borderTopLeftRadius: 24,
            borderTopRightRadius: 24,
            borderTopWidth: 1,
            borderColor: colors.divider,
            backgroundColor: colors.surface,
            paddingTop: 18,
            paddingHorizontal: 16,
            paddingBottom: Math.max(insets.bottom, 16) + 8,
            gap: 12,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Ionicons color={colors.primary} name="compass-outline" size={21} />
              <Text style={[typography.title, { fontSize: 18, color: colors.textStrong }]}>
                Discover Communities
              </Text>
            </View>
            <Pressable onPress={onClose} style={{ padding: 4 }}>
              <Ionicons color={colors.textSecondary} name="close" size={22} />
            </Pressable>
          </View>

          {/* Join Private / Public Room via Invite Link or Code */}
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View
              style={{
                flex: 1,
                height: 40,
                borderRadius: 999,
                borderWidth: 1,
                borderColor: colors.divider,
                backgroundColor: colors.searchFill,
                flexDirection: 'row',
                alignItems: 'center',
                paddingHorizontal: 12,
                gap: 6,
              }}
            >
              <Ionicons color={colors.signalMint} name="link-outline" size={16} />
              <TextInput
                autoCapitalize="none"
                autoCorrect={false}
                style={[typography.body, { flex: 1, fontSize: 13, color: colors.textPrimary, paddingVertical: 0 }]}
                placeholder="Paste invite link or code…"
                placeholderTextColor={colors.textMuted}
                value={inviteInput}
                onChangeText={setInviteInput}
              />
            </View>
            <Pressable
              disabled={joiningId === 'invite'}
              onPress={() => void handleJoinByCode()}
              style={({ pressed }) => ({
                height: 40,
                borderRadius: 999,
                backgroundColor: pressed ? colors.primaryHover : colors.primary,
                paddingHorizontal: 16,
                alignItems: 'center',
                justifyContent: 'center',
                opacity: joiningId === 'invite' ? 0.65 : 1,
              })}
            >
              <Text style={[typography.label, { fontSize: 13, color: colors.onPrimary }]}>
                Join
              </Text>
            </Pressable>
          </View>

          {/* Search Public Directory */}
          <View
            style={{
              height: 40,
              borderRadius: 999,
              backgroundColor: colors.searchFill,
              flexDirection: 'row',
              alignItems: 'center',
              paddingHorizontal: 12,
              gap: 8,
            }}
          >
            <Ionicons color={colors.textMuted} name="search" size={16} />
            <TextInput
              style={[typography.body, { flex: 1, fontSize: 14, color: colors.textPrimary, paddingVertical: 0 }]}
              placeholder="Search public channels & groups…"
              placeholderTextColor={colors.textMuted}
              value={searchQuery}
              onChangeText={setSearchQuery}
            />
          </View>

          {/* Filter Pills */}
          <View style={{ flexDirection: 'row', gap: 6 }}>
            {(
              [
                ['all', 'All'],
                ['channel', 'Channels'],
                ['group', 'Groups'],
              ] as const
            ).map(([key, label]) => {
              const active = kindFilter === key
              return (
                <Pressable
                  key={key}
                  onPress={() => setKindFilter(key)}
                  style={{
                    height: 28,
                    borderRadius: 999,
                    paddingHorizontal: 12,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: active ? colors.primary : colors.elevated,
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

          {errorMsg ? (
            <Text style={[typography.bodySmall, { color: colors.danger }]}>{errorMsg}</Text>
          ) : null}

          <FlatList
            data={rooms}
            keyExtractor={(item) => item.id}
            style={{ maxHeight: 340 }}
            ItemSeparatorComponent={() => (
              <View style={{ marginLeft: 56, height: 1, backgroundColor: colors.divider }} />
            )}
            ListEmptyComponent={
              <Text style={[typography.bodySmall, { textAlign: 'center', paddingVertical: 28, color: colors.textSecondary }]}>
                {discoverQuery.isLoading ? 'Loading public communities…' : 'No matching public rooms found.'}
              </Text>
            }
            renderItem={({ item }) => {
              const monogram = item.title.replace(/^[#@]/, '').trim().slice(0, 2).toUpperCase() || 'VY'
              const busy = joiningId === item.id
              return (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 }}>
                  <View
                    style={{
                      width: 44,
                      height: 44,
                      borderRadius: 999,
                      overflow: 'hidden',
                      borderWidth: 1,
                      borderColor: item.isSgtGated ? colors.mintBorder : colors.divider,
                      backgroundColor: item.isSgtGated ? colors.mintSoft : colors.tabActiveFill,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {item.avatarUrl ? (
                      <Image source={{ uri: item.avatarUrl }} style={{ width: 44, height: 44 }} resizeMode="cover" />
                    ) : (
                      <Text
                        style={[
                          typography.label,
                          { color: item.isSgtGated ? colors.signalMint : colors.primary },
                        ]}
                      >
                        {monogram}
                      </Text>
                    )}
                  </View>

                  <View style={{ flex: 1, gap: 2 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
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
                        {item.title.replace(/^[\s#]+/, '').trim() || item.title}
                      </Text>
                      {item.isSgtGated ? (
                        <Ionicons color={colors.signalMint} name="shield-checkmark" size={13} />
                      ) : null}
                    </View>
                    <Text style={[typography.bodySmall, { fontSize: 12, color: colors.textSecondary }]} numberOfLines={1}>
                      {item.description || (item.kind === 'channel' ? 'Public channel' : 'Public group')}
                    </Text>
                    <Text style={[typography.numericTabular, { fontSize: 11, color: colors.textMuted }]}>
                      {item.kind === 'channel' ? 'Channel' : 'Group'} · {item.memberCount ?? 1}{' '}
                      {(item.memberCount ?? 1) === 1 ? 'member' : 'members'}
                    </Text>
                  </View>

                  <Pressable
                    disabled={busy}
                    onPress={() => void handleJoinPublic(item)}
                    style={({ pressed }) => ({
                      borderRadius: 999,
                      borderWidth: item.isJoined ? 1 : 0,
                      borderColor: colors.divider,
                      backgroundColor: item.isJoined
                        ? colors.elevated
                        : pressed
                          ? colors.primaryHover
                          : colors.primary,
                      paddingHorizontal: 14,
                      paddingVertical: 7,
                      opacity: busy ? 0.65 : 1,
                    })}
                  >
                    <Text
                      style={[
                        typography.label,
                        { fontSize: 12, color: item.isJoined ? colors.textStrong : colors.onPrimary },
                      ]}
                    >
                      {busy ? '…' : item.isJoined ? 'Open' : 'Join'}
                    </Text>
                  </Pressable>
                </View>
              )
            }}
          />
        </Pressable>
      </Pressable>
    </Modal>
  )
}
