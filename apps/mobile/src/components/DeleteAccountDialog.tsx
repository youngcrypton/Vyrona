import Ionicons from '@expo/vector-icons/Ionicons'
import { useState } from 'react'
import { Modal, Pressable, Text, TextInput, View } from 'react-native'

import { useVyronaTheme } from '@/theme/vyrona-theme'

export function DeleteAccountDialog({
  visible,
  onClose,
  onConfirmDelete,
}: {
  visible: boolean
  onClose: () => void
  onConfirmDelete: () => Promise<void>
}) {
  const { colors, typography } = useVyronaTheme()
  const [confirmText, setConfirmText] = useState('')
  const [busy, setBusy] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const canDelete = confirmText.trim() === 'DELETE_MY_DATA' && !busy

  async function handleConfirm() {
    if (!canDelete) return
    setBusy(true)
    setErrorMsg(null)
    try {
      await onConfirmDelete()
      setConfirmText('')
      onClose()
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Account deletion failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal animationType="fade" transparent visible={visible} onRequestClose={onClose}>
      <View
        style={{
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: 'rgba(0,0,0,0.72)',
          paddingHorizontal: 20,
        }}
      >
        <View
          style={{
            width: '100%',
            borderRadius: 24,
            borderWidth: 1,
            borderColor: colors.dangerBorder,
            backgroundColor: colors.surface,
            padding: 20,
            gap: 14,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Ionicons color={colors.danger} name="trash-outline" size={20} />
            <Text style={[typography.title, { fontSize: 18, color: colors.textStrong }]}>
              Delete Account &amp; Off-Chain Data
            </Text>
          </View>

          <Text style={[typography.bodySmall, { color: colors.textSecondary }]}>
            This permanently deletes your Vyrona profile, price alerts, room memberships, block list, and scrubs your off-chain chat messages. On-chain Solana transactions (if any) cannot be erased.
          </Text>

          <Text style={[typography.bodySmall, { color: colors.textPrimary }]}>
            Type{' '}
            <Text style={[typography.numericTabularMedium, { color: colors.danger }]}>
              DELETE_MY_DATA
            </Text>{' '}
            to confirm:
          </Text>

          <TextInput
            autoCapitalize="characters"
            style={[
              typography.numericTabularMedium,
              {
                borderRadius: 12,
                borderWidth: 1,
                borderColor: colors.dangerBorder,
                backgroundColor: colors.searchFill,
                paddingHorizontal: 14,
                paddingVertical: 11,
                fontSize: 14,
                color: colors.textPrimary,
              },
            ]}
            placeholder="DELETE_MY_DATA"
            placeholderTextColor={colors.textMuted}
            value={confirmText}
            onChangeText={setConfirmText}
          />

          {errorMsg ? (
            <Text style={[typography.bodySmall, { color: colors.danger }]}>{errorMsg}</Text>
          ) : null}

          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Pressable
              onPress={onClose}
              style={({ pressed }) => ({
                flex: 1,
                height: 44,
                borderRadius: 999,
                borderWidth: 1,
                borderColor: colors.divider,
                backgroundColor: colors.elevated,
                alignItems: 'center',
                justifyContent: 'center',
                opacity: pressed ? 0.8 : 1,
              })}
            >
              <Text style={[typography.label, { color: colors.textStrong }]}>Cancel</Text>
            </Pressable>
            <Pressable
              disabled={!canDelete}
              onPress={() => void handleConfirm()}
              style={({ pressed }) => ({
                flex: 1,
                height: 44,
                borderRadius: 999,
                backgroundColor: canDelete ? colors.danger : colors.dangerSoft,
                alignItems: 'center',
                justifyContent: 'center',
                opacity: canDelete ? (pressed ? 0.85 : 1) : 0.55,
              })}
            >
              <Text
                style={[
                  typography.label,
                  { color: canDelete ? '#FFFFFF' : colors.danger },
                ]}
              >
                {busy ? 'Deleting…' : 'Delete Forever'}
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  )
}
