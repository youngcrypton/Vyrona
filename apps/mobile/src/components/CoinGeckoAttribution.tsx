import Ionicons from '@expo/vector-icons/Ionicons'
import * as Linking from 'expo-linking'
import { Image, Pressable, Text, View } from 'react-native'

import { useVyronaTheme } from '@/theme/vyrona-theme'

const COINGECKO_API_DARK = require('../../assets/brand/coingecko-api-dark.png')
const COINGECKO_API_LIGHT = require('../../assets/brand/coingecko-api-light.png')
const GECKOTERMINAL_DARK = require('../../assets/brand/geckoterminal-dark.png')
const GECKOTERMINAL_LIGHT = require('../../assets/brand/geckoterminal-light.png')

export function CoinGeckoAttribution({
  source = 'geckoterminal',
  label,
  url,
  compact = false,
}: {
  source?: 'coingecko' | 'geckoterminal'
  label?: string
  url?: string
  compact?: boolean
}) {
  const { colors, isDay, typography } = useVyronaTheme()
  const isMarket = source === 'coingecko'
  const resolvedLabel =
    label ?? (isMarket ? 'Powered by Coingecko API' : 'On-chain data provided by GeckoTerminal')
  const resolvedUrl =
    url ??
    (isMarket
      ? 'https://www.coingecko.com/en/api/?utm_source=vyrona&utm_medium=referral'
      : 'https://www.geckoterminal.com/?utm_source=vyrona&utm_medium=referral')

  // Brand Kit Compliance: Official Combination Mark rendered at >= 120px width
  const markWidth = compact ? 124 : 138
  const markHeight = compact ? 23 : 26

  const logoSource = isMarket
    ? isDay
      ? COINGECKO_API_LIGHT
      : COINGECKO_API_DARK
    : isDay
      ? GECKOTERMINAL_LIGHT
      : GECKOTERMINAL_DARK

  return (
    <Pressable
      onPress={() => void Linking.openURL(resolvedUrl)}
      style={({ pressed }) => ({
        marginTop: 10,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        borderRadius: 12,
        borderWidth: 1,
        borderColor: colors.divider,
        backgroundColor: colors.elevated,
        paddingHorizontal: 12,
        paddingVertical: 8,
        opacity: pressed ? 0.8 : 1,
      })}
    >
      <View style={{ flex: 1, gap: 4, paddingRight: 8 }}>
        <Text
          style={[
            typography.bodySmall,
            { fontSize: 10, lineHeight: 14, color: colors.textSecondary },
          ]}
        >
          {resolvedLabel}
        </Text>
        <Image
          source={logoSource}
          style={{ width: markWidth, height: markHeight }}
          resizeMode="contain"
          accessibilityLabel={resolvedLabel}
        />
      </View>
      <Ionicons color={colors.signalMint} name="open-outline" size={14} />
    </Pressable>
  )
}
