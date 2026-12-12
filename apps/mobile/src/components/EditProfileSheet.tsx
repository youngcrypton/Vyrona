import Ionicons from '@expo/vector-icons/Ionicons'
import { useEffect, useState } from 'react'
import { Image, Modal, Pressable, ScrollView, Text, TextInput, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { CameraAvatarCaptureModal } from '@/components/CameraAvatarCaptureModal'
import { pickGalleryAvatar } from '@/features/media/pick-gallery-avatar'
import { useVyronaTheme } from '@/theme/vyrona-theme'

export function EditProfileSheet({
  visible,
  initialDisplayName,
  initialBio,
  initialAvatarUrl,
  fallbackInitials,
  onClose,
  onSave,
}: {
  visible: boolean
  initialDisplayName: string | null
  initialBio: string | null
  initialAvatarUrl: string | null
  fallbackInitials: string
  onClose: () => void
  onSave: (payload: {
    displayName: string | null
    bio: string | null
    avatarUrl: string | null
  }) => Promise<void>
}) {
  const insets = useSafeAreaInsets()
  const { colors, typography } = useVyronaTheme()

  const [displayName, setDisplayName] = useState(initialDisplayName ?? '')
  const [bio, setBio] = useState(initialBio ?? '')
  const [avatarUrl, setAvatarUrl] = useState<string | null>(initialAvatarUrl)
  const [urlInput, setUrlInput] = useState(
    initialAvatarUrl && initialAvatarUrl.startsWith('https://') ? initialAvatarUrl : '',
  )
  const [cameraOpen, setCameraOpen] = useState(false)
  const [pickingGallery, setPickingGallery] = useState(false)
  const [busy, setBusy] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  async function handleChooseFromGallery() {
    if (pickingGallery || busy) return
    setPickingGallery(true)
    setErrorMsg(null)
    try {
      const res = await pickGalleryAvatar()
      if (res.status === 'ok') {
        setAvatarUrl(res.dataUri)
        setUrlInput('')
      } else if (res.status === 'error') {
        setErrorMsg(res.message)
      }
    } finally {
      setPickingGallery(false)
    }
  }

  useEffect(() => {
    if (visible) {
      setDisplayName(initialDisplayName ?? '')
      setBio(initialBio ?? '')
      setAvatarUrl(initialAvatarUrl)
      setUrlInput(initialAvatarUrl && initialAvatarUrl.startsWith('https://') ? initialAvatarUrl : '')
      setErrorMsg(null)
    }
  }, [initialAvatarUrl, initialBio, initialDisplayName, visible])

  async function handleSave() {
    if (busy) return
    setBusy(true)
    setErrorMsg(null)
    try {
      const cleanName = displayName.trim() || null
      const cleanBio = bio.trim() || null
      await onSave({
        displayName: cleanName,
        bio: cleanBio,
        avatarUrl,
      })
      onClose()
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not save profile')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Modal animationType="slide" transparent visible={visible} onRequestClose={onClose}>
        <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.65)' }}>
          <View
            style={{
              maxHeight: '90%',
              borderTopLeftRadius: 24,
              borderTopRightRadius: 24,
              borderTopWidth: 1,
              borderColor: colors.divider,
              backgroundColor: colors.surface,
              padding: 20,
              paddingBottom: Math.max(insets.bottom, 16) + 8,
            }}
          >
            <ScrollView contentContainerStyle={{ gap: 16 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <Text style={[typography.title, { fontSize: 18, color: colors.textStrong }]}>
                  Edit Profile
                </Text>
                <Pressable onPress={onClose} style={{ padding: 4 }}>
                  <Ionicons color={colors.textSecondary} name="close" size={22} />
                </Pressable>
              </View>

              {/* Avatar Preview + Camera & Remove Controls */}
              <View style={{ alignItems: 'center', gap: 12 }}>
                <Pressable onPress={() => setCameraOpen(true)}>
                  <View
                    style={{
                      width: 92,
                      height: 92,
                      borderRadius: 999,
                      overflow: 'hidden',
                      borderWidth: 2,
                      borderColor: colors.primary,
                      backgroundColor: colors.tabActiveFill,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {avatarUrl ? (
                      <Image
                        source={{ uri: avatarUrl }}
                        style={{ width: 92, height: 92 }}
                        resizeMode="cover"
                      />
                    ) : (
                      <Text style={[typography.title, { fontSize: 28, color: colors.primary }]}>
                        {fallbackInitials}
                      </Text>
                    )}
                  </View>
                  <View
                    style={{
                      position: 'absolute',
                      right: 0,
                      bottom: 0,
                      width: 30,
                      height: 30,
                      borderRadius: 999,
                      backgroundColor: colors.primary,
                      borderWidth: 2,
                      borderColor: colors.surface,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Ionicons color={colors.onPrimary} name="camera-outline" size={15} />
                  </View>
                </Pressable>

                <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8 }}>
                  <Pressable
                    disabled={pickingGallery}
                    onPress={() => void handleChooseFromGallery()}
                    style={({ pressed }) => ({
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 6,
                      borderRadius: 999,
                      backgroundColor: colors.tabActiveFill,
                      paddingHorizontal: 14,
                      paddingVertical: 7,
                      opacity: pressed || pickingGallery ? 0.75 : 1,
                    })}
                  >
                    <Ionicons color={colors.primary} name="images-outline" size={15} />
                    <Text style={[typography.label, { fontSize: 12, color: colors.primary }]}>
                      {pickingGallery ? 'Opening…' : 'Choose from Gallery'}
                    </Text>
                  </Pressable>

                  <Pressable
                    onPress={() => setCameraOpen(true)}
                    style={({ pressed }) => ({
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 6,
                      borderRadius: 999,
                      backgroundColor: colors.tabActiveFill,
                      paddingHorizontal: 14,
                      paddingVertical: 7,
                      opacity: pressed ? 0.8 : 1,
                    })}
                  >
                    <Ionicons color={colors.primary} name="camera-outline" size={15} />
                    <Text style={[typography.label, { fontSize: 12, color: colors.primary }]}>
                      Take Photo
                    </Text>
                  </Pressable>

                  {avatarUrl ? (
                    <Pressable
                      onPress={() => {
                        setAvatarUrl(null)
                        setUrlInput('')
                      }}
                      style={({ pressed }) => ({
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 5,
                        borderRadius: 999,
                        backgroundColor: colors.dangerSoft,
                        paddingHorizontal: 14,
                        paddingVertical: 7,
                        opacity: pressed ? 0.8 : 1,
                      })}
                    >
                      <Ionicons color={colors.danger} name="trash-outline" size={14} />
                      <Text style={[typography.label, { fontSize: 12, color: colors.danger }]}>
                        Remove
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
              </View>

              {/* Optional HTTPS Image URL */}
              <View style={{ gap: 6 }}>
                <Text style={[typography.label, { fontSize: 12, color: colors.textSecondary }]}>
                  Or paste an HTTPS profile image URL
                </Text>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <TextInput
                    autoCapitalize="none"
                    autoCorrect={false}
                    style={[
                      typography.body,
                      {
                        flex: 1,
                        borderRadius: 12,
                        borderWidth: 1,
                        borderColor: colors.divider,
                        backgroundColor: colors.searchFill,
                        paddingHorizontal: 12,
                        paddingVertical: 9,
                        fontSize: 13,
                        color: colors.textPrimary,
                      },
                    ]}
                    placeholder="https://..."
                    placeholderTextColor={colors.textMuted}
                    value={urlInput}
                    onChangeText={setUrlInput}
                  />
                  <Pressable
                    onPress={() => {
                      const trimmed = urlInput.trim()
                      if (trimmed.startsWith('https://')) {
                        setAvatarUrl(trimmed)
                        setErrorMsg(null)
                      } else if (!trimmed) {
                        setAvatarUrl(null)
                      } else {
                        setErrorMsg('Image URL must start with https://')
                      }
                    }}
                    style={{
                      borderRadius: 12,
                      borderWidth: 1,
                      borderColor: colors.divider,
                      backgroundColor: colors.elevated,
                      paddingHorizontal: 14,
                      justifyContent: 'center',
                    }}
                  >
                    <Text style={[typography.label, { fontSize: 12, color: colors.textStrong }]}>
                      Apply
                    </Text>
                  </Pressable>
                </View>
              </View>

              {/* Display Name */}
              <View style={{ gap: 6 }}>
                <Text style={[typography.label, { fontSize: 12, color: colors.textSecondary }]}>
                  Display Name
                </Text>
                <TextInput
                  maxLength={40}
                  style={[
                    typography.body,
                    {
                      borderRadius: 12,
                      borderWidth: 1,
                      borderColor: colors.divider,
                      backgroundColor: colors.searchFill,
                      paddingHorizontal: 14,
                      paddingVertical: 10,
                      fontSize: 15,
                      color: colors.textPrimary,
                    },
                  ]}
                  placeholder="Your display name"
                  placeholderTextColor={colors.textMuted}
                  value={displayName}
                  onChangeText={setDisplayName}
                />
              </View>

              {/* Bio / Description */}
              <View style={{ gap: 6 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <Text style={[typography.label, { fontSize: 12, color: colors.textSecondary }]}>
                    Bio / Description
                  </Text>
                  <Text style={[typography.numericTabular, { fontSize: 11, color: colors.textMuted }]}>
                    {bio.length}/160
                  </Text>
                </View>
                <TextInput
                  maxLength={160}
                  multiline
                  textAlignVertical="top"
                  style={[
                    typography.body,
                    {
                      minHeight: 80,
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
                  placeholder="Add a short bio about what you trade or build on Solana…"
                  placeholderTextColor={colors.textMuted}
                  value={bio}
                  onChangeText={setBio}
                />
              </View>

              {errorMsg ? (
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 8,
                    borderRadius: 12,
                    borderWidth: 1,
                    borderColor: colors.danger,
                    backgroundColor: colors.dangerSoft,
                    paddingHorizontal: 12,
                    paddingVertical: 9,
                  }}
                >
                  <Ionicons color={colors.danger} name="alert-circle-outline" size={16} />
                  <Text style={[typography.bodySmall, { flex: 1, color: colors.danger }]}>
                    {errorMsg}
                  </Text>
                </View>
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
                  {busy ? 'Saving Profile…' : 'Save Changes'}
                </Text>
              </Pressable>
            </ScrollView>
          </View>
        </View>
      </Modal>

      <CameraAvatarCaptureModal
        visible={cameraOpen}
        initialFacing="front"
        onClose={() => setCameraOpen(false)}
        onCapture={(dataUri) => {
          setAvatarUrl(dataUri)
          setUrlInput('')
          setErrorMsg(null)
        }}
      />
    </>
  )
}
