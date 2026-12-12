import * as Notifications from 'expo-notifications'
import { useRouter } from 'expo-router'
import { useEffect } from 'react'
import { Platform } from 'react-native'

import { useVyronaAuth } from '@/features/auth/auth-context'
import { getSupabaseRealtimeClient } from '@/lib/supabase'

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
})

export async function ensureNotificationChannelAndPermission(): Promise<boolean> {
  try {
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('vyrona-alerts', {
        name: 'Vyrona Price & Liquidity Alerts',
        importance: Notifications.AndroidImportance.HIGH,
        vibrationPattern: [0, 200, 100, 200],
        lightColor: '#4BCC00',
      })
    }

    const existing = await Notifications.getPermissionsAsync()
    if (existing.granted) return true
    const asked = await Notifications.requestPermissionsAsync()
    return asked.granted
  } catch {
    return false
  }
}

export async function fireLocalAlertNotification(params: {
  title: string
  body: string
  roomId?: string | null
  tokenAddress?: string | null
  assetType?: 'solana_token' | 'rwa'
}) {
  const granted = await ensureNotificationChannelAndPermission()
  if (!granted) return

  await Notifications.scheduleNotificationAsync({
    content: {
      title: params.title,
      body: params.body,
      sound: true,
      data: {
        roomId: params.roomId ?? null,
        tokenAddress: params.tokenAddress ?? null,
        assetType: params.assetType ?? 'solana_token',
      },
    },
    trigger: null,
  })
}

export function VyronaAlertListener() {
  const router = useRouter()
  const { user } = useVyronaAuth()

  // Deep-link straight into the target room or token intel screen when user taps a notification
  useEffect(() => {
    const sub = Notifications.addNotificationResponseReceivedListener((response) => {
      const data = response.notification.request.content.data as {
        roomId?: string | null
        tokenAddress?: string | null
        assetType?: string | null
      }

      if (data?.roomId) {
        router.push(`/room/${data.roomId}`)
      } else if (data?.tokenAddress) {
        router.push({
          pathname: '/token/[id]',
          params: {
            id: data.tokenAddress,
            type: data.assetType === 'rwa' ? 'rwa' : 'solana_token',
          },
        })
      }
    })

    return () => {
      sub.remove()
    }
  }, [router])

  // Subscribe to Realtime user:{walletAddress} -> alert:triggered events from Option B tick cron
  useEffect(() => {
    if (!user?.walletAddress) return
    const supabase = getSupabaseRealtimeClient()
    if (!supabase) return

    void ensureNotificationChannelAndPermission()

    const channel = supabase
      .channel(`user:${user.walletAddress}`)
      .on('broadcast', { event: 'alert:triggered' }, (msg) => {
        const p = msg?.payload as {
          symbol?: string
          condition?: string
          thresholdValue?: number
          observedValue?: number
          roomId?: string | null
          tokenAddress?: string | null
        }
        if (!p?.symbol) return

        const label =
          p.condition === 'price_above'
            ? `crossed above $${p.thresholdValue}`
            : p.condition === 'price_below'
              ? `dropped below $${p.thresholdValue}`
              : `liquidity dropped ${p.observedValue}%`

        void fireLocalAlertNotification({
          title: `Vyrona Alert · $${p.symbol}`,
          body: `$${p.symbol} ${label} (observed: ${p.observedValue}). Tap to inspect.`,
          roomId: p.roomId ?? null,
          tokenAddress: p.tokenAddress ?? null,
        })
      })
      .subscribe()

    return () => {
      void supabase.removeChannel(channel)
    }
  }, [user?.walletAddress])

  return null
}
