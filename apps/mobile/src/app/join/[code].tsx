import Ionicons from '@expo/vector-icons/Ionicons'
import { useQueryClient } from '@tanstack/react-query'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useEffect, useState } from 'react'
import { ActivityIndicator, Pressable, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

import { useVyronaAuth } from '@/features/auth/auth-context'
import { joinRoomByInviteCode } from '@/lib/api'
import { setPendingInviteCode } from '@/lib/drafts'
import { useVyronaTheme } from '@/theme/vyrona-theme'

export default function JoinInviteRouteScreen() {
  const router = useRouter()
  const queryClient = useQueryClient()
  const { code } = useLocalSearchParams<{ code: string }>()
  const inviteCode = typeof code === 'string' ? code.trim() : ''
  const { isRestoring, isSigningIn, signInWithSiws, token } = useVyronaAuth()
  const { colors, typography } = useVyronaTheme()

  const [joining, setJoining] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  useEffect(() => {
    if (isRestoring) return
    if (!token) {
      if (inviteCode) setPendingInviteCode(inviteCode)
      router.replace('/auth')
      return
    }
    if (!inviteCode) return
    let active = true
    async function joinNow() {
      setJoining(true)
      setErrorMsg(null)
      try {
        const res = await joinRoomByInviteCode(token!, inviteCode)
        await queryClient.invalidateQueries({ queryKey: ['rooms'] })
        if (active) {
          router.replace(`/room/${res.room.id}`)
        }
      } catch (err) {
        if (active) {
          setErrorMsg(err instanceof Error ? err.message : 'Invite link is invalid or expired.')
        }
      } finally {
        if (active) setJoining(false)
      }
    }
    void joinNow()
    return () => {
      active = false
    }
  }, [inviteCode, isRestoring, queryClient, router, token])

  return (
    <SafeAreaView
      style={{
        flex: 1,
        backgroundColor: colors.page,
        alignItems: 'center',
        justifyContent: 'center',
        padding: 24,
        gap: 14,
      }}
    >
      <View
        style={{
          width: 64,
          height: 64,
          borderRadius: 999,
          backgroundColor: colors.tabActiveFill,
          borderWidth: 1,
          borderColor: colors.outgoingBubbleBorder,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Ionicons color={colors.primary} name="link-outline" size={28} />
      </View>

      <Text style={[typography.title, { color: colors.textStrong, textAlign: 'center' }]}>
        {joining ? 'Joining Vyrona Room…' : 'Vyrona Room Invite'}
      </Text>

      <Text style={[typography.numericTabular, { fontSize: 13, color: colors.signalMint }]}>
        {inviteCode || 'Missing invite code'}
      </Text>

      {joining || isRestoring ? (
        <ActivityIndicator color={colors.primary} size="large" />
      ) : !token ? (
        <View style={{ width: '100%', gap: 10, marginTop: 6 }}>
          <Text style={[typography.bodySmall, { textAlign: 'center', color: colors.textSecondary }]}>
            Sign in with your Solana wallet to join this community.
          </Text>
          <Pressable
            disabled={isSigningIn}
            onPress={() => void signInWithSiws()}
            style={({ pressed }) => ({
              height: 48,
              borderRadius: 999,
              backgroundColor: pressed ? colors.primaryHover : colors.primary,
              alignItems: 'center',
              justifyContent: 'center',
              opacity: isSigningIn ? 0.7 : 1,
            })}
          >
            <Text style={[typography.label, { fontSize: 15, color: colors.onPrimary }]}>
              {isSigningIn ? 'Opening Solana Wallet…' : 'Sign In & Join Room'}
            </Text>
          </Pressable>
        </View>
      ) : errorMsg ? (
        <Text style={[typography.bodySmall, { textAlign: 'center', color: colors.danger }]}>
          {errorMsg}
        </Text>
      ) : null}

      <Pressable onPress={() => router.replace(token ? '/(tabs)' : '/auth')} style={{ padding: 10 }}>
        <Text style={[typography.label, { color: colors.textSecondary }]}>
          {token ? 'Back to Chats' : 'Back to Sign In'}
        </Text>
      </Pressable>
    </SafeAreaView>
  )
}
