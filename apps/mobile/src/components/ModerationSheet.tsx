import Ionicons from '@expo/vector-icons/Ionicons'
import { useState } from 'react'
import { Modal, Pressable, Text, TextInput, View } from 'react-native'

import { useVyronaTheme } from '@/theme/vyrona-theme'

const REPORT_REASONS = ['Spam / Bot', 'Scam / Phishing', 'NSFW / Abusive', 'Impersonation'] as const

export function ModerationSheet({
  visible,
  targetWallet,
  targetLabel,
  targetMessageId,
  onClose,
  onReport,
  onBlock,
}: {
  visible: boolean
  targetWallet: string | null
  targetLabel: string
  targetMessageId: string | null
  onClose: () => void
  onReport: (reason: string) => Promise<void>
  onBlock: () => Promise<void>
}) {
  const { colors, typography } = useVyronaTheme()
  const [selectedReason, setSelectedReason] = useState<string>(REPORT_REASONS[0])
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [statusMsg, setStatusMsg] = useState<string | null>(null)

  async function handleReport() {
    setBusy(true)
    setStatusMsg(null)
    try {
      const fullReason = note.trim() ? `${selectedReason}: ${note.trim()}` : selectedReason
      await onReport(fullReason)
      setNote('')
      setStatusMsg('Report submitted. Thank you.')
      setTimeout(() => {
        setStatusMsg(null)
        onClose()
      }, 900)
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Report failed')
    } finally {
      setBusy(false)
    }
  }

  async function handleBlock() {
    setBusy(true)
    setStatusMsg(null)
    try {
      await onBlock()
      onClose()
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Block failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal animationType="slide" transparent visible={visible} onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.65)' }}>
        <View
          style={{
            borderTopLeftRadius: 24,
            borderTopRightRadius: 24,
            borderTopWidth: 1,
            borderColor: colors.divider,
            backgroundColor: colors.surface,
            padding: 20,
            gap: 16,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Ionicons color={colors.danger} name="flag-outline" size={20} />
              <Text style={[typography.title, { fontSize: 18, color: colors.textStrong }]}>
                Report or Block
              </Text>
            </View>
            <Pressable onPress={onClose} style={{ padding: 4 }}>
              <Ionicons color={colors.textSecondary} name="close" size={22} />
            </Pressable>
          </View>

          <Text style={[typography.bodySmall, { color: colors.textSecondary }]}>
            User: <Text style={{ fontWeight: '600', color: colors.textStrong }}>{targetLabel}</Text>
          </Text>

          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {REPORT_REASONS.map((reason) => {
              const active = selectedReason === reason
              return (
                <Pressable
                  key={reason}
                  onPress={() => setSelectedReason(reason)}
                  style={{
                    borderRadius: 999,
                    borderWidth: 1,
                    borderColor: active ? colors.primary : colors.divider,
                    backgroundColor: active ? colors.tabActiveFill : colors.elevated,
                    paddingHorizontal: 12,
                    paddingVertical: 6,
                  }}
                >
                  <Text
                    style={[
                      typography.label,
                      {
                        fontSize: 12,
                        color: active ? colors.primary : colors.textPrimary,
                      },
                    ]}
                  >
                    {reason}
                  </Text>
                </Pressable>
              )
            })}
          </View>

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
            placeholder="Optional details..."
            placeholderTextColor={colors.textMuted}
            value={note}
            onChangeText={setNote}
          />

          {statusMsg ? (
            <Text style={[typography.bodySmall, { color: colors.signalMint }]}>{statusMsg}</Text>
          ) : null}

          <View style={{ gap: 10 }}>
            {targetMessageId || targetWallet ? (
              <Pressable
                disabled={busy}
                onPress={() => void handleReport()}
                style={({ pressed }) => ({
                  height: 46,
                  borderRadius: 999,
                  borderWidth: 1,
                  borderColor: colors.divider,
                  backgroundColor: colors.elevated,
                  alignItems: 'center',
                  justifyContent: 'center',
                  opacity: pressed || busy ? 0.75 : 1,
                })}
              >
                <Text style={[typography.label, { color: colors.textStrong }]}>
                  {busy ? 'Submitting…' : 'Submit Report'}
                </Text>
              </Pressable>
            ) : null}

            {targetWallet ? (
              <Pressable
                disabled={busy}
                onPress={() => void handleBlock()}
                style={({ pressed }) => ({
                  height: 46,
                  borderRadius: 999,
                  borderWidth: 1,
                  borderColor: colors.dangerBorder,
                  backgroundColor: colors.dangerSoft,
                  alignItems: 'center',
                  justifyContent: 'center',
                  opacity: pressed || busy ? 0.75 : 1,
                })}
              >
                <Text style={[typography.label, { color: colors.danger }]}>
                  Block User &amp; Hide Their Messages
                </Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      </View>
    </Modal>
  )
}
