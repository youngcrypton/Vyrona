import { StatusBar } from 'expo-status-bar'
import * as SystemUI from 'expo-system-ui'
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Platform, type TextStyle } from 'react-native'
import { createMMKV, type MMKV } from 'react-native-mmkv'

export type VyronaThemeMode = 'night' | 'day'

const THEME_STORAGE_KEY = 'vyrona.theme.mode'
const ROOM_SEEN_PREFIX = 'vyrona.room.seen.'

let mmkvInstance: MMKV | null = null
try {
  mmkvInstance = createMMKV({ id: 'vyrona-prefs' })
} catch {
  mmkvInstance = null
}

function readStoredMode(): VyronaThemeMode {
  try {
    const saved = mmkvInstance?.getString(THEME_STORAGE_KEY)
    if (saved === 'day' || saved === 'night') return saved
  } catch {
    // ignore storage errors
  }
  return 'night'
}

function persistMode(mode: VyronaThemeMode): void {
  try {
    mmkvInstance?.set(THEME_STORAGE_KEY, mode)
  } catch {
    // ignore storage errors
  }
}

export function getRoomLastSeenIso(roomId: string): string | null {
  try {
    return mmkvInstance?.getString(`${ROOM_SEEN_PREFIX}${roomId}`) ?? null
  } catch {
    return null
  }
}

export function markRoomSeenNow(roomId: string, iso?: string): void {
  try {
    mmkvInstance?.set(`${ROOM_SEEN_PREFIX}${roomId}`, iso ?? new Date().toISOString())
  } catch {
    // ignore storage errors
  }
}

export function formatChatTimestamp(iso: string | null | undefined): string {
  if (!iso) return ''
  const dt = new Date(iso)
  if (Number.isNaN(dt.getTime())) return ''
  const now = new Date()
  const sameDay =
    dt.getFullYear() === now.getFullYear() &&
    dt.getMonth() === now.getMonth() &&
    dt.getDate() === now.getDate()

  if (sameDay) {
    return dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  }
  const diffDays = Math.floor((now.getTime() - dt.getTime()) / (1000 * 60 * 60 * 24))
  if (diffDays < 7) {
    return dt.toLocaleDateString([], { weekday: 'short' })
  }
  return dt.toLocaleDateString([], { month: 'short', day: 'numeric' })
}

const ROBOTO = Platform.select({ android: 'Roboto', default: undefined })

export const VYRONA_TYPOGRAPHY = {
  display: {
    fontFamily: ROBOTO,
    fontSize: 26,
    fontWeight: '700',
    lineHeight: 32,
  } satisfies TextStyle,
  title: {
    fontFamily: ROBOTO,
    fontSize: 20,
    fontWeight: '700',
    lineHeight: 26,
  } satisfies TextStyle,
  body: {
    fontFamily: ROBOTO,
    fontSize: 15,
    fontWeight: '500',
    lineHeight: 24,
  } satisfies TextStyle,
  bodyMedium: {
    fontFamily: ROBOTO,
    fontSize: 15,
    fontWeight: '600',
    lineHeight: 21,
  } satisfies TextStyle,
  label: {
    fontFamily: ROBOTO,
    fontSize: 14,
    fontWeight: '700',
    lineHeight: 20,
  } satisfies TextStyle,
  bodySmall: {
    fontFamily: ROBOTO,
    fontSize: 13,
    fontWeight: '500',
    lineHeight: 19,
  } satisfies TextStyle,
  numericTabular: {
    fontFamily: ROBOTO,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  } satisfies TextStyle,
  numericTabularMedium: {
    fontFamily: ROBOTO,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  } satisfies TextStyle,
} as const

export const VYRONA_CHROME = {
  floatingBottomNavHeight: 55,
  floatingBottomNavBottomInset: 9,
  floatingBottomNavSideInset: 12,
  floatingBottomNavActivePillWidth: 73,
  searchFieldHeight: 40,
  searchFieldSideMargin: 12,
  folderTabSelectedPillHeight: 28,
  composeFabSize: 48,
  cameraQrFabSize: 40,
  conversationFloatingCircleSize: 45,
  conversationFloatingTitleCapsuleHeight: 45,
  conversationFloatingComposerHeight: 46,
  settingsGroupedCardCornerRadius: 16,
  settingsGroupedCardSideMargin: 12,
} as const

export interface VyronaPalette {
  mode: VyronaThemeMode
  isNight: boolean
  isDay: boolean
  primary: string
  primaryHover: string
  signalMint: string
  titaniumSheen: string
  danger: string
  dangerSoft: string
  dangerBorder: string
  warning: string
  textPrimary: string
  textStrong: string
  textSecondary: string
  textMuted: string
  onPrimary: string
  onMint: string
  page: string
  recessed: string
  surface: string
  elevated: string
  searchFill: string
  divider: string
  incomingBubble: string
  outgoingBubble: string
  outgoingBubbleBorder: string
  tabActiveFill: string
  tabActiveLabel: string
  mintSoft: string
  mintBorder: string
  chatWallpaper: string
}

export const NIGHT_PALETTE: VyronaPalette = {
  mode: 'night',
  isNight: true,
  isDay: false,
  primary: '#9945FF',
  primaryHover: '#8432E8',
  signalMint: '#14F195',
  titaniumSheen: '#A8B3C5',
  danger: '#E6555E',
  dangerSoft: '#251217',
  dangerBorder: '#4F1E26',
  warning: '#F59E0B',
  textPrimary: '#E9EEF4',
  textStrong: '#E9EDF1',
  textSecondary: '#7D8B99',
  textMuted: '#828D99',
  onPrimary: '#FFFFFF',
  onMint: '#06130E',
  page: '#07080C',
  recessed: '#050608',
  surface: '#11131A',
  elevated: '#181B25',
  searchFill: '#181B25',
  divider: '#1F2330',
  incomingBubble: '#151822',
  outgoingBubble: '#241740',
  outgoingBubbleBorder: '#3B2667',
  tabActiveFill: '#22173A',
  tabActiveLabel: '#C49BFF',
  mintSoft: '#0D241C',
  mintBorder: '#1E4D3B',
  chatWallpaper: '#07080C',
}

export const DAY_PALETTE: VyronaPalette = {
  mode: 'day',
  isNight: false,
  isDay: true,
  primary: '#7C3AED',
  primaryHover: '#6D28D9',
  signalMint: '#059669',
  titaniumSheen: '#A8B3C5',
  danger: '#E6555E',
  dangerSoft: '#FEF2F2',
  dangerBorder: '#FECACA',
  warning: '#F59E0B',
  textPrimary: '#1A1D21',
  textStrong: '#000000',
  textSecondary: '#75787A',
  textMuted: '#808384',
  onPrimary: '#FFFFFF',
  onMint: '#FFFFFF',
  page: '#FFFFFF',
  recessed: '#F3F4F7',
  surface: '#FFFFFF',
  elevated: '#F3F4F7',
  searchFill: '#EFF1F5',
  divider: '#E5E7EB',
  incomingBubble: '#FFFFFF',
  outgoingBubble: '#EFE9FF',
  outgoingBubbleBorder: '#DDD0FF',
  tabActiveFill: '#F3ECFF',
  tabActiveLabel: '#7C3AED',
  mintSoft: '#E6FBF1',
  mintBorder: '#A7F3D0',
  chatWallpaper: '#ECEAF3',
}

interface VyronaThemeContextValue {
  mode: VyronaThemeMode
  isNight: boolean
  isDay: boolean
  colors: VyronaPalette
  typography: typeof VYRONA_TYPOGRAPHY
  chrome: typeof VYRONA_CHROME
  setMode: (next: VyronaThemeMode) => void
  toggleMode: () => void
}

const VyronaThemeContext = createContext<VyronaThemeContextValue | null>(null)

export function VyronaThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setModeState] = useState<VyronaThemeMode>(() => readStoredMode())

  const setMode = useCallback((next: VyronaThemeMode) => {
    setModeState(next)
    persistMode(next)
  }, [])

  const toggleMode = useCallback(() => {
    setModeState((prev) => {
      const next: VyronaThemeMode = prev === 'night' ? 'day' : 'night'
      persistMode(next)
      return next
    })
  }, [])

  const colors = mode === 'day' ? DAY_PALETTE : NIGHT_PALETTE

  useEffect(() => {
    SystemUI.setBackgroundColorAsync(colors.page).catch(() => undefined)
  }, [colors.page])

  const value = useMemo<VyronaThemeContextValue>(
    () => ({
      mode,
      isNight: mode === 'night',
      isDay: mode === 'day',
      colors,
      typography: VYRONA_TYPOGRAPHY,
      chrome: VYRONA_CHROME,
      setMode,
      toggleMode,
    }),
    [colors, mode, setMode, toggleMode],
  )

  return (
    <VyronaThemeContext.Provider value={value}>
      <StatusBar animated style={mode === 'day' ? 'dark' : 'light'} />
      {children}
    </VyronaThemeContext.Provider>
  )
}

export function useVyronaTheme(): VyronaThemeContextValue {
  const ctx = useContext(VyronaThemeContext)
  if (!ctx) {
    throw new Error('useVyronaTheme must be used inside VyronaThemeProvider')
  }
  return ctx
}
