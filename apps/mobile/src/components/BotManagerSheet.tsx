import Ionicons from '@expo/vector-icons/Ionicons'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Modal, Pressable, ScrollView, Share, Text, TextInput, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { ENV } from '@/config/env'
import {
  createDeveloperBot,
  deleteDeveloperBot,
  fetchBots,
  fetchRoomBots,
  installBotInRoom,
  removeBotFromRoom,
  updateDeveloperBot,
  type BotDTO,
} from '@/lib/api'
import { useVyronaTheme } from '@/theme/vyrona-theme'

export function BotManagerSheet({
  visible,
  token,
  roomId,
  roomTitle,
  canManageRoomBots = false,
  onClose,
}: {
  visible: boolean
  token: string | null
  roomId?: string | null
  roomTitle?: string | null
  canManageRoomBots?: boolean
  onClose: () => void
}) {
  const insets = useSafeAreaInsets()
  const queryClient = useQueryClient()
  const { colors, typography } = useVyronaTheme()

  const [tab, setTab] = useState<'list' | 'create'>('list')
  const [handle, setHandle] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [description, setDescription] = useState('')
  const [commandsInput, setCommandsInput] = useState('/ping - Health check\n/status - Live bot status')
  const [webhookUrl, setWebhookUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null)
  const [oneTimeCreds, setOneTimeCreds] = useState<{
    handle: string
    botToken: string
    webhookSecret?: string
  } | null>(null)

  const botsQuery = useQuery({
    queryKey: ['bots', token ?? 'anon'],
    queryFn: () => fetchBots(token),
    enabled: visible,
  })

  const roomBotsQuery = useQuery({
    queryKey: ['room-bots', roomId, token ?? 'anon'],
    queryFn: () => fetchRoomBots(roomId!, token),
    enabled: Boolean(visible && roomId),
  })

  const allBots = botsQuery.data?.bots ?? []
  const installedIds = new Set((roomBotsQuery.data?.bots ?? []).map((b) => b.id))

  function flashNotice(text: string) {
    setNoticeMsg(text)
    setTimeout(() => setNoticeMsg((c) => (c === text ? null : c)), 3000)
  }

  function parseCommandsTextarea(raw: string) {
    return raw
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const [cmdPart, ...descParts] = line.split(/\s*-\s*/)
        const cmd = cmdPart.trim().startsWith('/') ? cmdPart.trim() : `/${cmdPart.trim()}`
        return {
          command: cmd.toLowerCase(),
          description: descParts.join(' - ').trim() || 'Run bot command',
        }
      })
  }

  async function handleCreateBot() {
    if (!token || busy) return
    setBusy(true)
    setErrorMsg(null)
    try {
      const res = await createDeveloperBot(token, {
        handle: handle.trim(),
        displayName: displayName.trim(),
        description: description.trim() || undefined,
        webhookUrl: webhookUrl.trim() || null,
        commands: parseCommandsTextarea(commandsInput),
      })
      setOneTimeCreds({
        handle: res.bot.handle,
        botToken: res.botToken,
        webhookSecret: res.webhookSecret,
      })
      setHandle('')
      setDisplayName('')
      setDescription('')
      setWebhookUrl('')
      setTab('list')
      await queryClient.invalidateQueries({ queryKey: ['bots'] })
      flashNotice(`Created @${res.bot.handle}`)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not create bot')
    } finally {
      setBusy(false)
    }
  }

  async function handleToggleInstall(bot: BotDTO) {
    if (!token || !roomId || busy) return
    setBusy(true)
    setErrorMsg(null)
    try {
      if (installedIds.has(bot.id)) {
        await removeBotFromRoom(token, roomId, bot.id)
        flashNotice(`Removed @${bot.handle} from room`)
      } else {
        await installBotInRoom(token, roomId, bot.id)
        flashNotice(`Installed @${bot.handle} in room`)
      }
      await queryClient.invalidateQueries({ queryKey: ['room-bots', roomId] })
      await queryClient.invalidateQueries({ queryKey: ['room-messages', roomId] })
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not update room bots')
    } finally {
      setBusy(false)
    }
  }

  async function handleRotateToken(bot: BotDTO) {
    if (!token || busy) return
    setBusy(true)
    setErrorMsg(null)
    try {
      const res = await updateDeveloperBot(token, bot.id, { rotateToken: true })
      if (res.botToken) {
        setOneTimeCreds({ handle: bot.handle, botToken: res.botToken })
      }
      flashNotice(`Rotated API token for @${bot.handle}`)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not rotate token')
    } finally {
      setBusy(false)
    }
  }

  async function handleDeleteBot(bot: BotDTO) {
    if (!token || busy) return
    setBusy(true)
    setErrorMsg(null)
    try {
      await deleteDeveloperBot(token, bot.id)
      await queryClient.invalidateQueries({ queryKey: ['bots'] })
      if (roomId) {
        await queryClient.invalidateQueries({ queryKey: ['room-bots', roomId] })
      }
      flashNotice(`Deleted @${bot.handle}`)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not delete bot')
    } finally {
      setBusy(false)
    }
  }

  const sampleRoomId = roomId || '<ROOM_UUID>'
  const curlExample = oneTimeCreds
    ? `curl -X POST ${ENV.apiUrl}/api/bot-api/sendMessage \\\n  -H "Authorization: Bearer ${oneTimeCreds.botToken}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"roomId":"${sampleRoomId}","body":"Hello from @${oneTimeCreds.handle}!"}'`
    : ''

  return (
    <Modal animationType="slide" transparent visible={visible} onRequestClose={onClose}>
      <Pressable
        onPress={onClose}
        style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.65)' }}
      >
        <Pressable
          onPress={() => {}}
          style={{
            maxHeight: '90%',
            borderTopLeftRadius: 24,
            borderTopRightRadius: 24,
            borderTopWidth: 1,
            borderColor: colors.divider,
            backgroundColor: colors.surface,
            padding: 18,
            paddingBottom: Math.max(insets.bottom, 16) + 8,
            gap: 12,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Ionicons color={colors.primary} name="hardware-chip-outline" size={20} />
              <View>
                <Text style={[typography.title, { fontSize: 18, color: colors.textStrong }]}>
                  Vyrona Bots &amp; Developer API
                </Text>
                {roomTitle ? (
                  <Text style={[typography.bodySmall, { fontSize: 11, color: colors.textSecondary }]}>
                    Managing bots for {roomTitle}
                  </Text>
                ) : null}
              </View>
            </View>
            <Pressable onPress={onClose} style={{ padding: 4 }}>
              <Ionicons color={colors.textSecondary} name="close" size={22} />
            </Pressable>
          </View>

          {token ? (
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
                  ['list', `Bots (${allBots.length})`],
                  ['create', 'Create New Bot'],
                ] as const
              ).map(([key, label]) => {
                const active = tab === key
                return (
                  <Pressable
                    key={key}
                    onPress={() => setTab(key)}
                    style={{
                      flex: 1,
                      alignItems: 'center',
                      borderRadius: 999,
                      paddingVertical: 7,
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
          ) : null}

          {errorMsg ? (
            <Text style={[typography.bodySmall, { color: colors.danger }]}>{errorMsg}</Text>
          ) : null}
          {noticeMsg ? (
            <Text style={[typography.label, { fontSize: 12, color: colors.signalMint }]}>{noticeMsg}</Text>
          ) : null}

          <ScrollView style={{ maxHeight: 450 }} contentContainerStyle={{ gap: 12, paddingBottom: 8 }}>
            {/* One-Time Bot API Credentials Box */}
            {oneTimeCreds ? (
              <View
                style={{
                  borderRadius: 14,
                  borderWidth: 1,
                  borderColor: colors.mintBorder,
                  backgroundColor: colors.mintSoft,
                  padding: 12,
                  gap: 8,
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                  <Text style={[typography.label, { fontSize: 13, color: colors.signalMint }]}>
                    One-Time API Token (@{oneTimeCreds.handle})
                  </Text>
                  <Pressable onPress={() => setOneTimeCreds(null)}>
                    <Ionicons color={colors.textSecondary} name="close" size={16} />
                  </Pressable>
                </View>
                <Text style={[typography.bodySmall, { fontSize: 11, color: colors.textSecondary }]}>
                  Save this token now. Vyrona only stores a SHA-256 hash and cannot display it again.
                </Text>
                <Text
                  selectable
                  style={[
                    typography.numericTabular,
                    {
                      fontSize: 11,
                      color: colors.textStrong,
                      backgroundColor: colors.surface,
                      borderRadius: 8,
                      padding: 8,
                    },
                  ]}
                >
                  {oneTimeCreds.botToken}
                </Text>
                {oneTimeCreds.webhookSecret ? (
                  <Text selectable style={[typography.numericTabular, { fontSize: 11, color: colors.textSecondary }]}>
                    Webhook HMAC Secret: {oneTimeCreds.webhookSecret}
                  </Text>
                ) : null}
                <Pressable
                  onPress={() => void Share.share({ message: curlExample })}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 6,
                    height: 36,
                    borderRadius: 999,
                    backgroundColor: colors.primary,
                  }}
                >
                  <Ionicons color={colors.onPrimary} name="code-slash-outline" size={15} />
                  <Text style={[typography.label, { fontSize: 12, color: colors.onPrimary }]}>
                    Copy / Share Ready-to-Run curl
                  </Text>
                </Pressable>
              </View>
            ) : null}

            {tab === 'list' ? (
              allBots.length === 0 ? (
                <Text style={[typography.bodySmall, { color: colors.textSecondary }]}>
                  {botsQuery.isLoading ? 'Loading bots…' : 'No bots available yet.'}
                </Text>
              ) : (
                allBots.map((bot) => {
                  const isInstalled = installedIds.has(bot.id)
                  return (
                    <View
                      key={bot.id}
                      style={{
                        borderRadius: 14,
                        borderWidth: 1,
                        borderColor: colors.divider,
                        backgroundColor: colors.elevated,
                        padding: 12,
                        gap: 8,
                      }}
                    >
                      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                        <View style={{ flex: 1 }}>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                            <Text style={[typography.bodyMedium, { color: colors.textStrong }]}>
                              {bot.displayName}
                            </Text>
                            <View
                              style={{
                                borderRadius: 999,
                                backgroundColor: bot.isBuiltin ? colors.mintSoft : colors.tabActiveFill,
                                paddingHorizontal: 7,
                                paddingVertical: 2,
                              }}
                            >
                              <Text
                                style={[
                                  typography.label,
                                  { fontSize: 10, color: bot.isBuiltin ? colors.signalMint : colors.primary },
                                ]}
                              >
                                {bot.isBuiltin ? 'BUILT-IN' : 'BOT'}
                              </Text>
                            </View>
                          </View>
                          <Text style={[typography.numericTabular, { fontSize: 12, color: colors.primary }]}>
                            @{bot.handle}
                          </Text>
                        </View>

                        {roomId && canManageRoomBots && token ? (
                          <Pressable
                            disabled={busy}
                            onPress={() => void handleToggleInstall(bot)}
                            style={{
                              borderRadius: 999,
                              borderWidth: isInstalled ? 1 : 0,
                              borderColor: colors.dangerBorder,
                              backgroundColor: isInstalled ? colors.dangerSoft : colors.primary,
                              paddingHorizontal: 12,
                              paddingVertical: 6,
                              opacity: busy ? 0.65 : 1,
                            }}
                          >
                            <Text
                              style={[
                                typography.label,
                                { fontSize: 12, color: isInstalled ? colors.danger : colors.onPrimary },
                              ]}
                            >
                              {isInstalled ? 'Remove' : 'Add to Room'}
                            </Text>
                          </Pressable>
                        ) : null}
                      </View>

                      {bot.description ? (
                        <Text style={[typography.bodySmall, { fontSize: 12, color: colors.textSecondary }]}>
                          {bot.description}
                        </Text>
                      ) : null}

                      {bot.commands.length > 0 ? (
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5 }}>
                          {bot.commands.map((cmd) => (
                            <View
                              key={cmd.command}
                              style={{
                                borderRadius: 999,
                                borderWidth: 1,
                                borderColor: colors.divider,
                                backgroundColor: colors.surface,
                                paddingHorizontal: 8,
                                paddingVertical: 3,
                              }}
                            >
                              <Text style={[typography.numericTabular, { fontSize: 11, color: colors.textPrimary }]}>
                                {cmd.command}
                              </Text>
                            </View>
                          ))}
                        </View>
                      ) : null}

                      {!bot.isBuiltin && token ? (
                        <View style={{ flexDirection: 'row', gap: 8, paddingTop: 2 }}>
                          <Pressable
                            disabled={busy}
                            onPress={() => void handleRotateToken(bot)}
                            style={{
                              borderRadius: 999,
                              borderWidth: 1,
                              borderColor: colors.divider,
                              backgroundColor: colors.surface,
                              paddingHorizontal: 10,
                              paddingVertical: 5,
                            }}
                          >
                            <Text style={[typography.label, { fontSize: 11, color: colors.textPrimary }]}>
                              Rotate Token
                            </Text>
                          </Pressable>
                          <Pressable
                            disabled={busy}
                            onPress={() => void handleDeleteBot(bot)}
                            style={{
                              borderRadius: 999,
                              backgroundColor: colors.dangerSoft,
                              paddingHorizontal: 10,
                              paddingVertical: 5,
                            }}
                          >
                            <Text style={[typography.label, { fontSize: 11, color: colors.danger }]}>
                              Delete Bot
                            </Text>
                          </Pressable>
                        </View>
                      ) : null}
                    </View>
                  )
                })
              )
            ) : (
              <View style={{ gap: 10 }}>
                <View style={{ gap: 5 }}>
                  <Text style={[typography.label, { fontSize: 12, color: colors.textSecondary }]}>
                    Bot Handle (lowercase letters, numbers, underscores)
                  </Text>
                  <TextInput
                    autoCapitalize="none"
                    autoCorrect={false}
                    maxLength={24}
                    style={[
                      typography.numericTabular,
                      {
                        borderRadius: 12,
                        borderWidth: 1,
                        borderColor: colors.divider,
                        backgroundColor: colors.searchFill,
                        paddingHorizontal: 12,
                        paddingVertical: 9,
                        fontSize: 14,
                        color: colors.textPrimary,
                      },
                    ]}
                    placeholder="e.g. whale_radar_bot"
                    placeholderTextColor={colors.textMuted}
                    value={handle}
                    onChangeText={setHandle}
                  />
                </View>

                <View style={{ gap: 5 }}>
                  <Text style={[typography.label, { fontSize: 12, color: colors.textSecondary }]}>
                    Display Name
                  </Text>
                  <TextInput
                    maxLength={48}
                    style={[
                      typography.body,
                      {
                        borderRadius: 12,
                        borderWidth: 1,
                        borderColor: colors.divider,
                        backgroundColor: colors.searchFill,
                        paddingHorizontal: 12,
                        paddingVertical: 9,
                        fontSize: 14,
                        color: colors.textPrimary,
                      },
                    ]}
                    placeholder="Whale Radar Bot"
                    placeholderTextColor={colors.textMuted}
                    value={displayName}
                    onChangeText={setDisplayName}
                  />
                </View>

                <View style={{ gap: 5 }}>
                  <Text style={[typography.label, { fontSize: 12, color: colors.textSecondary }]}>
                    Description (optional)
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
                    placeholder="Posts custom Solana alerts into Vyrona rooms"
                    placeholderTextColor={colors.textMuted}
                    value={description}
                    onChangeText={setDescription}
                  />
                </View>

                <View style={{ gap: 5 }}>
                  <Text style={[typography.label, { fontSize: 12, color: colors.textSecondary }]}>
                    Slash Commands (one per line: /cmd - Description)
                  </Text>
                  <TextInput
                    multiline
                    textAlignVertical="top"
                    style={[
                      typography.numericTabular,
                      {
                        minHeight: 68,
                        borderRadius: 12,
                        borderWidth: 1,
                        borderColor: colors.divider,
                        backgroundColor: colors.searchFill,
                        paddingHorizontal: 12,
                        paddingVertical: 9,
                        fontSize: 12,
                        color: colors.textPrimary,
                      },
                    ]}
                    value={commandsInput}
                    onChangeText={setCommandsInput}
                  />
                </View>

                <View style={{ gap: 5 }}>
                  <Text style={[typography.label, { fontSize: 12, color: colors.textSecondary }]}>
                    HTTPS Webhook URL (optional, signed with HMAC-SHA256)
                  </Text>
                  <TextInput
                    autoCapitalize="none"
                    autoCorrect={false}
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
                    placeholder="https://your-server.example/vyrona-webhook"
                    placeholderTextColor={colors.textMuted}
                    value={webhookUrl}
                    onChangeText={setWebhookUrl}
                  />
                </View>

                <Pressable
                  disabled={busy}
                  onPress={() => void handleCreateBot()}
                  style={({ pressed }) => ({
                    height: 46,
                    borderRadius: 999,
                    backgroundColor: pressed ? colors.primaryHover : colors.primary,
                    alignItems: 'center',
                    justifyContent: 'center',
                    opacity: busy ? 0.65 : 1,
                  })}
                >
                  <Text style={[typography.label, { fontSize: 14, color: colors.onPrimary }]}>
                    {busy ? 'Creating Bot…' : 'Create Bot & Generate API Token'}
                  </Text>
                </Pressable>
              </View>
            )}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  )
}
