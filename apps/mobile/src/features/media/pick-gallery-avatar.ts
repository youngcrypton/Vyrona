import { requireOptionalNativeModule } from 'expo'

export const MAX_AVATAR_DATA_URI_CHARS = 360_000

const DEV_APK_FALLBACK_MESSAGE =
  'Gallery picker is ready in the M6 release APK — use Take Photo or Image URL in this dev build'

export type PickGalleryAvatarResult =
  | { status: 'ok'; dataUri: string }
  | { status: 'cancelled' }
  | { status: 'error'; message: string }

function isMissingNativeModuleError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '')
  return (
    msg.includes('Cannot find native module') ||
    msg.includes('ExponentImagePicker') ||
    msg.includes('ExpoImageManipulator')
  )
}

/**
 * Opens the Android photo library with a 1:1 square cropper, resizes to 256x256 JPEG,
 * and returns a base64 data URI well under MAX_AVATAR_DATA_URI_CHARS.
 * Degrades gracefully when run inside an older dev APK lacking the new native modules.
 */
export async function pickGalleryAvatar(): Promise<PickGalleryAvatarResult> {
  if (
    !requireOptionalNativeModule('ExponentImagePicker') ||
    !requireOptionalNativeModule('ExpoImageManipulator')
  ) {
    return { status: 'error', message: DEV_APK_FALLBACK_MESSAGE }
  }

  try {
    const [ImagePicker, ImageManipulatorModule] = await Promise.all([
      import('expo-image-picker'),
      import('expo-image-manipulator'),
    ])

    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync()
    if (!permission.granted) {
      return { status: 'cancelled' }
    }

    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.7,
    })

    if (picked.canceled || !picked.assets?.[0]?.uri) {
      return { status: 'cancelled' }
    }

    const { ImageManipulator, SaveFormat } = ImageManipulatorModule
    const rendered = await ImageManipulator.manipulate(picked.assets[0].uri)
      .resize({ width: 256, height: 256 })
      .renderAsync()

    let saved = await rendered.saveAsync({
      format: SaveFormat.JPEG,
      compress: 0.65,
      base64: true,
    })

    if (!saved.base64) {
      return { status: 'error', message: 'Could not read the selected image. Please try another photo.' }
    }

    let dataUri = `data:image/jpeg;base64,${saved.base64}`
    if (dataUri.length > MAX_AVATAR_DATA_URI_CHARS) {
      saved = await rendered.saveAsync({
        format: SaveFormat.JPEG,
        compress: 0.45,
        base64: true,
      })
      if (!saved.base64) {
        return { status: 'error', message: 'Selected photo is too large. Please try another image.' }
      }
      dataUri = `data:image/jpeg;base64,${saved.base64}`
    }

    if (dataUri.length > MAX_AVATAR_DATA_URI_CHARS) {
      return { status: 'error', message: 'Selected photo exceeded size limit. Please choose a smaller image.' }
    }

    return { status: 'ok', dataUri }
  } catch (err) {
    if (isMissingNativeModuleError(err)) {
      return { status: 'error', message: DEV_APK_FALLBACK_MESSAGE }
    }
    return {
      status: 'error',
      message: err instanceof Error ? err.message : 'Could not open photo gallery.',
    }
  }
}
