import Ionicons from '@expo/vector-icons/Ionicons'
import { useState } from 'react'
import { Pressable, Text, View } from 'react-native'

import type { PollStateDTO } from '@/lib/api'
import { useVyronaTheme } from '@/theme/vyrona-theme'

export function PollCard({
  poll,
  canVote,
  onVote,
}: {
  poll: PollStateDTO
  canVote: boolean
  onVote: (pollId: string, optionIndex: number) => Promise<void>
}) {
  const { colors, typography } = useVyronaTheme()
  const [votingIndex, setVotingIndex] = useState<number | null>(null)
  const hasVoted = poll.myVoteIndex !== null
  const showResults = hasVoted || poll.totalVotes > 0

  async function handleSelect(index: number) {
    if (!canVote || votingIndex !== null) return
    setVotingIndex(index)
    try {
      await onVote(poll.id, index)
    } finally {
      setVotingIndex(null)
    }
  }

  return (
    <View style={{ minWidth: 230, gap: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
          <Ionicons
            color={poll.kind === 'quiz' ? colors.signalMint : colors.primary}
            name={poll.kind === 'quiz' ? 'help-circle-outline' : 'stats-chart-outline'}
            size={14}
          />
          <Text
            style={[
              typography.label,
              {
                fontSize: 11,
                color: poll.kind === 'quiz' ? colors.signalMint : colors.primary,
              },
            ]}
          >
            {poll.kind === 'quiz' ? 'Quiz' : 'Poll'}
            {poll.isAnonymous ? ' · Anonymous' : ''}
          </Text>
        </View>
        <Text style={[typography.numericTabular, { fontSize: 11, color: colors.textMuted }]}>
          {poll.totalVotes} {poll.totalVotes === 1 ? 'vote' : 'votes'}
        </Text>
      </View>

      <Text style={[typography.bodyMedium, { fontSize: 15, lineHeight: 20, color: colors.textStrong }]}>
        {poll.question}
      </Text>

      <View style={{ gap: 6 }}>
        {poll.options.map((opt) => {
          const isSelected = poll.myVoteIndex === opt.index
          const isQuizRevealed = poll.kind === 'quiz' && poll.correctOptionIndex !== null
          const isCorrect = isQuizRevealed && poll.correctOptionIndex === opt.index
          const isWrongChoice = isQuizRevealed && isSelected && !isCorrect

          const barColor = isCorrect
            ? colors.mintSoft
            : isWrongChoice
              ? colors.dangerSoft
              : isSelected
                ? colors.tabActiveFill
                : colors.elevated

          const borderColor = isCorrect
            ? colors.signalMint
            : isWrongChoice
              ? colors.danger
              : isSelected
                ? colors.primary
                : colors.divider

          return (
            <Pressable
              key={opt.index}
              disabled={!canVote || votingIndex !== null}
              onPress={() => void handleSelect(opt.index)}
              style={({ pressed }) => ({
                overflow: 'hidden',
                borderRadius: 12,
                borderWidth: 1,
                borderColor,
                backgroundColor: colors.surface,
                opacity: pressed ? 0.8 : 1,
              })}
            >
              {showResults ? (
                <View
                  pointerEvents="none"
                  style={{
                    position: 'absolute',
                    top: 0,
                    bottom: 0,
                    left: 0,
                    width: `${Math.max(opt.percentage, opt.votes > 0 ? 6 : 0)}%`,
                    backgroundColor: barColor,
                  }}
                />
              ) : null}

              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  paddingHorizontal: 11,
                  paddingVertical: 9,
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, flex: 1 }}>
                  <Ionicons
                    color={
                      isCorrect
                        ? colors.signalMint
                        : isWrongChoice
                          ? colors.danger
                          : isSelected
                            ? colors.primary
                            : colors.textMuted
                    }
                    name={
                      isCorrect
                        ? 'checkmark-circle'
                        : isWrongChoice
                          ? 'close-circle'
                          : isSelected
                            ? 'radio-button-on'
                            : 'radio-button-off'
                    }
                    size={16}
                  />
                  <Text
                    style={[
                      typography.bodySmall,
                      {
                        flex: 1,
                        fontSize: 13,
                        color: colors.textPrimary,
                        fontWeight: isSelected || isCorrect ? '500' : '400',
                      },
                    ]}
                  >
                    {opt.text}
                  </Text>
                </View>

                {showResults ? (
                  <Text
                    style={[
                      typography.numericTabularMedium,
                      {
                        fontSize: 12,
                        color: isCorrect
                          ? colors.signalMint
                          : isWrongChoice
                            ? colors.danger
                            : colors.textSecondary,
                      },
                    ]}
                  >
                    {opt.percentage}%
                  </Text>
                ) : null}
              </View>
            </Pressable>
          )
        })}
      </View>

      {poll.kind === 'quiz' && poll.explanation ? (
        <View
          style={{
            borderRadius: 10,
            borderLeftWidth: 2,
            borderLeftColor: colors.signalMint,
            backgroundColor: colors.mintSoft,
            paddingHorizontal: 9,
            paddingVertical: 6,
          }}
        >
          <Text style={[typography.bodySmall, { fontSize: 12, color: colors.textPrimary }]}>
            {poll.explanation}
          </Text>
        </View>
      ) : null}

      {!canVote ? (
        <Text style={[typography.bodySmall, { fontSize: 11, color: colors.textMuted }]}>
          Sign in with Solana Wallet to vote
        </Text>
      ) : null}
    </View>
  )
}
