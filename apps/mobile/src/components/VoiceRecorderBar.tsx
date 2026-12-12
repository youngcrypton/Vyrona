import { Ionicons } from '@expo/vector-icons'
import React, { useEffect, useRef } from 'react'
import { Animated, Text, View } from 'react-native'
import { formatDurationClock } from '@/features/media/native-media'
import { useVyronaTheme } from '@/theme/vyrona-theme'

interface VoiceRecorderBarProps {
  elapsedMs: number
  isCancelling: boolean
  translucentBg: string
}

export function VoiceRecorderBar({
  elapsedMs,
  isCancelling,
  translucentBg,
}: VoiceRecorderBarProps) {
  const { colors, typography, chrome } = useVyronaTheme()
  const pulse = useRef(new Animated.Value(1)).current

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 0.35, duration: 550, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 1, duration: 550, useNativeDriver: true }),
      ]),
    )
    loop.start()
    return () => loop.stop()
  }, [pulse])

  return (
    <View
      style={{
        flex: 1,
        minHeight: chrome.conversationFloatingComposerHeight,
        borderRadius: 23,
        borderWidth: 1,
        borderColor: isCancelling ? colors.dangerBorder : colors.outgoingBubbleBorder,
        backgroundColor: isCancelling ? colors.dangerSoft : translucentBg,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 14,
        gap: 10,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Animated.View
          style={{
            width: 10,
            height: 10,
            borderRadius: 999,
            backgroundColor: isCancelling ? colors.danger : colors.primary,
            opacity: pulse,
          }}
        />
        <Text
          style={[
            typography.numericTabularMedium,
            {
              fontSize: 14,
              color: isCancelling ? colors.danger : colors.textStrong,
            },
          ]}
        >
          {formatDurationClock(elapsedMs)} / 1:00
        </Text>
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        <Ionicons
          color={isCancelling ? colors.danger : colors.textSecondary}
          name={isCancelling ? 'trash-outline' : 'chevron-back'}
          size={15}
        />
        <Text
          style={[
            typography.bodySmall,
            {
              fontSize: 12,
              color: isCancelling ? colors.danger : colors.textSecondary,
            },
          ]}
          numberOfLines={1}
        >
          {isCancelling ? 'Release to cancel' : 'Slide left to cancel'}
        </Text>
      </View>
    </View>
  )
}
