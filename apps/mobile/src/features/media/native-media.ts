import { Platform } from 'react-native'
import { requireOptionalNativeModule } from 'expo'
import type { AudioPlayer, AudioStatus, RecordingOptions } from 'expo-audio'

export const VOICE_MAX_DURATION_MS = 60_000
export const VOICE_MIN_DURATION_MS = 400
export const VOICE_MAX_BYTES = 2 * 1024 * 1024
export const FILE_MAX_BYTES = 5 * 1024 * 1024

export const DEV_APK_MEDIA_FALLBACK =
  'Voice messages and file sharing arrive in the v1.1.0 release build'

const ALLOWED_DOCUMENT_MIMES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'text/plain',
  'text/csv',
]

const BLOCKED_EXTENSIONS = ['.apk', '.exe', '.js', '.mjs', '.cjs', '.html', '.htm', '.svg']

// MPEG-4 / AAC mono 64kbps: ~480 KB for a full 60s voice note (well under 2 MB cap)
const VYRONA_VOICE_OPTIONS: RecordingOptions = {
  extension: '.m4a',
  sampleRate: 44100,
  numberOfChannels: 1,
  bitRate: 64000,
  isMeteringEnabled: false,
  android: {
    extension: '.m4a',
    sampleRate: 44100,
    outputFormat: 'mpeg4',
    audioEncoder: 'aac',
    maxFileSize: VOICE_MAX_BYTES,
  },
  ios: {
    extension: '.m4a',
    sampleRate: 44100,
    outputFormat: 'aac ',
    audioQuality: 64,
  },
  web: {
    mimeType: 'audio/mp4',
    bitsPerSecond: 64000,
  },
}

const ANDROID_FLAT_VOICE_OPTIONS = {
  extension: '.m4a',
  sampleRate: 44100,
  numberOfChannels: 1,
  bitRate: 64000,
  isMeteringEnabled: false,
  outputFormat: 'mpeg4',
  audioEncoder: 'aac',
  maxFileSize: VOICE_MAX_BYTES,
}

export function isNativeAudioAvailable(): boolean {
  return Boolean(requireOptionalNativeModule('ExpoAudio'))
}

export function isNativeDocumentPickerAvailable(): boolean {
  return Boolean(requireOptionalNativeModule('ExpoDocumentPicker'))
}

function isMissingNativeError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '')
  return (
    msg.includes('Cannot find native module') ||
    msg.includes('ExpoAudio') ||
    msg.includes('ExpoDocumentPicker')
  )
}

/**
 * Reads a local Android file:// or content:// URI into a native Blob via XMLHttpRequest.
 * React Native Android BlobModule ONLY supports non-http(s) URIs when responseType === 'blob'.
 */
export function readLocalUriAsBlob(uri: string): Promise<Blob> {
  const normalizedUri = uri.startsWith('/') ? `file://${uri}` : uri
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.onload = () => {
      if (xhr.response && typeof (xhr.response as Blob).size === 'number') {
        resolve(xhr.response as Blob)
      } else {
        reject(new Error('Could not read file bytes from device.'))
      }
    }
    xhr.onerror = () => {
      reject(new Error('Failed to read local file from device storage.'))
    }
    xhr.responseType = 'blob'
    xhr.open('GET', normalizedUri, true)
    xhr.send(null)
  })
}

export interface RecordedVoiceNote {
  uri: string
  durationMs: number
  sizeBytes: number
  mimeType: string
  fileName: string
  bytes: Blob
}

export interface VoiceRecordingHandle {
  stopAndCollect: () => Promise<
    | { status: 'ok'; note: RecordedVoiceNote }
    | { status: 'too_short' }
    | { status: 'error'; message: string }
  >
  cancel: () => Promise<void>
}

export type StartVoiceRecordingResult =
  | { status: 'recording'; handle: VoiceRecordingHandle }
  | { status: 'denied'; message: string }
  | { status: 'unavailable'; message: string }
  | { status: 'error'; message: string }

export async function startVoiceRecordingSession(): Promise<StartVoiceRecordingResult> {
  if (!isNativeAudioAvailable()) {
    return { status: 'unavailable', message: DEV_APK_MEDIA_FALLBACK }
  }

  try {
    // Pause any active voice playback before opening the microphone
    stopActiveVoicePlayback()

    const ExpoAudio = await import('expo-audio')
    const currentPerm = await ExpoAudio.getRecordingPermissionsAsync()
    let granted = currentPerm.granted
    if (!granted) {
      const requested = await ExpoAudio.requestRecordingPermissionsAsync()
      granted = requested.granted
    }

    if (!granted) {
      return {
        status: 'denied',
        message: 'Microphone access was denied. Enable it in Android Settings to send voice notes.',
      }
    }

    await ExpoAudio.setAudioModeAsync({
      allowsRecording: true,
      playsInSilentMode: true,
      shouldPlayInBackground: false,
      allowsBackgroundRecording: false,
      interruptionMode: 'doNotMix',
    })

    const nativeOpts = (
      Platform.OS === 'android' ? ANDROID_FLAT_VOICE_OPTIONS : VYRONA_VOICE_OPTIONS
    ) as unknown as RecordingOptions
    const recorder = new ExpoAudio.AudioModule.AudioRecorder(nativeOpts)
    await recorder.prepareToRecordAsync(nativeOpts)
    const startedAt = Date.now()
    recorder.record({ forDuration: VOICE_MAX_DURATION_MS / 1000 })

    let finished = false

    const releaseRecorder = () => {
      try {
        recorder.release()
      } catch {
        // Ignore already-released native object
      }
    }

    const handle: VoiceRecordingHandle = {
      stopAndCollect: async () => {
        if (finished) return { status: 'error', message: 'Recording already finished.' }
        finished = true
        try {
          const statusBeforeStop = recorder.getStatus()
          const stopStatus = (await recorder.stop()) as { url?: string | null; durationMillis?: number } | void
          const durationMs = Math.min(
            VOICE_MAX_DURATION_MS,
            Math.max(
              stopStatus?.durationMillis || 0,
              statusBeforeStop.durationMillis || 0,
              Date.now() - startedAt,
            ),
          )
          const uri = (stopStatus?.url || recorder.uri || statusBeforeStop.url || '').trim()
          releaseRecorder()

          if (!uri || durationMs < VOICE_MIN_DURATION_MS) {
            return { status: 'too_short' }
          }

          // Allow MediaRecorder a brief moment to finalize the m4a header on slower flash storage
          await new Promise((r) => setTimeout(r, 60))

          const blob = await readLocalUriAsBlob(uri)
          if (blob.size <= 0) {
            return { status: 'too_short' }
          }
          if (blob.size > VOICE_MAX_BYTES) {
            return { status: 'error', message: 'Voice note exceeded the 2 MB size limit.' }
          }

          return {
            status: 'ok',
            note: {
              uri,
              durationMs: Math.round(durationMs),
              sizeBytes: blob.size,
              mimeType: 'audio/mp4',
              fileName: `voice-${Date.now()}.m4a`,
              bytes: blob,
            },
          }
        } catch (err) {
          releaseRecorder()
          return {
            status: 'error',
            message: err instanceof Error ? err.message : 'Could not finish voice recording.',
          }
        }
      },
      cancel: async () => {
        if (finished) return
        finished = true
        try {
          await recorder.stop()
        } catch {
          // Ignore stop errors on cancel
        } finally {
          releaseRecorder()
        }
      },
    }

    return { status: 'recording', handle }
  } catch (err) {
    if (isMissingNativeError(err)) {
      return { status: 'unavailable', message: DEV_APK_MEDIA_FALLBACK }
    }
    return {
      status: 'error',
      message: err instanceof Error ? err.message : 'Could not start microphone recording.',
    }
  }
}

export interface PickedDocumentFile {
  uri: string
  fileName: string
  mimeType: string
  sizeBytes: number
  bytes: Blob
}

export type PickDocumentResult =
  | { status: 'ok'; file: PickedDocumentFile }
  | { status: 'cancelled' }
  | { status: 'unavailable'; message: string }
  | { status: 'error'; message: string }

function guessMimeFromName(name: string): string {
  const lower = name.toLowerCase()
  if (lower.endsWith('.pdf')) return 'application/pdf'
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg'
  if (lower.endsWith('.png')) return 'image/png'
  if (lower.endsWith('.webp')) return 'image/webp'
  if (lower.endsWith('.csv')) return 'text/csv'
  if (lower.endsWith('.txt')) return 'text/plain'
  return ''
}

export async function pickDocumentForChat(): Promise<PickDocumentResult> {
  if (!isNativeDocumentPickerAvailable()) {
    return { status: 'unavailable', message: DEV_APK_MEDIA_FALLBACK }
  }

  try {
    const DocumentPicker = await import('expo-document-picker')
    const picked = await DocumentPicker.getDocumentAsync({
      type: ALLOWED_DOCUMENT_MIMES,
      copyToCacheDirectory: true,
      multiple: false,
    })

    if (picked.canceled || !picked.assets?.[0]) {
      return { status: 'cancelled' }
    }

    const asset = picked.assets[0]
    const fileName = asset.name?.trim() || 'file'
    const lowerName = fileName.toLowerCase()
    if (BLOCKED_EXTENSIONS.some((ext) => lowerName.endsWith(ext))) {
      return {
        status: 'error',
        message: 'Executable and script files (.apk, .exe, .js, .html, .svg) are not allowed.',
      }
    }

    if (typeof asset.size === 'number' && asset.size > FILE_MAX_BYTES) {
      return { status: 'error', message: 'File exceeds the 5 MB limit.' }
    }

    const rawMime = (asset.mimeType ?? '').split(';')[0]!.trim().toLowerCase()
    const mimeType = ALLOWED_DOCUMENT_MIMES.includes(rawMime) ? rawMime : guessMimeFromName(fileName)
    if (!mimeType || !ALLOWED_DOCUMENT_MIMES.includes(mimeType)) {
      return {
        status: 'error',
        message: 'Unsupported file type. Allowed: PDF, JPEG, PNG, WebP, TXT, or CSV.',
      }
    }

    const blob = await readLocalUriAsBlob(asset.uri)
    if (blob.size <= 0) {
      return { status: 'error', message: 'Selected file is empty.' }
    }
    if (blob.size > FILE_MAX_BYTES) {
      return { status: 'error', message: 'File exceeds the 5 MB limit.' }
    }

    return {
      status: 'ok',
      file: {
        uri: asset.uri,
        fileName,
        mimeType,
        sizeBytes: blob.size,
        bytes: blob,
      },
    }
  } catch (err) {
    if (isMissingNativeError(err)) {
      return { status: 'unavailable', message: DEV_APK_MEDIA_FALLBACK }
    }
    return {
      status: 'error',
      message: err instanceof Error ? err.message : 'Could not open file picker.',
    }
  }
}

// =============================================================================
// Single-Active-Player Voice Note Coordinator
// =============================================================================

export interface VoicePlaybackState {
  activeMessageId: string | null
  isPlaying: boolean
  isBuffering: boolean
  positionMs: number
  durationMs: number
  error: string | null
}

type PlaybackListener = (state: VoicePlaybackState) => void

let currentPlayer: AudioPlayer | null = null
let currentSub: { remove: () => void } | null = null
let currentState: VoicePlaybackState = {
  activeMessageId: null,
  isPlaying: false,
  isBuffering: false,
  positionMs: 0,
  durationMs: 0,
  error: null,
}

const playbackListeners = new Set<PlaybackListener>()

function emitPlaybackState(next: VoicePlaybackState) {
  currentState = next
  for (const listener of playbackListeners) {
    listener(next)
  }
}

export function subscribeVoicePlayback(listener: PlaybackListener): () => void {
  playbackListeners.add(listener)
  listener(currentState)
  return () => {
    playbackListeners.delete(listener)
  }
}

export function stopActiveVoicePlayback(): void {
  try {
    currentSub?.remove()
  } catch {
    // Ignore
  }
  currentSub = null

  if (currentPlayer) {
    try {
      currentPlayer.pause()
      currentPlayer.remove()
    } catch {
      // Ignore already-released player
    }
    currentPlayer = null
  }

  emitPlaybackState({
    activeMessageId: null,
    isPlaying: false,
    isBuffering: false,
    positionMs: 0,
    durationMs: 0,
    error: null,
  })
}

export async function toggleVoiceNotePlayback(params: {
  messageId: string
  signedUrl: string
  fallbackDurationMs: number
  onUrlError?: () => void
}): Promise<{ ok: true } | { ok: false; message: string }> {
  if (!isNativeAudioAvailable()) {
    return { ok: false, message: DEV_APK_MEDIA_FALLBACK }
  }

  // Toggle pause/resume if this message is already active
  if (currentState.activeMessageId === params.messageId && currentPlayer) {
    if (currentState.isPlaying) {
      currentPlayer.pause()
      emitPlaybackState({ ...currentState, isPlaying: false })
    } else {
      if (
        currentState.durationMs > 0 &&
        currentState.positionMs >= currentState.durationMs - 150
      ) {
        await currentPlayer.seekTo(0).catch(() => {})
      }
      currentPlayer.play()
      emitPlaybackState({ ...currentState, isPlaying: true, error: null })
    }
    return { ok: true }
  }

  // Stop any previously active voice note so only one plays at a time
  stopActiveVoicePlayback()

  try {
    const ExpoAudio = await import('expo-audio')
    await ExpoAudio.setAudioModeAsync({
      allowsRecording: false,
      playsInSilentMode: true,
      shouldPlayInBackground: false,
      interruptionMode: 'doNotMix',
    })

    const player = ExpoAudio.createAudioPlayer(params.signedUrl, { updateInterval: 150 })
    currentPlayer = player

    emitPlaybackState({
      activeMessageId: params.messageId,
      isPlaying: true,
      isBuffering: true,
      positionMs: 0,
      durationMs: params.fallbackDurationMs,
      error: null,
    })

    let didInvokeUrlError = false
    currentSub = player.addListener('playbackStatusUpdate', (status: AudioStatus) => {
      if (currentPlayer !== player) return

      if (status.error) {
        const errMsg = status.error
        stopActiveVoicePlayback()
        emitPlaybackState({
          activeMessageId: params.messageId,
          isPlaying: false,
          isBuffering: false,
          positionMs: 0,
          durationMs: params.fallbackDurationMs,
          error: errMsg,
        })
        if (!didInvokeUrlError) {
          didInvokeUrlError = true
          params.onUrlError?.()
        }
        return
      }

      const durationMs =
        status.duration > 0 ? Math.round(status.duration * 1000) : params.fallbackDurationMs
      const positionMs = status.didJustFinish
        ? 0
        : Math.max(0, Math.round((status.currentTime || 0) * 1000))

      emitPlaybackState({
        activeMessageId: params.messageId,
        isPlaying: status.didJustFinish ? false : Boolean(status.playing),
        isBuffering: Boolean(status.isBuffering),
        positionMs,
        durationMs,
        error: null,
      })

      if (status.didJustFinish) {
        void player.seekTo(0).catch(() => {})
      }
    })

    player.play()
    return { ok: true }
  } catch (err) {
    stopActiveVoicePlayback()
    if (isMissingNativeError(err)) {
      return { ok: false, message: DEV_APK_MEDIA_FALLBACK }
    }
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'Could not play voice message.',
    }
  }
}

export function formatDurationClock(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000))
  const mins = Math.floor(totalSec / 60)
  const secs = totalSec % 60
  return `${mins}:${secs.toString().padStart(2, '0')}`
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  if (bytes < 1024) return `${Math.round(bytes)} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}
