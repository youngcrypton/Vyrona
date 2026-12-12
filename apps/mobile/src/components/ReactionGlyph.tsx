import { Image, Text, type ImageSourcePropType } from 'react-native'

export const CURATED_REACTION_KEYS = [
  '❤️',
  '🔥',
  '👍',
  '👏',
  '🎉',
  '💯',
  '👀',
  '🐳',
  '🏆',
  '⚡',
] as const

export type CuratedReactionKey = (typeof CURATED_REACTION_KEYS)[number]

const REACTION_ASSET_MAP: Record<string, ImageSourcePropType> = {
  '❤️': require('../../assets/reactions/heart.png'),
  '❤': require('../../assets/reactions/heart.png'),
  '🔥': require('../../assets/reactions/fire.png'),
  '👍': require('../../assets/reactions/thumbs_up.png'),
  '👏': require('../../assets/reactions/clap.png'),
  '🎉': require('../../assets/reactions/party.png'),
  '💯': require('../../assets/reactions/hundred.png'),
  '👀': require('../../assets/reactions/eyes.png'),
  '🐳': require('../../assets/reactions/whale.png'),
  '🏆': require('../../assets/reactions/trophy.png'),
  '⚡': require('../../assets/reactions/zap.png'),
}

const REACTION_LABELS: Record<string, string> = {
  '❤️': 'Heart',
  '🔥': 'Fire',
  '👍': 'Thumbs up',
  '👏': 'Clap',
  '🎉': 'Celebrate',
  '💯': 'Hundred',
  '👀': 'Eyes',
  '🐳': 'Whale',
  '🏆': 'Trophy',
  '⚡': 'Lightning',
}

export function ReactionGlyph({ emoji, size = 16 }: { emoji: string; size?: number }) {
  const asset = REACTION_ASSET_MAP[emoji]
  if (asset) {
    return (
      <Image
        source={asset}
        style={{ width: size, height: size }}
        resizeMode="contain"
        accessibilityLabel={REACTION_LABELS[emoji] ?? 'Reaction'}
      />
    )
  }

  // Graceful fallback only if an older/custom reaction key exists in DB
  return <Text style={{ fontSize: Math.max(12, size - 2), lineHeight: size + 2 }}>{emoji}</Text>
}
