import Ionicons from '@expo/vector-icons/Ionicons'
import { useState } from 'react'
import { Modal, Pressable, ScrollView, Switch, Text, TextInput, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { useVyronaTheme } from '@/theme/vyrona-theme'

export function CreatePollSheet({
  visible,
  onClose,
  onCreate,
}: {
  visible: boolean
  onClose: () => void
  onCreate: (payload: {
    question: string
    kind: 'poll' | 'quiz'
    options: string[]
    correctOptionIndex?: number | null
    explanation?: string | null
    isAnonymous: boolean
  }) => Promise<void>
}) {
  const insets = useSafeAreaInsets()
  const { colors, typography } = useVyronaTheme()

  const [kind, setKind] = useState<'poll' | 'quiz'>('poll')
  const [question, setQuestion] = useState('')
  const [options, setOptions] = useState<string[]>(['', ''])
  const [correctIndex, setCorrectIndex] = useState<number>(0)
  const [explanation, setExplanation] = useState('')
  const [isAnonymous, setIsAnonymous] = useState(false)
  const [busy, setBusy] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  function updateOption(idx: number, val: string) {
    setOptions((prev) => prev.map((item, i) => (i === idx ? val : item)))
  }

  function addOption() {
    if (options.length >= 6) return
    setOptions((prev) => [...prev, ''])
  }

  function removeOption(idx: number) {
    if (options.length <= 2) return
    setOptions((prev) => prev.filter((_, i) => i !== idx))
    if (correctIndex >= idx && correctIndex > 0) {
      setCorrectIndex((c) => c - 1)
    }
  }

  async function handleSubmit() {
    if (busy) return
    const cleanQuestion = question.trim()
    const cleanOptions = options.map((o) => o.trim()).filter(Boolean)
    if (cleanQuestion.length < 3) {
      setErrorMsg('Enter a question (at least 3 characters).')
      return
    }
    if (cleanOptions.length < 2) {
      setErrorMsg('Provide at least 2 answer options.')
      return
    }
    if (kind === 'quiz' && (correctIndex < 0 || correctIndex >= cleanOptions.length)) {
      setErrorMsg('Select which option is the correct quiz answer.')
      return
    }

    setBusy(true)
    setErrorMsg(null)
    try {
      await onCreate({
        question: cleanQuestion,
        kind,
        options: cleanOptions,
        correctOptionIndex: kind === 'quiz' ? correctIndex : null,
        explanation: kind === 'quiz' ? explanation.trim() || null : null,
        isAnonymous,
      })
      setQuestion('')
      setOptions(['', ''])
      setCorrectIndex(0)
      setExplanation('')
      onClose()
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not create poll')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal animationType="slide" transparent visible={visible} onRequestClose={onClose}>
      <Pressable
        onPress={onClose}
        style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.65)' }}
      >
        <Pressable
          onPress={() => {}}
          style={{
            maxHeight: '88%',
            borderTopLeftRadius: 24,
            borderTopRightRadius: 24,
            borderTopWidth: 1,
            borderColor: colors.divider,
            backgroundColor: colors.surface,
            padding: 20,
            paddingBottom: Math.max(insets.bottom, 16) + 8,
          }}
        >
          <ScrollView contentContainerStyle={{ gap: 14 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Ionicons color={colors.primary} name="stats-chart-outline" size={20} />
                <Text style={[typography.title, { fontSize: 18, color: colors.textStrong }]}>
                  New {kind === 'quiz' ? 'Quiz' : 'Poll'}
                </Text>
              </View>
              <Pressable onPress={onClose} style={{ padding: 4 }}>
                <Ionicons color={colors.textSecondary} name="close" size={22} />
              </Pressable>
            </View>

            {/* Poll vs Quiz Segmented Pill */}
            <View
              style={{
                flexDirection: 'row',
                borderRadius: 999,
                borderWidth: 1,
                borderColor: colors.divider,
                backgroundColor: colors.elevated,
                padding: 4,
              }}
            >
              {(
                [
                  ['poll', 'Standard Poll'],
                  ['quiz', 'Quiz Mode'],
                ] as const
              ).map(([key, label]) => {
                const active = kind === key
                return (
                  <Pressable
                    key={key}
                    onPress={() => setKind(key)}
                    style={{
                      flex: 1,
                      alignItems: 'center',
                      borderRadius: 999,
                      paddingVertical: 8,
                      backgroundColor: active ? colors.primary : 'transparent',
                    }}
                  >
                    <Text
                      style={[
                        typography.label,
                        { fontSize: 12, color: active ? colors.onPrimary : colors.textSecondary },
                      ]}
                    >
                      {label}
                    </Text>
                  </Pressable>
                )
              })}
            </View>

            <View style={{ gap: 6 }}>
              <Text style={[typography.label, { fontSize: 12, color: colors.textSecondary }]}>
                Question
              </Text>
              <TextInput
                maxLength={240}
                style={[
                  typography.body,
                  {
                    borderRadius: 12,
                    borderWidth: 1,
                    borderColor: colors.divider,
                    backgroundColor: colors.searchFill,
                    paddingHorizontal: 14,
                    paddingVertical: 10,
                    fontSize: 15,
                    color: colors.textPrimary,
                  },
                ]}
                placeholder="Ask the room a question…"
                placeholderTextColor={colors.textMuted}
                value={question}
                onChangeText={setQuestion}
              />
            </View>

            <View style={{ gap: 8 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={[typography.label, { fontSize: 12, color: colors.textSecondary }]}>
                  Options {kind === 'quiz' ? '(tap circle to mark correct answer)' : '(2 – 6)'}
                </Text>
                {options.length < 6 ? (
                  <Pressable onPress={addOption} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                    <Ionicons color={colors.primary} name="add-circle-outline" size={16} />
                    <Text style={[typography.label, { fontSize: 12, color: colors.primary }]}>
                      Add Option
                    </Text>
                  </Pressable>
                ) : null}
              </View>

              {options.map((opt, idx) => (
                <View key={idx} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  {kind === 'quiz' ? (
                    <Pressable onPress={() => setCorrectIndex(idx)} style={{ padding: 2 }}>
                      <Ionicons
                        color={correctIndex === idx ? colors.signalMint : colors.textMuted}
                        name={correctIndex === idx ? 'checkmark-circle' : 'ellipse-outline'}
                        size={22}
                      />
                    </Pressable>
                  ) : null}

                  <TextInput
                    maxLength={100}
                    style={[
                      typography.body,
                      {
                        flex: 1,
                        borderRadius: 12,
                        borderWidth: 1,
                        borderColor: kind === 'quiz' && correctIndex === idx ? colors.signalMint : colors.divider,
                        backgroundColor: colors.searchFill,
                        paddingHorizontal: 12,
                        paddingVertical: 9,
                        fontSize: 14,
                        color: colors.textPrimary,
                      },
                    ]}
                    placeholder={`Option ${idx + 1}`}
                    placeholderTextColor={colors.textMuted}
                    value={opt}
                    onChangeText={(v) => updateOption(idx, v)}
                  />

                  {options.length > 2 ? (
                    <Pressable onPress={() => removeOption(idx)} style={{ padding: 4 }}>
                      <Ionicons color={colors.textMuted} name="remove-circle-outline" size={20} />
                    </Pressable>
                  ) : null}
                </View>
              ))}
            </View>

            {kind === 'quiz' ? (
              <View style={{ gap: 6 }}>
                <Text style={[typography.label, { fontSize: 12, color: colors.textSecondary }]}>
                  Explanation (shown after voting, optional)
                </Text>
                <TextInput
                  maxLength={240}
                  style={[
                    typography.body,
                    {
                      borderRadius: 12,
                      borderWidth: 1,
                      borderColor: colors.divider,
                      backgroundColor: colors.searchFill,
                      paddingHorizontal: 12,
                      paddingVertical: 9,
                      fontSize: 13,
                      color: colors.textPrimary,
                    },
                  ]}
                  placeholder="Why is this the right answer?"
                  placeholderTextColor={colors.textMuted}
                  value={explanation}
                  onChangeText={setExplanation}
                />
              </View>
            ) : null}

            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                borderRadius: 12,
                borderWidth: 1,
                borderColor: colors.divider,
                backgroundColor: colors.elevated,
                paddingHorizontal: 12,
                paddingVertical: 10,
              }}
            >
              <View style={{ flex: 1 }}>
                <Text style={[typography.label, { fontSize: 13, color: colors.textStrong }]}>
                  Anonymous Voting
                </Text>
                <Text style={[typography.bodySmall, { fontSize: 11, color: colors.textSecondary }]}>
                  Hide individual voter identities
                </Text>
              </View>
              <Switch
                trackColor={{ false: colors.divider, true: colors.tabActiveFill }}
                thumbColor={isAnonymous ? colors.primary : colors.textMuted}
                value={isAnonymous}
                onValueChange={setIsAnonymous}
              />
            </View>

            {errorMsg ? (
              <Text style={[typography.bodySmall, { color: colors.danger }]}>{errorMsg}</Text>
            ) : null}

            <Pressable
              disabled={busy}
              onPress={() => void handleSubmit()}
              style={({ pressed }) => ({
                height: 48,
                borderRadius: 999,
                backgroundColor: pressed ? colors.primaryHover : colors.primary,
                alignItems: 'center',
                justifyContent: 'center',
                opacity: busy ? 0.65 : 1,
              })}
            >
              <Text style={[typography.label, { fontSize: 15, color: colors.onPrimary }]}>
                {busy ? 'Posting…' : `Post ${kind === 'quiz' ? 'Quiz' : 'Poll'}`}
              </Text>
            </Pressable>
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  )
}
