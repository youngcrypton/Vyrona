import Ionicons from '@expo/vector-icons/Ionicons'
import { useState } from 'react'
import { Modal, Pressable, Text, TextInput, View } from 'react-native'

import { useDevnetTip } from '@/features/solana/useDevnetTip'
import { useVyronaTheme } from '@/theme/vyrona-theme'

const PRESET_SOL = [0.01, 0.05, 0.1] as const

export function TipSheet({
  visible,
  roomId,
  recipientWallet,
  recipientLabel,
  onClose,
  onSuccess,
}: {
  visible: boolean
  roomId: string
  recipientWallet: string | null
  recipientLabel: string
  onClose: () => void
  onSuccess: () => Promise<void>
}) {
  const { colors, typography } = useVyronaTheme()
  const { busy, clearError, error, sendDevnetTip } = useDevnetTip()
  const [amountSol, setAmountSol] = useState<number>(0.01)
  const [note, setNote] = useState('')

  async function handleSendTip() {
    if (!recipientWallet) return
    clearError()
    const res = await sendDevnetTip({
      roomId,
      recipientWallet,
      amountSol,
      note,
    })

    if (res.txSignature) {
      setNote('')
      await onSuccess()
      onClose()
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
              <Ionicons color={colors.signalMint} name="flash-outline" size={20} />
              <Text style={[typography.title, { fontSize: 18, color: colors.textStrong }]}>
                Send Devnet SOL Tip
              </Text>
            </View>
            <Pressable onPress={onClose} style={{ padding: 4 }}>
              <Ionicons color={colors.textSecondary} name="close" size={22} />
            </Pressable>
          </View>

          <Text style={[typography.bodySmall, { color: colors.textSecondary }]}>
            Tipping <Text style={{ fontWeight: '600', color: colors.textStrong }}>{recipientLabel}</Text> on Solana Devnet (uses free test SOL).
          </Text>

          <View style={{ flexDirection: 'row', gap: 8 }}>
            {PRESET_SOL.map((val) => {
              const active = amountSol === val
              return (
                <Pressable
                  key={val}
                  onPress={() => setAmountSol(val)}
                  style={{
                    flex: 1,
                    alignItems: 'center',
                    borderRadius: 12,
                    borderWidth: 1,
                    borderColor: active ? colors.primary : colors.divider,
                    backgroundColor: active ? colors.tabActiveFill : colors.elevated,
                    paddingVertical: 12,
                  }}
                >
                  <Text
                    style={[
                      typography.numericTabularMedium,
                      {
                        fontSize: 14,
                        color: active ? colors.primary : colors.textPrimary,
                      },
                    ]}
                  >
                    {val} SOL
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
            placeholder="Optional note (e.g. Great call!)"
            placeholderTextColor={colors.textMuted}
            value={note}
            onChangeText={setNote}
          />

          {error ? (
            <Text style={[typography.bodySmall, { color: colors.danger }]}>{error}</Text>
          ) : null}

          <Pressable
            disabled={busy || !recipientWallet}
            onPress={() => void handleSendTip()}
            style={({ pressed }) => ({
              height: 48,
              borderRadius: 999,
              backgroundColor: pressed ? colors.primaryHover : colors.primary,
              alignItems: 'center',
              justifyContent: 'center',
              opacity: busy || !recipientWallet ? 0.6 : 1,
            })}
          >
            <Text style={[typography.label, { fontSize: 15, color: colors.onPrimary }]}>
              {busy ? 'Opening Solana Wallet…' : `Send ${amountSol} Devnet SOL`}
            </Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  )
}
