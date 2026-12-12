import Ionicons from '@expo/vector-icons/Ionicons'
import { CameraView, useCameraPermissions } from 'expo-camera'
import { useRef, useState } from 'react'
import { Image, Modal, Pressable, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { useVyronaTheme } from '@/theme/vyrona-theme'

export function CameraAvatarCaptureModal({
  visible,
  initialFacing = 'front',
  onClose,
  onCapture,
}: {
  visible: boolean
  initialFacing?: 'front' | 'back'
  onClose: () => void
  onCapture: (dataUri: string) => void
}) {
  const insets = useSafeAreaInsets()
  const { colors, typography } = useVyronaTheme()
  const [permission, requestPermission] = useCameraPermissions()
  const [facing, setFacing] = useState<'front' | 'back'>(initialFacing)
  const [previewUri, setPreviewUri] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const cameraRef = useRef<CameraView | null>(null)

  async function handleSnap() {
    if (!cameraRef.current || busy) return
    setBusy(true)
    setErrorMsg(null)
    try {
      const photo = await cameraRef.current.takePictureAsync({
        base64: true,
        quality: 0.22,
      })
      if (!photo?.base64) {
        setErrorMsg('Could not capture photo. Please try again.')
        return
      }
      const dataUri = `data:image/jpeg;base64,${photo.base64}`
      if (dataUri.length > 350_000) {
        setErrorMsg('Photo size exceeded limit. Try stepping back or paste an HTTPS image URL.')
        return
      }
      setPreviewUri(dataUri)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Camera capture failed')
    } finally {
      setBusy(false)
    }
  }

  function handleConfirm() {
    if (!previewUri) return
    onCapture(previewUri)
    setPreviewUri(null)
    onClose()
  }

  return (
    <Modal animationType="slide" visible={visible} onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: '#050608' }}>
        {previewUri ? (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 20 }}>
            <Text style={[typography.title, { color: '#E9EEF4' }]}>Preview Photo</Text>
            <View
              style={{
                width: 220,
                height: 220,
                borderRadius: 999,
                overflow: 'hidden',
                borderWidth: 2,
                borderColor: '#9945FF',
              }}
            >
              <Image source={{ uri: previewUri }} style={{ width: 220, height: 220 }} resizeMode="cover" />
            </View>

            <View style={{ flexDirection: 'row', gap: 12, width: '100%', marginTop: 12 }}>
              <Pressable
                onPress={() => setPreviewUri(null)}
                style={{
                  flex: 1,
                  height: 48,
                  borderRadius: 999,
                  borderWidth: 1,
                  borderColor: '#1F2330',
                  backgroundColor: '#11131A',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Text style={[typography.label, { color: '#E9EEF4' }]}>Retake</Text>
              </Pressable>

              <Pressable
                onPress={handleConfirm}
                style={{
                  flex: 1,
                  height: 48,
                  borderRadius: 999,
                  backgroundColor: colors.primary,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Text style={[typography.label, { color: '#FFFFFF' }]}>Use Photo</Text>
              </Pressable>
            </View>
          </View>
        ) : permission?.granted ? (
          <View style={{ flex: 1 }}>
            <CameraView ref={cameraRef} style={{ flex: 1 }} facing={facing} />

            {/* Circular guide overlay */}
            <View
              pointerEvents="none"
              style={{
                position: 'absolute',
                inset: 0,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <View
                style={{
                  width: 240,
                  height: 240,
                  borderRadius: 999,
                  borderWidth: 2,
                  borderColor: 'rgba(153, 69, 255, 0.85)',
                }}
              />
            </View>

            {/* Top floating close & flip buttons */}
            <View
              style={{
                position: 'absolute',
                top: insets.top + 12,
                left: 16,
                right: 16,
                flexDirection: 'row',
                justifyContent: 'space-between',
              }}
            >
              <Pressable
                onPress={onClose}
                style={{
                  width: 44,
                  height: 44,
                  borderRadius: 999,
                  backgroundColor: 'rgba(17,19,26,0.82)',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Ionicons color="#FFFFFF" name="close" size={22} />
              </Pressable>

              <Pressable
                onPress={() => setFacing((prev) => (prev === 'front' ? 'back' : 'front'))}
                style={{
                  width: 44,
                  height: 44,
                  borderRadius: 999,
                  backgroundColor: 'rgba(17,19,26,0.82)',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Ionicons color="#FFFFFF" name="camera-reverse-outline" size={22} />
              </Pressable>
            </View>

            {/* Bottom shutter bar */}
            <View
              style={{
                position: 'absolute',
                bottom: Math.max(insets.bottom, 20) + 16,
                left: 0,
                right: 0,
                alignItems: 'center',
                gap: 12,
              }}
            >
              {errorMsg ? (
                <Text style={[typography.bodySmall, { color: '#E6555E', textAlign: 'center', paddingHorizontal: 24 }]}>
                  {errorMsg}
                </Text>
              ) : null}
              <Pressable
                disabled={busy}
                onPress={() => void handleSnap()}
                style={({ pressed }) => ({
                  width: 72,
                  height: 72,
                  borderRadius: 999,
                  borderWidth: 4,
                  borderColor: '#FFFFFF',
                  backgroundColor: pressed ? colors.primaryHover : colors.primary,
                  alignItems: 'center',
                  justifyContent: 'center',
                  opacity: busy ? 0.6 : 1,
                })}
              >
                <Ionicons color="#FFFFFF" name="camera-outline" size={28} />
              </Pressable>
            </View>
          </View>
        ) : (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28, gap: 14 }}>
            <Ionicons color="#14F195" name="camera-outline" size={38} />
            <Text style={[typography.title, { color: '#E9EEF4', textAlign: 'center' }]}>
              Camera Access Required
            </Text>
            <Text style={[typography.bodySmall, { color: '#7D8B99', textAlign: 'center' }]}>
              Grant camera permission to take a profile or channel photo directly from your phone.
            </Text>
            <Pressable
              onPress={() => void requestPermission()}
              style={{
                height: 46,
                borderRadius: 999,
                backgroundColor: colors.primary,
                paddingHorizontal: 24,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Text style={[typography.label, { color: '#FFFFFF' }]}>Allow Camera</Text>
            </Pressable>
            <Pressable onPress={onClose} style={{ padding: 10 }}>
              <Text style={[typography.label, { color: '#7D8B99' }]}>Cancel</Text>
            </Pressable>
          </View>
        )}
      </View>
    </Modal>
  )
}
