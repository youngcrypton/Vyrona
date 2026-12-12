import Ionicons from '@expo/vector-icons/Ionicons'
import { useState } from 'react'
import { Modal, Pressable, ScrollView, Text, TextInput, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import type { ScheduledMessageDTO } from '@/lib/api'
import { useVyronaTheme } from '@/theme/vyrona-theme'

function tomorrowNineAmIso(): string {
  const dt = new Date()
  dt.setDate(dt.getDate() + 1)
  dt.setHours(9, 0, 0, 0)
  return dt.toISOString()
}

function minutesFromNowIso(minutes: number): string {
  return new Date(Date.now() + minutes * 60 * 1000).toISOString()
}

function formatScheduledLabel(iso: string): string {
  const dt = new Date(iso)
  if (Number.isNaN(dt.getTime())) return iso
  return dt.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function ScheduleMessageSheet({
  visible,
  draftText,
  pendingScheduled,
  onClose,
  onSchedule,
  onCancelScheduled,
}: {
  visible: boolean
  draftText: string
  pendingScheduled: ScheduledMessageDTO[]
  onClose: () => void
  onSchedule: (scheduledForIso: string) => Promise<void>
  onCancelScheduled: (messageId: string) => Promise<void>
}) {
  const insets = useSafeAreaInsets()
  const { colors, typography } = useVyronaTheme()

  const [customMinutes, setCustomMinutes] = useState('15')
  const [busy, setBusy] = useState(false)
  const [cancellingId, setCancellingId] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const hasDraft = draftText.trim().length > 0

  async function submitIso(iso: string) {
    if (!hasDraft || busy) return
    setBusy(true)
    setErrorMsg(null)
    try {
      await onSchedule(iso)
      onClose()
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not schedule message')
    } finally {
      setBusy(false)
    }
  }

  async function submitCustom() {
    const mins = Math.floor(Number(customMinutes))
    if (!Number.isFinite(mins) || mins < 1 || mins > 43_200) {
      setErrorMsg('Enter between 1 and 43,200 minutes (up to 30 days).')
      return
    }
    await submitIso(minutesFromNowIso(mins))
  }

  async function handleCancel(messageId: string) {
    if (cancellingId) return
    setCancellingId(messageId)
    setErrorMsg(null)
    try {
      await onCancelScheduled(messageId)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not cancel scheduled message')
    } finally {
      setCancellingId(null)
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
          <ScrollView contentContainerStyle={{ gap: 14 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Ionicons color={colors.primary} name="time-outline" size={20} />
                <Text style={[typography.title, { fontSize: 18, color: colors.textStrong }]}>
                  Scheduled Messages
                </Text>
              </View>
              <Pressable onPress={onClose} style={{ padding: 4 }}>
                <Ionicons color={colors.textSecondary} name="close" size={22} />
              </Pressable>
            </View>

            {hasDraft ? (
              <View style={{ gap: 10 }}>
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
                  <Text style={[typography.label, { fontSize: 11, color: colors.primary }]}>
                    Message to schedule
                  </Text>
                  <Text style={[typography.bodySmall, { marginTop: 2, color: colors.textPrimary }]} numberOfLines={3}>
                    {draftText.trim()}
                  </Text>
                </View>

                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {(
                    [
                      ['In 10 min', () => minutesFromNowIso(10)],
                      ['In 1 hour', () => minutesFromNowIso(60)],
                      ['Tomorrow 9:00 AM', () => tomorrowNineAmIso()],
                    ] as const
                  ).map(([label, makeIso]) => (
                    <Pressable
                      key={label}
                      disabled={busy}
                      onPress={() => void submitIso(makeIso())}
                      style={({ pressed }) => ({
                        borderRadius: 999,
                        borderWidth: 1,
                        borderColor: colors.outgoingBubbleBorder,
                        backgroundColor: pressed ? colors.primary : colors.tabActiveFill,
                        paddingHorizontal: 14,
                        paddingVertical: 8,
                        opacity: busy ? 0.6 : 1,
                      })}
                    >
                      <Text style={[typography.label, { fontSize: 13, color: colors.primary }]}>
                        {label}
                      </Text>
                    </Pressable>
                  ))}
                </View>

                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <TextInput
                    keyboardType="number-pad"
                    style={[
                      typography.numericTabular,
                      {
                        flex: 1,
                        height: 42,
                        borderRadius: 12,
                        borderWidth: 1,
                        borderColor: colors.divider,
                        backgroundColor: colors.searchFill,
                        paddingHorizontal: 12,
                        fontSize: 14,
                        color: colors.textPrimary,
                      },
                    ]}
                    placeholder="Minutes from now (1 – 43200)"
                    placeholderTextColor={colors.textMuted}
                    value={customMinutes}
                    onChangeText={setCustomMinutes}
                  />
                  <Pressable
                    disabled={busy}
                    onPress={() => void submitCustom()}
                    style={({ pressed }) => ({
                      height: 42,
                      borderRadius: 999,
                      backgroundColor: pressed ? colors.primaryHover : colors.primary,
                      paddingHorizontal: 16,
                      alignItems: 'center',
                      justifyContent: 'center',
                      opacity: busy ? 0.65 : 1,
                    })}
                  >
                    <Text style={[typography.label, { fontSize: 13, color: colors.onPrimary }]}>
                      {busy ? 'Scheduling…' : 'Schedule'}
                    </Text>
                  </Pressable>
                </View>

                <Text style={[typography.bodySmall, { fontSize: 11, color: colors.textMuted }]}>
                  Delivered automatically by Vyrona worker every 2 minutes once due.
                </Text>
              </View>
            ) : (
              <Text style={[typography.bodySmall, { color: colors.textSecondary }]}>
                Type a message in the composer first, then tap Schedule Message (or long-press Send) to pick a delivery time.
              </Text>
            )}

            {errorMsg ? (
              <Text style={[typography.bodySmall, { color: colors.danger }]}>{errorMsg}</Text>
            ) : null}

            <View style={{ height: 1, backgroundColor: colors.divider }} />

            <View style={{ gap: 8 }}>
              <Text style={[typography.label, { fontSize: 13, color: colors.textStrong }]}>
                Pending in this chat ({pendingScheduled.length})
              </Text>
              {pendingScheduled.length === 0 ? (
                <Text style={[typography.bodySmall, { fontSize: 12, color: colors.textSecondary }]}>
                  No scheduled messages waiting in this room.
                </Text>
              ) : (
                pendingScheduled.map((item) => (
                  <View
                    key={item.id}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      borderRadius: 12,
                      borderWidth: 1,
                      borderColor: colors.divider,
                      backgroundColor: colors.elevated,
                      paddingHorizontal: 12,
                      paddingVertical: 10,
                    }}
                  >
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={[typography.bodySmall, { color: colors.textPrimary }]} numberOfLines={2}>
                        {item.body}
                      </Text>
                      <Text style={[typography.numericTabular, { fontSize: 11, color: colors.primary }]}>
                        {formatScheduledLabel(item.scheduledFor)}
                      </Text>
                    </View>
                    <Pressable
                      disabled={cancellingId === item.id}
                      onPress={() => void handleCancel(item.id)}
                      style={({ pressed }) => ({
                        borderRadius: 999,
                        backgroundColor: colors.dangerSoft,
                        paddingHorizontal: 10,
                        paddingVertical: 5,
                        opacity: pressed || cancellingId === item.id ? 0.65 : 1,
                      })}
                    >
                      <Text style={[typography.label, { fontSize: 11, color: colors.danger }]}>
                        Cancel
                      </Text>
                    </Pressable>
                  </View>
                ))
              )}
            </View>
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  )
}
