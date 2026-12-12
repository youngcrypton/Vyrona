import Ionicons from '@expo/vector-icons/Ionicons'
import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Modal, Pressable, Text, TextInput, View } from 'react-native'

import { ensureNotificationChannelAndPermission } from '@/features/alerts/useAlertNotifications'
import { useVyronaAuth } from '@/features/auth/auth-context'
import { createPriceAlert } from '@/lib/api'
import { useVyronaTheme } from '@/theme/vyrona-theme'

export function SetAlertSheet({
  visible,
  assetType,
  tokenAddress,
  poolAddress,
  coingeckoId,
  symbol,
  currentPriceUsd,
  currentLiquidityUsd,
  onClose,
}: {
  visible: boolean
  assetType: 'solana_token' | 'rwa'
  tokenAddress: string | null
  poolAddress: string | null
  coingeckoId: string | null
  symbol: string
  currentPriceUsd: number | null
  currentLiquidityUsd: number | null
  onClose: () => void
}) {
  const queryClient = useQueryClient()
  const { token } = useVyronaAuth()
  const { colors, typography } = useVyronaTheme()

  const [condition, setCondition] = useState<'price_above' | 'price_below' | 'liquidity_drop_pct'>(
    'price_above',
  )
  const [thresholdText, setThresholdText] = useState(
    currentPriceUsd ? (currentPriceUsd * 1.1).toFixed(currentPriceUsd >= 1 ? 2 : 6) : '',
  )
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [savedMsg, setSavedMsg] = useState<string | null>(null)

  function selectCondition(next: 'price_above' | 'price_below' | 'liquidity_drop_pct') {
    setCondition(next)
    if (next === 'liquidity_drop_pct') {
      setThresholdText('20')
    } else if (currentPriceUsd) {
      const mult = next === 'price_above' ? 1.1 : 0.9
      setThresholdText((currentPriceUsd * mult).toFixed(currentPriceUsd >= 1 ? 2 : 6))
    }
  }

  async function handleSave() {
    if (!token) return
    const num = Number(thresholdText)
    if (!Number.isFinite(num) || num <= 0) {
      setError('Enter a valid positive threshold value.')
      return
    }

    setBusy(true)
    setError(null)
    setSavedMsg(null)
    try {
      await ensureNotificationChannelAndPermission()
      await createPriceAlert(token, {
        assetType,
        tokenAddress: tokenAddress ?? undefined,
        poolAddress: poolAddress ?? undefined,
        coingeckoId: coingeckoId ?? undefined,
        symbol,
        condition,
        thresholdValue: num,
        baselineValue: condition === 'liquidity_drop_pct' ? currentLiquidityUsd ?? undefined : undefined,
      })
      await queryClient.invalidateQueries({ queryKey: ['alerts'] })
      setSavedMsg('Alert active! You will get a notification when triggered.')
      setTimeout(() => {
        setSavedMsg(null)
        onClose()
      }, 1000)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save alert')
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
              <Ionicons color={colors.signalMint} name="notifications-outline" size={20} />
              <Text style={[typography.title, { fontSize: 18, color: colors.textStrong }]}>
                Set Alert · ${symbol}
              </Text>
            </View>
            <Pressable onPress={onClose} style={{ padding: 4 }}>
              <Ionicons color={colors.textSecondary} name="close" size={22} />
            </Pressable>
          </View>

          <View style={{ flexDirection: 'row', gap: 8 }}>
            {(
              [
                ['price_above', 'Price Above'],
                ['price_below', 'Price Below'],
                ...(assetType === 'solana_token' ? ([['liquidity_drop_pct', 'LP Drop %']] as const) : []),
              ] as const
            ).map(([key, label]) => {
              const active = condition === key
              return (
                <Pressable
                  key={key}
                  onPress={() => selectCondition(key)}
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
                      { fontSize: 12, color: active ? colors.primary : colors.textSecondary },
                    ]}
                  >
                    {label}
                  </Text>
                </Pressable>
              )
            })}
          </View>

          <View style={{ gap: 6 }}>
            <Text style={[typography.bodySmall, { color: colors.textSecondary }]}>
              {condition === 'liquidity_drop_pct'
                ? 'Notify if Solana pool liquidity drops by (%):'
                : `Target price in USD (current: ${currentPriceUsd !== null ? `$${currentPriceUsd}` : '—'}):`}
            </Text>
            <TextInput
              keyboardType="decimal-pad"
              style={[
                typography.numericTabularMedium,
                {
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: colors.divider,
                  backgroundColor: colors.searchFill,
                  paddingHorizontal: 14,
                  paddingVertical: 11,
                  fontSize: 15,
                  color: colors.textPrimary,
                },
              ]}
              placeholder={condition === 'liquidity_drop_pct' ? '20' : '0.01'}
              placeholderTextColor={colors.textMuted}
              value={thresholdText}
              onChangeText={setThresholdText}
            />
          </View>

          {error ? (
            <Text style={[typography.bodySmall, { color: colors.danger }]}>{error}</Text>
          ) : null}
          {savedMsg ? (
            <Text style={[typography.bodySmall, { color: colors.signalMint }]}>{savedMsg}</Text>
          ) : null}

          <Pressable
            disabled={busy}
            onPress={() => void handleSave()}
            style={({ pressed }) => ({
              height: 48,
              borderRadius: 999,
              backgroundColor: pressed ? colors.primaryHover : colors.primary,
              alignItems: 'center',
              justifyContent: 'center',
              opacity: busy ? 0.65 : 1,
            })}
          >
            <Text style={[typography.label, { fontSize: 15, color: colors.onPrimary }]}>
              {busy ? 'Saving Alert…' : 'Create Alert'}
            </Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  )
}
