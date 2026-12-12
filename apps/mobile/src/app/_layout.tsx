import '../global.css'

import { Stack, useGlobalSearchParams, useRouter, useSegments } from 'expo-router'
import { useEffect } from 'react'
import { ActivityIndicator, View } from 'react-native'

import { VyronaAlertListener } from '@/features/alerts/useAlertNotifications'
import { useVyronaAuth } from '@/features/auth/auth-context'
import { AppProviders } from '@/features/core/data-access/app-providers'
import { consumePendingInviteCode, setPendingInviteCode } from '@/lib/drafts'
import { useVyronaTheme } from '@/theme/vyrona-theme'

function RootStackNavigator() {
  const router = useRouter()
  const segments = useSegments()
  const params = useGlobalSearchParams<{ code?: string }>()
  const { isRestoring, token, user } = useVyronaAuth()
  const { colors } = useVyronaTheme()

  const isAuthenticated = Boolean(token && user)
  const firstSegment = segments[0]

  useEffect(() => {
    if (isRestoring) return

    if (!isAuthenticated) {
      if (firstSegment === 'join') {
        const inviteCode = typeof params.code === 'string' ? params.code.trim() : ''
        if (inviteCode) {
          setPendingInviteCode(inviteCode)
        }
        router.replace('/auth')
        return
      }
      if (firstSegment !== 'auth') {
        router.replace('/auth')
      }
      return
    }

    if (firstSegment === 'auth') {
      const pendingInvite = consumePendingInviteCode()
      if (pendingInvite) {
        router.replace({ pathname: '/join/[code]', params: { code: pendingInvite } })
      } else {
        router.replace('/(tabs)')
      }
    }
  }, [firstSegment, isAuthenticated, isRestoring, params.code, router])

  if (isRestoring) {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: colors.page,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <ActivityIndicator color={colors.primary} size="large" />
      </View>
    )
  }

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.page },
      }}
    >
      <Stack.Screen name="(tabs)" />
      <Stack.Screen
        name="auth"
        options={{
          headerShown: false,
          gestureEnabled: false,
          animation: 'fade',
        }}
      />
      <Stack.Screen
        name="room/[id]"
        options={{
          headerShown: false,
        }}
      />
      <Stack.Screen
        name="token/[id]"
        options={{
          presentation: 'modal',
          headerShown: false,
        }}
      />
      <Stack.Screen
        name="scanner"
        options={{
          presentation: 'modal',
          headerShown: false,
        }}
      />
      <Stack.Screen
        name="join/[code]"
        options={{
          presentation: 'modal',
          headerShown: false,
        }}
      />
    </Stack>
  )
}

export default function RootLayout() {
  return (
    <AppProviders>
      <VyronaAlertListener />
      <RootStackNavigator />
    </AppProviders>
  )
}
