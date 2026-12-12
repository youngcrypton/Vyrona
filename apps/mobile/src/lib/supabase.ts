import { createClient, type SupabaseClient } from '@supabase/supabase-js'

import { ENV } from '@/config/env'

let cachedClient: SupabaseClient | null = null

export function getSupabaseRealtimeClient(): SupabaseClient | null {
  if (!ENV.supabaseUrl || !ENV.supabaseAnonKey) {
    return null
  }
  if (!cachedClient) {
    const baseUrl = ENV.supabaseUrl.trim().replace(/\/+$/, '').replace(/\/rest\/v1$/i, '')
    cachedClient = createClient(baseUrl, ENV.supabaseAnonKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
      realtime: {
        params: {
          eventsPerSecond: 10,
        },
      },
    })
  }
  return cachedClient
}
