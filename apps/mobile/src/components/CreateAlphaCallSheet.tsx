import Ionicons from '@expo/vector-icons/Ionicons'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'expo-router'
import { useState } from 'react'
import { Modal, Pressable, ScrollView, Switch, Text, TextInput, View } from 'react-native'

import { useVyronaAuth } from '@/features/auth/auth-context'
import { useSignedAlphaCall } from '@/features/solana/useSignedAlphaCall'
import { fetchRooms } from '@/lib/api'
import { useVyronaTheme } from '@/theme/vyrona-theme'

export function CreateAlphaCallSheet({
  visible,
  assetType,
  tokenAddress,
  coingeckoId,
  symbol,
  onClose,
}: {
  visible: boolean
  assetType: 'solana_token' | 'rwa'
  tokenAddress: string | null
  coingeckoId: string | null
  symbol: string
  onClose: () => void
}) {
  const router = useRouter()
  const queryClient = useQueryClient()
  const { token, user } = useVyronaAuth()
  const { colors, typography } = useVyronaTheme()
  const { busy, clearError, error, submitAlphaCall } = useSignedAlphaCall()

  const [direction, setDirection] = useState<'bullish' | 'bearish' | 'watch'>('bullish')
  const [thesis, setThesis] = useState('')
  const [selectedRoomId, setSelectedRoomId] = useState<string>('')
  const [includeMemoProof, setIncludeMemoProof] = useState(false)

  const roomsQuery = useQuery({
    queryKey: ['rooms', token ?? 'anon'],
    queryFn: () => fetchRooms(token),
    enabled: visible,
  })

  const availableRooms = (roomsQuery.data?.rooms ?? []).filter(
    (r) => !(r.isSgtGated && !user?.hasSgt),
  )
  const targetRoomId = selectedRoomId || availableRooms[0]?.id || ''
  const canSubmit = !busy && Boolean(targetRoomId) && thesis.trim().length >= 3

  async function handlePost() {
    if (!canSubmit) return
    clearError()
    const res = await submitAlphaCall({
      roomId: targetRoomId,
      assetType,
      tokenAddress,
      coingeckoId,
      symbol,
      direction,
      thesis,
      includeMemoProof,
    })

    if (res.alphaCall) {
      setThesis('')
      await queryClient.invalidateQueries({ queryKey: ['room-messages', targetRoomId] })
      await queryClient.invalidateQueries({ queryKey: ['alpha-calls'] })
      onClose()
      router.push(`/room/${targetRoomId}`)
    }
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
          }}
        >
          <ScrollView contentContainerStyle={{ gap: 15 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Ionicons color={colors.signalMint} name="key-outline" size={20} />
                <Text style={[typography.title, { fontSize: 18, color: colors.textStrong }]}>
                  Sign Alpha Call · ${symbol}
                </Text>
              </View>
              <Pressable onPress={onClose} style={{ padding: 4 }}>
                <Ionicons color={colors.textSecondary} name="close" size={22} />
              </Pressable>
            </View>

            <Text style={[typography.bodySmall, { color: colors.textSecondary }]}>
              Entry price is locked server-side from CoinGecko and signed by your wallet so it cannot be silently edited later.
            </Text>

            <View style={{ flexDirection: 'row', gap: 8 }}>
              {(['bullish', 'bearish', 'watch'] as const).map((dir) => {
                const active = direction === dir
                return (
                  <Pressable
                    key={dir}
                    onPress={() => setDirection(dir)}
                    style={{
                      flex: 1,
                      alignItems: 'center',
                      borderRadius: 12,
                      borderWidth: 1,
                      borderColor: active ? colors.primary : colors.divider,
                      backgroundColor: active ? colors.tabActiveFill : colors.elevated,
                      paddingVertical: 10,
                    }}
                  >
                    <Text
                      style={[
                        typography.label,
                        {
                          fontSize: 12,
                          textTransform: 'uppercase',
                          color: active ? colors.primary : colors.textSecondary,
                        },
                      ]}
                    >
                      {dir}
                    </Text>
                  </Pressable>
                )
              })}
            </View>

            <TextInput
              style={[
                typography.body,
                {
                  minHeight: 86,
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: colors.divider,
                  backgroundColor: colors.searchFill,
                  padding: 12,
                  fontSize: 14,
                  color: colors.textPrimary,
                },
              ]}
              multiline
              placeholder="Write your short thesis (e.g. Strong LP depth and rising 24h DEX volume)..."
              placeholderTextColor={colors.textMuted}
              textAlignVertical="top"
              value={thesis}
              onChangeText={setThesis}
            />

            <View style={{ gap: 8 }}>
              <Text style={[typography.label, { fontSize: 12, color: colors.textSecondary }]}>
                Post to Room
              </Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {availableRooms.map((r) => {
                  const active = r.id === targetRoomId
                  return (
                    <Pressable
                      key={r.id}
                      onPress={() => setSelectedRoomId(r.id)}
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
                          { fontSize: 12, color: active ? colors.primary : colors.textPrimary },
                        ]}
                      >
                        {r.title}
                      </Text>
                    </Pressable>
                  )
                })}
              </View>
            </View>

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
                  Anchor On-Chain Devnet Proof (Optional)
                </Text>
                <Text style={[typography.bodySmall, { fontSize: 11, color: colors.textSecondary }]}>
                  Posts an immutable Solana Devnet Memo transaction
                </Text>
              </View>
              <Switch
                trackColor={{ false: colors.divider, true: colors.mintSoft }}
                thumbColor={includeMemoProof ? colors.signalMint : colors.textMuted}
                value={includeMemoProof}
                onValueChange={setIncludeMemoProof}
              />
            </View>

            {error ? (
              <Text style={[typography.bodySmall, { color: colors.danger }]}>{error}</Text>
            ) : null}

            <Pressable
              disabled={!canSubmit}
              onPress={() => void handlePost()}
              style={({ pressed }) => ({
                height: 48,
                borderRadius: 999,
                backgroundColor: canSubmit
                  ? pressed
                    ? colors.primaryHover
                    : colors.primary
                  : colors.elevated,
                alignItems: 'center',
                justifyContent: 'center',
                opacity: canSubmit ? 1 : 0.6,
              })}
            >
              <Text
                style={[
                  typography.label,
                  { fontSize: 15, color: canSubmit ? colors.onPrimary : colors.textSecondary },
                ]}
              >
                {busy ? 'Waiting for Wallet Signature…' : 'Sign & Publish Alpha Call'}
              </Text>
            </Pressable>
          </ScrollView>
        </View>
      </View>
    </Modal>
  )
}
