import Ionicons from '@expo/vector-icons/Ionicons'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import * as Linking from 'expo-linking'
import { useRouter } from 'expo-router'
import { useState } from 'react'
import {
  Image,
  Modal,
  Pressable,
  ScrollView,
  Share,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { TokenAvatar } from '@/components/TokenAvatar'
import { ENV } from '@/config/env'
import { formatDurationClock, formatFileSize } from '@/features/media/native-media'
import {
  createRoomTopic,
  deleteRoomTopic,
  fetchRoomMembers,
  fetchRoomSharedItems,
  moderateRoomMember,
  rotateRoomInviteCode,
  updateRoomSettings,
  type RoomDTO,
  type RoomMemberDTO,
  type RoomTopicDTO,
} from '@/lib/api'
import { useVyronaTheme } from '@/theme/vyrona-theme'

const TOPIC_COLORS = ['#9945FF', '#14F195', '#3B82F6', '#F59E0B', '#EC4899']

export function RoomInfoSheet({
  visible,
  room,
  topics,
  token,
  myWallet,
  onClose,
  onOpenEditRoom,
  onOpenBots,
  onSelectUser,
}: {
  visible: boolean
  room: RoomDTO | undefined
  topics: RoomTopicDTO[]
  token: string | null
  myWallet: string | null
  onClose: () => void
  onOpenEditRoom: () => void
  onOpenBots: () => void
  onSelectUser: (wallet: string) => void
}) {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const queryClient = useQueryClient()
  const { colors, typography } = useVyronaTheme()

  const [tab, setTab] = useState<'overview' | 'members' | 'shared'>('overview')
  const [sharedTab, setSharedTab] = useState<'media' | 'files' | 'links' | 'cards'>('media')
  const [busyAction, setBusyAction] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null)
  const [newTopicTitle, setNewTopicTitle] = useState('')
  const [newTopicColor, setNewTopicColor] = useState(TOPIC_COLORS[0])
  const [expandedMember, setExpandedMember] = useState<string | null>(null)

  const roomId = room?.id ?? ''
  const isOwner = Boolean(room && myWallet && (room.createdBy === myWallet || room.myRole === 'owner'))
  const isAdmin = Boolean(room?.canEdit || isOwner || room?.myRole === 'mod')

  const membersQuery = useQuery({
    queryKey: ['room-members', roomId, token ?? 'anon'],
    queryFn: () => fetchRoomMembers(roomId, token),
    enabled: Boolean(visible && roomId && tab === 'members'),
  })

  const sharedQuery = useQuery({
    queryKey: ['room-shared', roomId, token ?? 'anon'],
    queryFn: () => fetchRoomSharedItems(roomId, token),
    enabled: Boolean(visible && roomId && tab === 'shared'),
  })

  if (!room) return null

  const cleanTitle = room.title.replace(/^[\s#]+/, '').trim() || room.title
  const inviteUrl = room.inviteCode ? `${ENV.appIdentityUri}/join/${room.inviteCode}` : null
  const monogram = cleanTitle.replace(/^[#@]/, '').trim().slice(0, 2).toUpperCase() || 'VY'

  function flashNotice(text: string) {
    setNoticeMsg(text)
    setTimeout(() => setNoticeMsg((c) => (c === text ? null : c)), 2500)
  }

  async function handleShareInvite() {
    if (!inviteUrl || !room) return
    try {
      await Share.share({
        message: `Join ${cleanTitle} on Vyrona: ${inviteUrl}`,
      })
    } catch {
      // dismissed
    }
  }

  async function handleRotateInvite() {
    if (!token || busyAction) return
    setBusyAction(true)
    setErrorMsg(null)
    try {
      await rotateRoomInviteCode(token, roomId)
      await queryClient.invalidateQueries({ queryKey: ['room-messages', roomId] })
      await queryClient.invalidateQueries({ queryKey: ['rooms'] })
      flashNotice('Invite link rotated (old link revoked)')
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not rotate invite link')
    } finally {
      setBusyAction(false)
    }
  }

  async function handleQuickToggle(payload: { visibility?: 'public' | 'private'; announcementsOnly?: boolean }) {
    if (!token || busyAction) return
    setBusyAction(true)
    setErrorMsg(null)
    try {
      await updateRoomSettings(token, roomId, payload)
      await queryClient.invalidateQueries({ queryKey: ['room-messages', roomId] })
      await queryClient.invalidateQueries({ queryKey: ['rooms'] })
      flashNotice('Room settings updated')
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not update setting')
    } finally {
      setBusyAction(false)
    }
  }

  async function handleCreateTopic() {
    if (!token || !newTopicTitle.trim() || busyAction) return
    setBusyAction(true)
    setErrorMsg(null)
    try {
      await createRoomTopic(token, roomId, { title: newTopicTitle.trim(), color: newTopicColor })
      setNewTopicTitle('')
      await queryClient.invalidateQueries({ queryKey: ['room-messages', roomId] })
      flashNotice('Topic created')
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not create topic')
    } finally {
      setBusyAction(false)
    }
  }

  async function handleDeleteTopic(topicId: string) {
    if (!token || busyAction) return
    setBusyAction(true)
    try {
      await deleteRoomTopic(token, roomId, topicId)
      await queryClient.invalidateQueries({ queryKey: ['room-messages', roomId] })
    } finally {
      setBusyAction(false)
    }
  }

  async function handleModerate(
    member: RoomMemberDTO,
    payload: Parameters<typeof moderateRoomMember>[3],
    label: string,
  ) {
    if (!token || busyAction) return
    setBusyAction(true)
    setErrorMsg(null)
    try {
      await moderateRoomMember(token, roomId, member.walletAddress, payload)
      await queryClient.invalidateQueries({ queryKey: ['room-members', roomId] })
      flashNotice(label)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Moderation action failed')
    } finally {
      setBusyAction(false)
    }
  }

  const members = membersQuery.data?.members ?? []
  const shared = sharedQuery.data

  return (
    <Modal animationType="slide" transparent visible={visible} onRequestClose={onClose}>
      <Pressable
        onPress={onClose}
        style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.65)' }}
      >
        <Pressable
          onPress={() => {}}
          style={{
            maxHeight: '90%',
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
          {/* Header */}
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
              <View
                style={{
                  width: 42,
                  height: 42,
                  borderRadius: 999,
                  overflow: 'hidden',
                  borderWidth: 1,
                  borderColor: room.isSgtGated ? colors.mintBorder : colors.outgoingBubbleBorder,
                  backgroundColor: room.isSgtGated ? colors.mintSoft : colors.tabActiveFill,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {room.avatarUrl ? (
                  <Image source={{ uri: room.avatarUrl }} style={{ width: 42, height: 42 }} resizeMode="cover" />
                ) : (
                  <Text style={[typography.label, { color: room.isSgtGated ? colors.signalMint : colors.primary }]}>
                    {monogram}
                  </Text>
                )}
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[typography.title, { fontSize: 17, color: colors.textStrong }]} numberOfLines={1}>
                  {cleanTitle}
                </Text>
                <Text style={[typography.bodySmall, { fontSize: 12, color: colors.textSecondary }]}>
                  {room.visibility === 'private' ? 'Private' : 'Public'}{' '}
                  {room.kind === 'channel' ? 'channel' : room.kind === 'dm' ? 'DM' : 'group'}
                  {room.announcementsOnly ? ' · Announcements only' : ''}
                </Text>
              </View>
            </View>
            <Pressable onPress={onClose} style={{ padding: 4 }}>
              <Ionicons color={colors.textSecondary} name="close" size={22} />
            </Pressable>
          </View>

          {/* Segmented Tabs: Overview | Members | Shared */}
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
                ['overview', 'Overview'],
                ['members', 'Members'],
                ['shared', 'Shared'],
              ] as const
            ).map(([key, label]) => {
              const active = tab === key
              return (
                <Pressable
                  key={key}
                  onPress={() => setTab(key)}
                  style={{
                    flex: 1,
                    alignItems: 'center',
                    borderRadius: 999,
                    paddingVertical: 7,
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

          {errorMsg ? (
            <Text style={[typography.bodySmall, { color: colors.danger }]}>{errorMsg}</Text>
          ) : null}
          {noticeMsg ? (
            <Text style={[typography.label, { fontSize: 12, color: colors.signalMint }]}>{noticeMsg}</Text>
          ) : null}

          <ScrollView style={{ maxHeight: 430 }} contentContainerStyle={{ gap: 12, paddingBottom: 8 }}>
            {tab === 'overview' ? (
              <>
                {room.description ? (
                  <Text style={[typography.bodySmall, { color: colors.textPrimary }]}>
                    {room.description}
                  </Text>
                ) : null}

                {/* Invite Link Box (Channels & Groups) */}
                {room.kind !== 'dm' && inviteUrl ? (
                  <View
                    style={{
                      borderRadius: 14,
                      borderWidth: 1,
                      borderColor: colors.divider,
                      backgroundColor: colors.elevated,
                      padding: 12,
                      gap: 8,
                    }}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Ionicons color={colors.signalMint} name="link-outline" size={16} />
                      <Text style={[typography.label, { fontSize: 13, color: colors.textStrong }]}>
                        Invite Link
                      </Text>
                    </View>
                    <Text
                      style={[typography.numericTabular, { fontSize: 12, color: colors.primary }]}
                      selectable
                      numberOfLines={1}
                    >
                      {inviteUrl}
                    </Text>
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      <Pressable
                        onPress={() => void handleShareInvite()}
                        style={({ pressed }) => ({
                          flex: 1,
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: 6,
                          height: 36,
                          borderRadius: 999,
                          backgroundColor: pressed ? colors.primaryHover : colors.primary,
                        })}
                      >
                        <Ionicons color={colors.onPrimary} name="share-outline" size={15} />
                        <Text style={[typography.label, { fontSize: 12, color: colors.onPrimary }]}>
                          Share Invite
                        </Text>
                      </Pressable>
                      {isAdmin ? (
                        <Pressable
                          disabled={busyAction}
                          onPress={() => void handleRotateInvite()}
                          style={({ pressed }) => ({
                            flexDirection: 'row',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: 5,
                            height: 36,
                            borderRadius: 999,
                            borderWidth: 1,
                            borderColor: colors.divider,
                            backgroundColor: colors.surface,
                            paddingHorizontal: 14,
                            opacity: pressed || busyAction ? 0.7 : 1,
                          })}
                        >
                          <Ionicons color={colors.textSecondary} name="refresh-outline" size={14} />
                          <Text style={[typography.label, { fontSize: 12, color: colors.textStrong }]}>
                            Revoke
                          </Text>
                        </Pressable>
                      ) : null}
                    </View>
                  </View>
                ) : null}

                {/* Admin Controls (Visibility, Announcements-Only, Edit Room) */}
                {isAdmin && room.kind !== 'dm' ? (
                  <View
                    style={{
                      borderRadius: 14,
                      borderWidth: 1,
                      borderColor: colors.divider,
                      backgroundColor: colors.elevated,
                      padding: 12,
                      gap: 10,
                    }}
                  >
                    <Text style={[typography.label, { fontSize: 13, color: colors.primary }]}>
                      Admin Controls
                    </Text>

                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                      <View style={{ flex: 1, paddingRight: 8 }}>
                        <Text style={[typography.label, { fontSize: 13, color: colors.textStrong }]}>
                          Private Room (Invite-Only)
                        </Text>
                        <Text style={[typography.bodySmall, { fontSize: 11, color: colors.textSecondary }]}>
                          Hidden from public Discover directory
                        </Text>
                      </View>
                      <Switch
                        disabled={busyAction}
                        trackColor={{ false: colors.divider, true: colors.tabActiveFill }}
                        thumbColor={room.visibility === 'private' ? colors.primary : colors.textMuted}
                        value={room.visibility === 'private'}
                        onValueChange={(v) => void handleQuickToggle({ visibility: v ? 'private' : 'public' })}
                      />
                    </View>

                    <View style={{ height: 1, backgroundColor: colors.divider }} />

                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                      <View style={{ flex: 1, paddingRight: 8 }}>
                        <Text style={[typography.label, { fontSize: 13, color: colors.textStrong }]}>
                          Announcements Only
                        </Text>
                        <Text style={[typography.bodySmall, { fontSize: 11, color: colors.textSecondary }]}>
                          Only owners and admins can post messages
                        </Text>
                      </View>
                      <Switch
                        disabled={busyAction}
                        trackColor={{ false: colors.divider, true: colors.mintSoft }}
                        thumbColor={room.announcementsOnly ? colors.signalMint : colors.textMuted}
                        value={Boolean(room.announcementsOnly)}
                        onValueChange={(v) => void handleQuickToggle({ announcementsOnly: v })}
                      />
                    </View>

                    <Pressable
                      onPress={() => {
                        onClose()
                        onOpenEditRoom()
                      }}
                      style={({ pressed }) => ({
                        marginTop: 2,
                        height: 38,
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
                      <Ionicons color={colors.primary} name="create-outline" size={16} />
                      <Text style={[typography.label, { fontSize: 13, color: colors.textStrong }]}>
                        Edit Name, Description &amp; Photo
                      </Text>
                    </Pressable>

                    <Pressable
                      onPress={() => {
                        onClose()
                        onOpenBots()
                      }}
                      style={({ pressed }) => ({
                        height: 38,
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
                      <Ionicons color={colors.signalMint} name="hardware-chip-outline" size={16} />
                      <Text style={[typography.label, { fontSize: 13, color: colors.textStrong }]}>
                        Manage Room Bots &amp; Commands
                      </Text>
                    </Pressable>
                  </View>
                ) : null}

                {/* Topics Management (Admin Create/Remove) */}
                {room.kind !== 'dm' ? (
                  <View
                    style={{
                      borderRadius: 14,
                      borderWidth: 1,
                      borderColor: colors.divider,
                      backgroundColor: colors.elevated,
                      padding: 12,
                      gap: 10,
                    }}
                  >
                    <Text style={[typography.label, { fontSize: 13, color: colors.textStrong }]}>
                      Discussion Topics ({topics.length})
                    </Text>

                    {topics.length > 0 ? (
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                        {topics.map((t) => (
                          <View
                            key={t.id}
                            style={{
                              flexDirection: 'row',
                              alignItems: 'center',
                              gap: 6,
                              borderRadius: 999,
                              borderWidth: 1,
                              borderColor: colors.divider,
                              backgroundColor: colors.surface,
                              paddingHorizontal: 10,
                              paddingVertical: 5,
                            }}
                          >
                            <View style={{ width: 8, height: 8, borderRadius: 999, backgroundColor: t.color }} />
                            <Text style={[typography.label, { fontSize: 12, color: colors.textPrimary }]}>
                              {t.title}
                            </Text>
                            {isAdmin ? (
                              <Pressable onPress={() => void handleDeleteTopic(t.id)} hitSlop={6}>
                                <Ionicons color={colors.textMuted} name="close-circle" size={14} />
                              </Pressable>
                            ) : null}
                          </View>
                        ))}
                      </View>
                    ) : (
                      <Text style={[typography.bodySmall, { fontSize: 12, color: colors.textSecondary }]}>
                        No discussion topics yet.
                      </Text>
                    )}

                    {isAdmin ? (
                      <View style={{ gap: 8 }}>
                        <View style={{ flexDirection: 'row', gap: 6 }}>
                          {TOPIC_COLORS.map((hex) => (
                            <Pressable
                              key={hex}
                              onPress={() => setNewTopicColor(hex)}
                              style={{
                                width: 22,
                                height: 22,
                                borderRadius: 999,
                                backgroundColor: hex,
                                borderWidth: newTopicColor === hex ? 2 : 0,
                                borderColor: colors.textStrong,
                              }}
                            />
                          ))}
                        </View>
                        <View style={{ flexDirection: 'row', gap: 8 }}>
                          <TextInput
                            maxLength={36}
                            style={[
                              typography.body,
                              {
                                flex: 1,
                                height: 38,
                                borderRadius: 10,
                                borderWidth: 1,
                                borderColor: colors.divider,
                                backgroundColor: colors.surface,
                                paddingHorizontal: 10,
                                fontSize: 13,
                                color: colors.textPrimary,
                              },
                            ]}
                            placeholder="New topic (e.g. Alpha, News)…"
                            placeholderTextColor={colors.textMuted}
                            value={newTopicTitle}
                            onChangeText={setNewTopicTitle}
                          />
                          <Pressable
                            disabled={busyAction || newTopicTitle.trim().length < 2}
                            onPress={() => void handleCreateTopic()}
                            style={{
                              height: 38,
                              borderRadius: 999,
                              backgroundColor: colors.primary,
                              paddingHorizontal: 14,
                              alignItems: 'center',
                              justifyContent: 'center',
                              opacity: newTopicTitle.trim().length < 2 ? 0.5 : 1,
                            }}
                          >
                            <Text style={[typography.label, { fontSize: 12, color: colors.onPrimary }]}>
                              Add
                            </Text>
                          </Pressable>
                        </View>
                      </View>
                    ) : null}
                  </View>
                ) : null}
              </>
            ) : null}

            {tab === 'members' ? (
              <View style={{ gap: 8 }}>
                {membersQuery.isLoading ? (
                  <Text style={[typography.bodySmall, { color: colors.textSecondary }]}>Loading members…</Text>
                ) : members.length === 0 ? (
                  <Text style={[typography.bodySmall, { color: colors.textSecondary }]}>No members listed yet.</Text>
                ) : (
                  members.map((m) => {
                    const label =
                      m.displayName ??
                      m.skrDomain ??
                      `${m.walletAddress.slice(0, 5)}…${m.walletAddress.slice(-4)}`
                    const isSelf = m.walletAddress === myWallet
                    const isTargetOwner = m.role === 'owner' || room.createdBy === m.walletAddress
                    const canMod = isAdmin && !isSelf && !isTargetOwner && room.kind !== 'dm'
                    const isMuted = Boolean(m.mutedUntil && Date.parse(m.mutedUntil) > Date.now())
                    const expanded = expandedMember === m.walletAddress

                    return (
                      <View
                        key={m.walletAddress}
                        style={{
                          borderRadius: 12,
                          borderWidth: 1,
                          borderColor: colors.divider,
                          backgroundColor: colors.elevated,
                          padding: 10,
                          gap: 8,
                        }}
                      >
                        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                          <Pressable
                            onPress={() => {
                              onClose()
                              onSelectUser(m.walletAddress)
                            }}
                            style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}
                          >
                            <View
                              style={{
                                width: 36,
                                height: 36,
                                borderRadius: 999,
                                overflow: 'hidden',
                                backgroundColor: colors.tabActiveFill,
                                alignItems: 'center',
                                justifyContent: 'center',
                              }}
                            >
                              {m.avatarUrl ? (
                                <Image source={{ uri: m.avatarUrl }} style={{ width: 36, height: 36 }} resizeMode="cover" />
                              ) : (
                                <Text style={[typography.label, { fontSize: 12, color: colors.primary }]}>
                                  {label.slice(0, 2).toUpperCase()}
                                </Text>
                              )}
                            </View>
                            <View style={{ flex: 1 }}>
                              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                                <Text style={[typography.label, { fontSize: 13, color: colors.textStrong }]} numberOfLines={1}>
                                  {label}
                                </Text>
                                {m.hasSgt ? (
                                  <Ionicons color={colors.signalMint} name="shield-checkmark" size={13} />
                                ) : null}
                              </View>
                              <Text style={[typography.bodySmall, { fontSize: 11, color: colors.textSecondary }]}>
                                {m.role.toUpperCase()}
                                {m.isBanned ? ' · BANNED' : isMuted ? ' · MUTED' : ''}
                                {!m.permissions.canPost ? ' · Read-only' : ''}
                              </Text>
                            </View>
                          </Pressable>

                          {canMod ? (
                            <Pressable
                              onPress={() => setExpandedMember(expanded ? null : m.walletAddress)}
                              style={{
                                borderRadius: 999,
                                backgroundColor: colors.surface,
                                borderWidth: 1,
                                borderColor: colors.divider,
                                paddingHorizontal: 10,
                                paddingVertical: 5,
                              }}
                            >
                              <Text style={[typography.label, { fontSize: 11, color: colors.primary }]}>
                                {expanded ? 'Done' : 'Manage'}
                              </Text>
                            </Pressable>
                          ) : null}
                        </View>

                        {expanded && canMod ? (
                          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingTop: 4 }}>
                            {isOwner ? (
                              <Pressable
                                onPress={() =>
                                  void handleModerate(
                                    m,
                                    { role: m.role === 'mod' ? 'member' : 'mod' },
                                    m.role === 'mod' ? 'Demoted to member' : 'Promoted to Admin',
                                  )
                                }
                                style={{
                                  borderRadius: 999,
                                  backgroundColor: colors.tabActiveFill,
                                  paddingHorizontal: 10,
                                  paddingVertical: 5,
                                }}
                              >
                                <Text style={[typography.label, { fontSize: 11, color: colors.primary }]}>
                                  {m.role === 'mod' ? 'Demote Admin' : 'Make Admin'}
                                </Text>
                              </Pressable>
                            ) : null}

                            {isOwner ? (
                              <Pressable
                                onPress={() =>
                                  void handleModerate(
                                    m,
                                    { permissions: { canPost: !m.permissions.canPost } },
                                    m.permissions.canPost ? 'Restricted posting' : 'Restored posting',
                                  )
                                }
                                style={{
                                  borderRadius: 999,
                                  backgroundColor: colors.surface,
                                  borderWidth: 1,
                                  borderColor: colors.divider,
                                  paddingHorizontal: 10,
                                  paddingVertical: 5,
                                }}
                              >
                                <Text style={[typography.label, { fontSize: 11, color: colors.textPrimary }]}>
                                  {m.permissions.canPost ? 'Restrict Post' : 'Allow Post'}
                                </Text>
                              </Pressable>
                            ) : null}

                            <Pressable
                              onPress={() =>
                                void handleModerate(
                                  m,
                                  { muteMinutes: isMuted ? 0 : 60 },
                                  isMuted ? 'Unmuted' : 'Muted for 1 hour',
                                )
                              }
                              style={{
                                borderRadius: 999,
                                backgroundColor: colors.surface,
                                borderWidth: 1,
                                borderColor: colors.divider,
                                paddingHorizontal: 10,
                                paddingVertical: 5,
                              }}
                            >
                              <Text style={[typography.label, { fontSize: 11, color: colors.warning }]}>
                                {isMuted ? 'Unmute' : 'Mute 1h'}
                              </Text>
                            </Pressable>

                            <Pressable
                              onPress={() => void handleModerate(m, { remove: true }, 'Member kicked')}
                              style={{
                                borderRadius: 999,
                                backgroundColor: colors.dangerSoft,
                                paddingHorizontal: 10,
                                paddingVertical: 5,
                              }}
                            >
                              <Text style={[typography.label, { fontSize: 11, color: colors.danger }]}>
                                Kick
                              </Text>
                            </Pressable>

                            <Pressable
                              onPress={() =>
                                void handleModerate(
                                  m,
                                  { isBanned: !m.isBanned },
                                  m.isBanned ? 'Member unbanned' : 'Member banned',
                                )
                              }
                              style={{
                                borderRadius: 999,
                                backgroundColor: colors.dangerSoft,
                                paddingHorizontal: 10,
                                paddingVertical: 5,
                              }}
                            >
                              <Text style={[typography.label, { fontSize: 11, color: colors.danger }]}>
                                {m.isBanned ? 'Unban' : 'Ban'}
                              </Text>
                            </Pressable>
                          </View>
                        ) : null}
                      </View>
                    )
                  })
                )}
              </View>
            ) : null}

            {tab === 'shared' ? (
              <View style={{ gap: 10 }}>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                  {(
                    [
                      ['media', `Media (${shared?.media.length ?? 0})`],
                      ['files', `Files (${shared?.files?.length ?? 0})`],
                      ['links', `Links (${shared?.links.length ?? 0})`],
                      ['cards', `Cards (${shared?.cards.length ?? 0})`],
                    ] as const
                  ).map(([key, label]) => {
                    const active = sharedTab === key
                    return (
                      <Pressable
                        key={key}
                        onPress={() => setSharedTab(key)}
                        style={{
                          height: 28,
                          borderRadius: 999,
                          paddingHorizontal: 12,
                          alignItems: 'center',
                          justifyContent: 'center',
                          backgroundColor: active ? colors.tabActiveFill : colors.elevated,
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
                </ScrollView>

                {sharedQuery.isLoading ? (
                  <Text style={[typography.bodySmall, { color: colors.textSecondary }]}>Loading shared items…</Text>
                ) : sharedTab === 'media' ? (
                  (shared?.media.length ?? 0) === 0 ? (
                    <Text style={[typography.bodySmall, { color: colors.textSecondary }]}>
                      No photos shared in this chat yet.
                    </Text>
                  ) : (
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                      {shared!.media.map((m) => (
                        <View
                          key={m.messageId}
                          style={{
                            width: '31%',
                            aspectRatio: 1,
                            borderRadius: 12,
                            overflow: 'hidden',
                            borderWidth: 1,
                            borderColor: colors.divider,
                            backgroundColor: colors.elevated,
                          }}
                        >
                          <Image source={{ uri: m.url }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
                        </View>
                      ))}
                    </View>
                  )
                ) : sharedTab === 'files' ? (
                  (shared?.files?.length ?? 0) === 0 ? (
                    <Text style={[typography.bodySmall, { color: colors.textSecondary }]}>
                      No voice notes or files shared in this chat yet.
                    </Text>
                  ) : (
                    shared!.files!.map((f) => (
                      <Pressable
                        key={f.messageId}
                        onPress={() => {
                          if (f.signedUrl && f.signedUrl.startsWith('https://')) {
                            void Linking.openURL(f.signedUrl)
                          }
                        }}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 10,
                          borderRadius: 12,
                          borderWidth: 1,
                          borderColor: colors.divider,
                          backgroundColor: colors.elevated,
                          padding: 10,
                        }}
                      >
                        <View
                          style={{
                            width: 34,
                            height: 34,
                            borderRadius: 10,
                            backgroundColor: colors.tabActiveFill,
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          <Ionicons
                            color={colors.primary}
                            name={f.kind === 'voice' ? 'mic-outline' : 'document-text-outline'}
                            size={17}
                          />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={[typography.label, { fontSize: 13, color: colors.textStrong }]} numberOfLines={1}>
                            {f.kind === 'voice' ? 'Voice message' : f.fileName}
                          </Text>
                          <Text style={[typography.numericTabular, { fontSize: 11, color: colors.textSecondary }]}>
                            {f.kind === 'voice' && f.durationMs
                              ? `${formatDurationClock(f.durationMs)} · ${formatFileSize(f.sizeBytes)}`
                              : formatFileSize(f.sizeBytes)}
                          </Text>
                        </View>
                        <Ionicons color={colors.textMuted} name="open-outline" size={14} />
                      </Pressable>
                    ))
                  )
                ) : sharedTab === 'links' ? (
                  (shared?.links.length ?? 0) === 0 ? (
                    <Text style={[typography.bodySmall, { color: colors.textSecondary }]}>
                      No HTTPS links shared in this chat yet.
                    </Text>
                  ) : (
                    shared!.links.map((l, idx) => (
                      <Pressable
                        key={`${l.messageId}-${idx}`}
                        onPress={() => void Linking.openURL(l.url)}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 10,
                          borderRadius: 12,
                          borderWidth: 1,
                          borderColor: colors.divider,
                          backgroundColor: colors.elevated,
                          padding: 10,
                        }}
                      >
                        <Ionicons color={colors.primary} name="link-outline" size={16} />
                        <Text style={[typography.bodySmall, { flex: 1, color: colors.primary }]} numberOfLines={1}>
                          {l.url}
                        </Text>
                        <Ionicons color={colors.textMuted} name="open-outline" size={14} />
                      </Pressable>
                    ))
                  )
                ) : (shared?.cards.length ?? 0) === 0 ? (
                  <Text style={[typography.bodySmall, { color: colors.textSecondary }]}>
                    No Token or Alpha cards shared in this chat yet.
                  </Text>
                ) : (
                  shared!.cards.map((card, idx) => (
                    <Pressable
                      key={`${card.messageId}-${idx}`}
                      onPress={() => {
                        onClose()
                        router.push({
                          pathname: '/token/[id]',
                          params: { id: card.id, type: card.assetType === 'rwa' ? 'rwa' : 'solana_token' },
                        })
                      }}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 10,
                        borderRadius: 12,
                        borderWidth: 1,
                        borderColor: colors.divider,
                        backgroundColor: colors.elevated,
                        padding: 10,
                      }}
                    >
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                        <TokenAvatar imageUrl={card.imageUrl} symbol={card.symbol} size={34} />
                        <View style={{ flex: 1 }}>
                          <Text style={[typography.label, { fontSize: 13, color: colors.textStrong }]} numberOfLines={1}>
                            ${card.symbol} · {card.name}
                          </Text>
                          <Text style={[typography.bodySmall, { fontSize: 11, color: colors.textSecondary }]}>
                            {card.kind === 'alpha_call' ? 'Signed Alpha Call' : 'Live Token Card'}
                          </Text>
                        </View>
                      </View>
                      {card.priceUsd !== null ? (
                        <Text style={[typography.numericTabularMedium, { fontSize: 12, color: colors.textStrong }]}>
                          ${card.priceUsd.toFixed(card.priceUsd < 1 ? 5 : 2)}
                        </Text>
                      ) : null}
                    </Pressable>
                  ))
                )}
              </View>
            ) : null}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  )
}
