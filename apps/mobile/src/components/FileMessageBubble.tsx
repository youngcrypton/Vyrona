import { Ionicons } from '@expo/vector-icons'
import React, { useState } from 'react'
import { ActivityIndicator, Linking, Pressable, Text, View } from 'react-native'
import { formatFileSize } from '@/features/media/native-media'
import type { AttachmentDTO } from '@/lib/api'
import { useVyronaTheme } from '@/theme/vyrona-theme'

interface FileMessageBubbleProps {
  attachment: AttachmentDTO
  onRequestRefreshUrl?: () => Promise<string | null>
  onOpenError?: (msg: string) => void
}

function pickFileIcon(mimeType: string): keyof typeof Ionicons.glyphMap {
  if (mimeType === 'application/pdf') return 'document-text-outline'
  if (mimeType.startsWith('image/')) return 'image-outline'
  if (mimeType === 'text/csv') return 'grid-outline'
  return 'document-outline'
}

function shortTypeBadge(mimeType: string): string {
  if (mimeType === 'application/pdf') return 'PDF'
  if (mimeType === 'image/jpeg') return 'JPG'
  if (mimeType === 'image/png') return 'PNG'
  if (mimeType === 'image/webp') return 'WEBP'
  if (mimeType === 'text/csv') return 'CSV'
  if (mimeType === 'text/plain') return 'TXT'
  return 'FILE'
}

export function FileMessageBubble({
  attachment,
  onRequestRefreshUrl,
  onOpenError,
}: FileMessageBubbleProps) {
  const { colors, typography } = useVyronaTheme()
  const [opening, setOpening] = useState(false)

  const handleOpen = async () => {
    setOpening(true)
    try {
      let url = attachment.signedUrl ?? null
      if (!url && onRequestRefreshUrl) {
        url = await onRequestRefreshUrl()
      }
      if (!url || !url.startsWith('https://')) {
        onOpenError?.('File link expired. Refresh room and try again.')
        return
      }
      await Linking.openURL(url)
    } catch (err) {
      onOpenError?.(err instanceof Error ? err.message : 'Could not open file.')
    } finally {
      setOpening(false)
    }
  }

  return (
    <Pressable
      onPress={() => void handleOpen()}
      style={({ pressed }) => ({
        minWidth: 220,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: colors.divider,
        backgroundColor: colors.elevated,
        paddingHorizontal: 10,
        paddingVertical: 9,
        opacity: pressed ? 0.85 : 1,
      })}
    >
      <View
        style={{
          width: 38,
          height: 38,
          borderRadius: 10,
          backgroundColor: colors.tabActiveFill,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Ionicons color={colors.primary} name={pickFileIcon(attachment.mimeType)} size={20} />
      </View>

      <View style={{ flex: 1, gap: 2 }}>
        <Text
          style={[typography.label, { fontSize: 13, color: colors.textStrong }]}
          numberOfLines={1}
        >
          {attachment.fileName}
        </Text>
        <Text
          style={[typography.numericTabular, { fontSize: 11, color: colors.textSecondary }]}
          numberOfLines={1}
        >
          {shortTypeBadge(attachment.mimeType)} · {formatFileSize(attachment.sizeBytes)}
        </Text>
      </View>

      <View
        style={{
          borderRadius: 999,
          borderWidth: 1,
          borderColor: colors.outgoingBubbleBorder,
          backgroundColor: colors.tabActiveFill,
          paddingHorizontal: 10,
          paddingVertical: 5,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 4,
        }}
      >
        {opening ? (
          <ActivityIndicator color={colors.primary} size="small" />
        ) : (
          <>
            <Ionicons color={colors.primary} name="open-outline" size={13} />
            <Text style={[typography.label, { fontSize: 11, color: colors.primary }]}>Open</Text>
          </>
        )}
      </View>
    </Pressable>
  )
}
