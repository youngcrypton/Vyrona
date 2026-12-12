import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Env } from '../types';

export function normalizeSupabaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  return trimmed.replace(/\/rest\/v1$/i, '');
}

export function createSupabaseAdmin(env: Env): SupabaseClient {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error('Supabase credentials are not configured on this Worker.');
  }
  const baseUrl = normalizeSupabaseUrl(env.SUPABASE_URL);
  return createClient(baseUrl, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

export async function broadcastRealtime(
  env: Env,
  topic: string,
  event: string,
  payload: Record<string, unknown>,
): Promise<void> {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return;
  const baseUrl = normalizeSupabaseUrl(env.SUPABASE_URL);
  try {
    await fetch(`${baseUrl}/realtime/v1/api/broadcast`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        apikey: env.SUPABASE_SERVICE_ROLE_KEY,
        authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      },
      body: JSON.stringify({
        messages: [
          {
            topic,
            event,
            payload,
          },
        ],
      }),
    });
  } catch {
    // Realtime broadcast failure is non-fatal; DB row is already persisted
  }
}
