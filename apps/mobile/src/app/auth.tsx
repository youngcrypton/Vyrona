import { useRouter } from 'expo-router'
import { Image, Pressable, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

import { useVyronaAuth } from '@/features/auth/auth-context'
import { consumePendingInviteCode } from '@/lib/drafts'
import { useVyronaTheme } from '@/theme/vyrona-theme'

const VYRONA_LOGO_DARK = require('../../assets/brand/vyrona-logo-dark.png')
const VYRONA_LOGO_LIGHT = require('../../assets/brand/vyrona-logo-light.png')

export default function AuthGateScreen() {
  const router = useRouter()
  const { authError, isSigningIn, signInWithSiws } = useVyronaAuth()
  const { colors, isDay, typography } = useVyronaTheme()

  async function handleSiwsConnect() {
    const ok = await signInWithSiws()
    if (ok) {
      const pendingInvite = consumePendingInviteCode()
      if (pendingInvite) {
        router.replace({ pathname: '/join/[code]', params: { code: pendingInvite } })
      } else {
        router.replace('/(tabs)')
      }
    }
  }

  return (
    <SafeAreaView
      style={{
        flex: 1,
        justifyContent: 'space-between',
        backgroundColor: colors.page,
        paddingHorizontal: 24,
        paddingVertical: 28,
      }}
    >
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 18 }}>
        <View
          style={{
            width: 96,
            height: 96,
            borderRadius: 26,
            overflow: 'hidden',
            borderWidth: 1,
            borderColor: colors.divider,
            backgroundColor: colors.surface,
          }}
        >
          <Image
            source={isDay ? VYRONA_LOGO_LIGHT : VYRONA_LOGO_DARK}
            style={{ width: 96, height: 96 }}
            resizeMode="cover"
            accessibilityLabel="Vyrona Logo"
          />
        </View>

        <View style={{ alignItems: 'center', gap: 8 }}>
          <Text
            style={[
              typography.display,
              { color: colors.textStrong, letterSpacing: -0.3 },
            ]}
          >
            Vyrona
          </Text>
          <Text
            style={[
              typography.body,
              {
                maxWidth: 300,
                textAlign: 'center',
                color: colors.textSecondary,
                lineHeight: 22,
              },
            ]}
          >
            Fast crypto chats with verified humans and live CoinGecko token cards.
          </Text>
        </View>
      </View>

      <View style={{ gap: 12 }}>
        {authError ? (
          <View
            style={{
              borderRadius: 12,
              borderWidth: 1,
              borderColor: colors.dangerBorder,
              backgroundColor: colors.dangerSoft,
              paddingHorizontal: 14,
              paddingVertical: 10,
            }}
          >
            <Text
              style={[
                typography.bodySmall,
                { textAlign: 'center', color: colors.danger },
              ]}
            >
              {authError}
            </Text>
          </View>
        ) : null}

        <Pressable
          disabled={isSigningIn}
          onPress={() => void handleSiwsConnect()}
          style={({ pressed }) => ({
            height: 48,
            borderRadius: 999,
            backgroundColor: pressed ? colors.primaryHover : colors.primary,
            alignItems: 'center',
            justifyContent: 'center',
            opacity: isSigningIn ? 0.7 : 1,
          })}
        >
          <Text
            style={[
              typography.label,
              { fontSize: 15, color: colors.onPrimary },
            ]}
          >
            {isSigningIn ? 'Opening Solana Wallet…' : 'Sign In with Solana Wallet'}
          </Text>
        </Pressable>

        <Text
          style={[
            typography.bodySmall,
            {
              marginTop: 4,
              fontSize: 12,
              lineHeight: 17,
              textAlign: 'center',
              color: colors.textMuted,
            },
          ]}
        >
          No phone number needed · TLS encrypted-at-rest cloud chat (Stage 2 E2EE planned)
        </Text>
      </View>
    </SafeAreaView>
  )
}
