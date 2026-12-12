import Ionicons from '@expo/vector-icons/Ionicons'
import { useQuery } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { FlatList, Image, Modal, Pressable, Text, TextInput, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { fetchRooms, type MessageDTO, type RoomDTO } from '@/lib/api'
import { useVyronaTheme } from '@/theme/vyrona-theme'

export function ForwardMessageSheet({
  visible,
  token,
  sourceRoomId,
  message,
  hasSgt,
  onClose,
  onSelectTarget,
}: {
  visible: boolean
  token: string | null
  sourceRoomId: string
  message: MessageDTO | null
  hasSgt: boolean
  onClose: () => void
  onSelectTarget: (targetRoom: RoomDTO) => Promise<void>
}) {
  const insets = useSafeAreaInsets()
  const { colors, typography } = useVyronaTheme()

  const [query, setQuery] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const roomsQuery = useQuery({
    queryKey: ['rooms', token ?? 'anon'],
    queryFn: () => fetchRooms(token),
    enabled: visible,
  })

  const filteredRooms = useMemo(() => {
    const q = query.trim().toLowerCase()
    const list = roomsQuery.data?.rooms ?? []
    return list.filter((room) => {
      if (q && !room.title.toLowerCase().includes(q)) return false
      return true
    })
  }, [query, roomsQuery.data?.rooms])

  async function handlePick(room: RoomDTO) {
    if (busyId) return
    if (room.isSgtGated && !hasSgt) {
      setErrorMsg('Verified Seeker Genesis Token required to forward into this room.')
      return
    }
    setBusyId(room.id)
    setErrorMsg(null)
    try {
      await onSelectTarget(room)
      setQuery('')
      onClose()
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not forward message')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <Modal animationType="slide" transparent visible={visible} onRequestClose={onClose}>
      <Pressable
        onPress={onClose}
        style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.65)' }}
      >
        <Pressable
          onPress={() => {}}
          style={{
            maxHeight: '80%',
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
              <Ionicons color={colors.primary} name="arrow-redo-outline" size={20} />
              <Text style={[typography.title, { fontSize: 18, color: colors.textStrong }]}>
                Forward Message
              </Text>
            </View>
            <Pressable onPress={onClose} style={{ padding: 4 }}>
              <Ionicons color={colors.textSecondary} name="close" size={22} />
            </Pressable>
          </View>

          {message ? (
            <View
              style={{
                borderRadius: 12,
                borderLeftWidth: 2,
                borderLeftColor: colors.primary,
                backgroundColor: colors.elevated,
                paddingHorizontal: 10,
                paddingVertical: 8,
              }}
            >
              <Text style={[typography.bodySmall, { color: colors.textPrimary }]} numberOfLines={2}>
                {message.body}
              </Text>
            </View>
          ) : null}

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
              placeholder="Search chats or channels…"
              placeholderTextColor={colors.textMuted}
              value={query}
              onChangeText={setQuery}
            />
          </View>

          {errorMsg ? (
            <Text style={[typography.bodySmall, { color: colors.danger }]}>{errorMsg}</Text>
          ) : null}

          <FlatList
            data={filteredRooms}
            keyExtractor={(item) => item.id}
            style={{ maxHeight: 320 }}
            ItemSeparatorComponent={() => (
              <View style={{ marginLeft: 52, height: 1, backgroundColor: colors.divider }} />
            )}
            renderItem={({ item }) => {
              const locked = Boolean(item.isSgtGated && !hasSgt)
              const sendingHere = busyId === item.id
              const monogram = item.title.replace(/^[#@]/, '').trim().slice(0, 2).toUpperCase() || 'CH'
              return (
                <Pressable
                  disabled={Boolean(busyId) || locked}
                  onPress={() => void handlePick(item)}
                  style={({ pressed }) => ({
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 12,
                    paddingVertical: 10,
                    opacity: locked ? 0.5 : pressed ? 0.75 : 1,
                  })}
                >
                  <View
                    style={{
                      width: 40,
                      height: 40,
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
                      <Image
                        source={{ uri: item.avatarUrl }}
                        style={{ width: 40, height: 40 }}
                        resizeMode="cover"
                      />
                    ) : (
                      <Text
                        style={[
                          typography.label,
                          { fontSize: 13, color: item.isSgtGated ? colors.signalMint : colors.primary },
                        ]}
                      >
                        {monogram}
                      </Text>
                    )}
                  </View>

                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                      <Text style={[typography.bodyMedium, { color: colors.textStrong }]} numberOfLines={1}>
                        {item.title}
                      </Text>
                      {item.isSgtGated ? (
                        <Ionicons color={colors.signalMint} name="shield-checkmark" size={13} />
                      ) : null}
                      {item.id === sourceRoomId ? (
                        <Text style={[typography.bodySmall, { fontSize: 11, color: colors.textMuted }]}>
                          (This chat)
                        </Text>
                      ) : null}
                    </View>
                    <Text style={[typography.bodySmall, { fontSize: 12, color: colors.textSecondary }]}>
                      {locked
                        ? 'Seeker Genesis Token required'
                        : item.kind === 'channel'
                          ? 'Channel'
                          : item.kind === 'dm'
                            ? 'Direct message'
                            : 'Group'}
                    </Text>
                  </View>

                  <Ionicons
                    color={sendingHere ? colors.signalMint : colors.primary}
                    name={sendingHere ? 'checkmark-circle' : 'send-outline'}
                    size={18}
                  />
                </Pressable>
              )
            }}
          />
        </Pressable>
      </Pressable>
    </Modal>
  )
}
