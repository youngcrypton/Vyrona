import Ionicons from '@expo/vector-icons/Ionicons'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useState } from 'react'
import { Modal, Pressable, ScrollView, Text, TextInput, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Svg, { Defs, LinearGradient, Path, Stop } from 'react-native-svg'

import { TokenAvatar } from '@/components/TokenAvatar'
import { TokenCard } from '@/components/TokenCard'
import { useVyronaAuth } from '@/features/auth/auth-context'
import { parseSolanaQrPayload } from '@/features/scanner/parse-solana-qr'
import { fetchRooms, fetchSolanaTokenIntel, fetchSolanaTokenLogos, sendRoomMessage } from '@/lib/api'
import { useVyronaTheme } from '@/theme/vyrona-theme'

const SAMPLE_QR_TOKENS = [
  {
    label: 'SKR',
    mint: 'SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3',
    payload: 'solana:SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3',
    imageUrl: 'https://coin-images.coingecko.com/coins/images/70974/large/seeker-logo.jpg?1764922774',
  },
  {
    label: 'JUP',
    mint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
    payload: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
    imageUrl: 'https://coin-images.coingecko.com/coins/images/34188/large/jup.png?1704266489',
  },
  {
    label: 'BONK',
    mint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
    payload: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
    imageUrl: 'https://coin-images.coingecko.com/coins/images/28600/large/bonk.jpg?1696527587',
  },
  {
    label: 'WSOL',
    mint: 'So11111111111111111111111111111111111111112',
    payload: 'So11111111111111111111111111111111111111112',
    imageUrl: 'https://coin-images.coingecko.com/coins/images/21629/large/solana.jpg?1696520989',
  },
] as const

const SAMPLE_MINTS = SAMPLE_QR_TOKENS.map((s) => s.mint)

function ScannerCornerReticle() {
  return (
    <Svg width={200} height={200} viewBox="0 0 200 200">
      <Defs>
        <LinearGradient id="vyronaReticleGrad" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#9945FF" />
          <Stop offset="1" stopColor="#14F195" />
        </LinearGradient>
      </Defs>
      <Path
        d="M12 48 V22 Q12 12 22 12 H48 M152 12 H178 Q188 12 188 22 V48 M188 152 V178 Q188 188 178 188 H152 M48 188 H22 Q12 188 12 178 V152"
        fill="none"
        stroke="url(#vyronaReticleGrad)"
        strokeWidth={4}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  )
}

export default function ScannerModalScreen() {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const queryClient = useQueryClient()
  const { roomId: initialRoomId } = useLocalSearchParams<{ roomId?: string }>()
  const preselectedRoomId = typeof initialRoomId === 'string' && initialRoomId ? initialRoomId : null

  const { token, user } = useVyronaAuth()
  const { chrome, colors, typography } = useVyronaTheme()
  const [permission, requestPermission] = useCameraPermissions()

  const [manualInput, setManualInput] = useState('')
  const [scannedAddress, setScannedAddress] = useState<string | null>(null)
  const [scanError, setScanError] = useState<string | null>(null)
  const [roomPickerOpen, setRoomPickerOpen] = useState(false)
  const [droppingRoomId, setDroppingRoomId] = useState<string | null>(null)

  const sampleLogosQuery = useQuery({
    queryKey: ['cg', 'sample-logos'],
    queryFn: () => fetchSolanaTokenLogos(SAMPLE_MINTS),
    staleTime: 3_600_000,
  })
  const sampleLogos = sampleLogosQuery.data?.logos ?? {}

  const intelQuery = useQuery({
    queryKey: ['cg', 'intel', 'solana_token', scannedAddress],
    queryFn: () => fetchSolanaTokenIntel(scannedAddress!),
    enabled: Boolean(scannedAddress),
    staleTime: 20_000,
  })

  const roomsQuery = useQuery({
    queryKey: ['rooms', token ?? 'anon'],
    queryFn: () => fetchRooms(token),
    enabled: roomPickerOpen,
  })

  function handleQrData(raw: string) {
    const parsed = parseSolanaQrPayload(raw)
    if (!parsed) {
      setScanError('No valid Solana address found in that QR code or text.')
      return
    }
    setScanError(null)
    setScannedAddress(parsed.address)
  }

  function handleBarcodeScanned(result: BarcodeScanningResult) {
    if (scannedAddress) return
    if (result?.data) {
      handleQrData(result.data)
    }
  }

  async function dropCardToRoom(targetRoomId: string) {
    if (!token || !scannedAddress || !intelQuery.data) return
    setDroppingRoomId(targetRoomId)
    setScanError(null)
    try {
      await sendRoomMessage(token, targetRoomId, {
        body: `Scanned ${intelQuery.data.symbol} (${intelQuery.data.name}) via Vyrona Camera Scanner`,
        tokenCardRef: { assetType: 'solana_token', id: scannedAddress },
      })
      await queryClient.invalidateQueries({ queryKey: ['room-messages', targetRoomId] })
      setRoomPickerOpen(false)
      router.replace(`/room/${targetRoomId}`)
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'Could not share card to room')
    } finally {
      setDroppingRoomId(null)
    }
  }

  return (
    <View style={{ flex: 1, backgroundColor: '#050608' }}>
      {/* Full-Bleed Dark Camera Viewfinder */}
      <View
        style={{
          height: scannedAddress
            ? 220
            : permission?.granted
              ? 320
              : Math.max(344, insets.top + 296),
          width: '100%',
          backgroundColor: '#050608',
        }}
      >
        {permission?.granted ? (
          <>
            <CameraView
              style={{ flex: 1 }}
              facing="back"
              barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
              onBarcodeScanned={scannedAddress ? undefined : handleBarcodeScanned}
            />
            <View
              pointerEvents="none"
              style={{
                position: 'absolute',
                inset: 0,
                alignItems: 'center',
                justifyContent: 'center',
                paddingTop: insets.top * 0.5,
              }}
            >
              <ScannerCornerReticle />
            </View>
            <View
              pointerEvents="none"
              style={{
                position: 'absolute',
                bottom: 14,
                left: 20,
                right: 20,
                alignItems: 'center',
              }}
            >
              <View
                style={{
                  borderRadius: 999,
                  backgroundColor: 'rgba(7, 8, 12, 0.78)',
                  paddingHorizontal: 14,
                  paddingVertical: 6,
                }}
              >
                <Text style={[typography.bodySmall, { fontSize: 12, color: '#E9EEF4' }]}>
                  Point camera at any Solana token or wallet QR code
                </Text>
              </View>
            </View>
          </>
        ) : (
          <View
            style={{
              flex: 1,
              alignItems: 'center',
              justifyContent: 'center',
              paddingHorizontal: 28,
              paddingTop: insets.top + 36,
              paddingBottom: 38,
              gap: 8,
            }}
          >
            <View
              style={{
                width: 48,
                height: 48,
                borderRadius: 999,
                backgroundColor: '#22173A',
                borderWidth: 1,
                borderColor: '#3B2667',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Ionicons color="#14F195" name="camera-outline" size={22} />
            </View>
            <Text style={[typography.bodyMedium, { color: '#E9EEF4', textAlign: 'center' }]}>
              Camera access lets you scan token QR codes
            </Text>
            <Text style={[typography.bodySmall, { color: '#7D8B99', textAlign: 'center', fontSize: 12 }]}>
              Allow camera access below, or paste any Solana token address directly in the drawer.
            </Text>
            <Pressable
              onPress={() => void requestPermission()}
              style={({ pressed }) => ({
                marginTop: 6,
                height: 40,
                borderRadius: 999,
                backgroundColor: pressed ? '#8432E8' : '#9945FF',
                paddingHorizontal: 22,
                alignItems: 'center',
                justifyContent: 'center',
              })}
            >
              <Text style={[typography.label, { color: '#FFFFFF' }]}>Allow Camera Access</Text>
            </Pressable>
          </View>
        )}

        {/* Floating 45dp Top-Left Close Button */}
        <Pressable
          onPress={() => router.back()}
          accessibilityLabel="Close scanner"
          style={({ pressed }) => ({
            position: 'absolute',
            top: insets.top + 10,
            left: 14,
            width: chrome.conversationFloatingCircleSize,
            height: chrome.conversationFloatingCircleSize,
            borderRadius: 999,
            backgroundColor: 'rgba(17, 19, 26, 0.85)',
            borderWidth: 1,
            borderColor: 'rgba(255, 255, 255, 0.14)',
            alignItems: 'center',
            justifyContent: 'center',
            opacity: pressed ? 0.75 : 1,
          })}
        >
          <Ionicons color="#FFFFFF" name="close" size={22} />
        </Pressable>
      </View>

      {/* Bottom 22dp Rounded Night/Day Drawer */}
      <View
        style={{
          flex: 1,
          marginTop: -18,
          borderTopLeftRadius: 22,
          borderTopRightRadius: 22,
          borderTopWidth: 1,
          borderColor: colors.divider,
          backgroundColor: colors.page,
          overflow: 'hidden',
        }}
      >
        <ScrollView
          contentContainerStyle={{
            paddingHorizontal: 16,
            paddingTop: 12,
            paddingBottom: Math.max(insets.bottom, 16) + 20,
            gap: 14,
          }}
        >
          <View style={{ alignItems: 'center' }}>
            <View style={{ width: 36, height: 4, borderRadius: 999, backgroundColor: colors.divider }} />
          </View>

          <View style={{ gap: 10 }}>
            <Text style={[typography.title, { fontSize: 18, color: colors.textStrong }]}>
              Inspect Any Solana Token
            </Text>
            <Text style={[typography.bodySmall, { color: colors.textSecondary }]}>
              Paste a Solana token address or try a sample token below to fetch live CoinGecko safety and liquidity data.
            </Text>

            {/* 40dp Paste Solana Address Input Pill */}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <View
                style={{
                  flex: 1,
                  height: chrome.searchFieldHeight,
                  borderRadius: 999,
                  backgroundColor: colors.searchFill,
                  borderWidth: 1,
                  borderColor: colors.divider,
                  flexDirection: 'row',
                  alignItems: 'center',
                  paddingHorizontal: 14,
                  gap: 8,
                }}
              >
                <Ionicons color={colors.textMuted} name="link-outline" size={16} />
                <TextInput
                  autoCapitalize="none"
                  autoCorrect={false}
                  style={[
                    typography.numericTabular,
                    {
                      flex: 1,
                      fontSize: 13,
                      paddingVertical: 0,
                      color: colors.textPrimary,
                    },
                  ]}
                  placeholder="Paste Solana address or solana: URI"
                  placeholderTextColor={colors.textMuted}
                  value={manualInput}
                  onChangeText={setManualInput}
                />
              </View>

              <Pressable
                onPress={() => handleQrData(manualInput)}
                style={({ pressed }) => ({
                  height: chrome.searchFieldHeight,
                  borderRadius: 999,
                  backgroundColor: pressed ? colors.primaryHover : colors.primary,
                  paddingHorizontal: 16,
                  alignItems: 'center',
                  justifyContent: 'center',
                })}
              >
                <Text style={[typography.label, { fontSize: 13, color: colors.onPrimary }]}>Inspect</Text>
              </Pressable>
            </View>

            {/* 1-Tap Quick Sample Tokens (Emulator & Judge Friendly) */}
            <View style={{ gap: 6 }}>
              <Text
                style={[
                  typography.label,
                  { fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.5, color: colors.textSecondary },
                ]}
              >
                Quick Sample Tokens
              </Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {SAMPLE_QR_TOKENS.map((sample) => (
                  <Pressable
                    key={sample.label}
                    onPress={() => {
                      setManualInput(sample.payload)
                      handleQrData(sample.payload)
                    }}
                    style={({ pressed }) => ({
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 7,
                      height: 34,
                      borderRadius: 999,
                      borderWidth: 1,
                      borderColor: colors.divider,
                      backgroundColor: colors.elevated,
                      paddingLeft: 8,
                      paddingRight: 13,
                      flexShrink: 0,
                      opacity: pressed ? 0.75 : 1,
                    })}
                  >
                    <TokenAvatar
                      imageUrl={sampleLogos[sample.mint] || sample.imageUrl}
                      symbol={sample.label}
                      size={22}
                    />
                    <Text
                      style={[typography.label, { fontSize: 12, color: colors.textStrong, flexShrink: 0 }]}
                      numberOfLines={1}
                    >
                      {sample.label}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </View>

            {scanError ? (
              <Text style={[typography.bodySmall, { color: colors.danger }]}>{scanError}</Text>
            ) : null}
          </View>

          {/* Live Scanned Token Result Preview */}
          {scannedAddress ? (
            <View
              style={{
                borderRadius: 16,
                borderWidth: 1,
                borderColor: colors.divider,
                backgroundColor: colors.surface,
                padding: 14,
                gap: 12,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <Text
                  style={[
                    typography.label,
                    { fontSize: 12, textTransform: 'uppercase', letterSpacing: 0.5, color: colors.signalMint },
                  ]}
                >
                  Live Token Preview
                </Text>
                <Pressable
                  onPress={() => {
                    setScannedAddress(null)
                    setScanError(null)
                  }}
                  style={{
                    borderRadius: 999,
                    backgroundColor: colors.elevated,
                    paddingHorizontal: 10,
                    paddingVertical: 4,
                  }}
                >
                  <Text style={[typography.label, { fontSize: 11, color: colors.textPrimary }]}>
                    Scan Again
                  </Text>
                </Pressable>
              </View>

              {intelQuery.isLoading ? (
                <Text style={[typography.bodySmall, { color: colors.textSecondary }]}>
                  Fetching live liquidity and safety signals…
                </Text>
              ) : intelQuery.isError ? (
                <Text style={[typography.bodySmall, { color: colors.danger }]}>
                  {intelQuery.error instanceof Error ? intelQuery.error.message : 'Token lookup failed'}
                </Text>
              ) : intelQuery.data ? (
                <>
                  <TokenCard card={intelQuery.data} />

                  <View style={{ gap: 8 }}>
                    {token ? (
                      <Pressable
                        disabled={Boolean(droppingRoomId)}
                        onPress={() => {
                          if (preselectedRoomId) {
                            void dropCardToRoom(preselectedRoomId)
                          } else {
                            setRoomPickerOpen(true)
                          }
                        }}
                        style={({ pressed }) => ({
                          height: 46,
                          borderRadius: 999,
                          backgroundColor: pressed ? colors.primaryHover : colors.primary,
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: 8,
                          opacity: droppingRoomId ? 0.65 : 1,
                        })}
                      >
                        <Ionicons color={colors.onPrimary} name="paper-plane-outline" size={17} />
                        <Text style={[typography.label, { fontSize: 15, color: colors.onPrimary }]}>
                          {droppingRoomId
                            ? 'Sharing Card…'
                            : preselectedRoomId
                              ? 'Drop into This Chat'
                              : 'Drop into Chat Room'}
                        </Text>
                      </Pressable>
                    ) : null}

                    <Pressable
                      onPress={() =>
                        router.push({
                          pathname: '/token/[id]',
                          params: { id: scannedAddress, type: 'solana_token' },
                        })
                      }
                      style={({ pressed }) => ({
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
                      <Text style={[typography.label, { fontSize: 14, color: colors.textStrong }]}>
                        Open Full Intel
                      </Text>
                    </Pressable>
                  </View>
                </>
              ) : null}
            </View>
          ) : null}
        </ScrollView>
      </View>

      {/* Room Picker Modal */}
      <Modal
        animationType="slide"
        transparent
        visible={roomPickerOpen}
        onRequestClose={() => setRoomPickerOpen(false)}
      >
        <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.65)' }}>
          <View
            style={{
              borderTopLeftRadius: 24,
              borderTopRightRadius: 24,
              borderTopWidth: 1,
              borderColor: colors.divider,
              backgroundColor: colors.surface,
              padding: 20,
              paddingBottom: Math.max(insets.bottom, 16) + 8,
              gap: 12,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Text style={[typography.title, { fontSize: 18, color: colors.textStrong }]}>
                Choose Chat Room
              </Text>
              <Pressable onPress={() => setRoomPickerOpen(false)} style={{ padding: 4 }}>
                <Ionicons color={colors.textSecondary} name="close" size={22} />
              </Pressable>
            </View>

            {(roomsQuery.data?.rooms ?? []).map((room) => {
              const disabled = Boolean(room.isSgtGated && !user?.hasSgt) || Boolean(droppingRoomId)
              return (
                <Pressable
                  key={room.id}
                  disabled={disabled}
                  onPress={() => void dropCardToRoom(room.id)}
                  style={({ pressed }) => ({
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    borderRadius: 14,
                    borderWidth: 1,
                    borderColor: colors.divider,
                    backgroundColor: colors.elevated,
                    padding: 14,
                    opacity: disabled ? 0.45 : pressed ? 0.8 : 1,
                  })}
                >
                  <Text style={[typography.bodyMedium, { color: colors.textStrong }]}>{room.title}</Text>
                  <Text style={[typography.label, { fontSize: 13, color: colors.primary }]}>
                    {droppingRoomId === room.id
                      ? 'Sending…'
                      : room.isSgtGated && !user?.hasSgt
                        ? 'SGT Only'
                        : 'Drop Card'}
                  </Text>
                </Pressable>
              )
            })}
          </View>
        </View>
      </Modal>
    </View>
  )
}
