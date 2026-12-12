import { Hono } from 'hono';
import { createSupabaseAdmin } from '../lib/supabase';
import { requireAuth } from '../middleware/auth';
import { isValidSolanaAddress, type AppVariables, type Env } from '../types';
import { fetchSolanaTokenIntel } from './cg';

export const alertRoutes = new Hono<{ Bindings: Env; Variables: AppVariables }>();

interface AlertRow {
  id: string;
  wallet_address: string;
  room_id: string | null;
  asset_type: 'solana_token' | 'rwa' | 'coin';
  token_address: string | null;
  pool_address: string | null;
  coingecko_id: string | null;
  symbol: string;
  condition: 'price_above' | 'price_below' | 'liquidity_drop_pct';
  threshold_value: number | string;
  baseline_value: number | string | null;
  is_active: boolean;
  triggered_at: string | null;
  created_at: string;
}

function formatAlert(row: AlertRow) {
  return {
    id: row.id,
    walletAddress: row.wallet_address,
    roomId: row.room_id,
    assetType: row.asset_type,
    tokenAddress: row.token_address,
    poolAddress: row.pool_address,
    coingeckoId: row.coingecko_id,
    symbol: row.symbol,
    condition: row.condition,
    thresholdValue: Number(row.threshold_value),
    baselineValue: row.baseline_value !== null ? Number(row.baseline_value) : null,
    isActive: Boolean(row.is_active),
    triggeredAt: row.triggered_at,
    createdAt: row.created_at,
  };
}

export function validateAlertInput(body: {
  assetType?: string;
  tokenAddress?: string | null;
  coingeckoId?: string | null;
  symbol?: string;
  condition?: string;
  thresholdValue?: number;
}): string | null {
  if (!body.assetType || !['solana_token', 'rwa'].includes(body.assetType)) {
    return 'assetType must be solana_token or rwa.';
  }
  if (body.assetType === 'solana_token' && (!body.tokenAddress || !isValidSolanaAddress(body.tokenAddress))) {
    return 'Valid Solana base58 tokenAddress is required for solana_token alerts.';
  }
  if (body.assetType === 'rwa' && !body.coingeckoId?.trim()) {
    return 'coingeckoId is required for rwa alerts.';
  }
  if (!body.symbol?.trim()) {
    return 'symbol is required.';
  }
  if (!body.condition || !['price_above', 'price_below', 'liquidity_drop_pct'].includes(body.condition)) {
    return 'condition must be price_above, price_below, or liquidity_drop_pct.';
  }
  const threshold = Number(body.thresholdValue);
  if (!Number.isFinite(threshold) || threshold <= 0) {
    return 'thresholdValue must be a positive number.';
  }
  if (body.condition === 'liquidity_drop_pct' && threshold >= 100) {
    return 'liquidity_drop_pct threshold must be between 1 and 99.';
  }
  return null;
}

alertRoutes.get('/api/alerts', requireAuth, async (c) => {
  const auth = c.get('auth')!;
  try {
    const supabase = createSupabaseAdmin(c.env);
    const { data, error } = await supabase
      .from('price_alerts')
      .select('*')
      .eq('wallet_address', auth.walletAddress)
      .order('created_at', { ascending: false })
      .limit(30);

    if (error) {
      return c.json({ error: { code: 'DB_ERROR', message: error.message } }, 500);
    }

    return c.json({
      alerts: ((data ?? []) as AlertRow[]).map(formatAlert),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to load alerts';
    return c.json({ error: { code: 'INTERNAL_ERROR', message } }, 500);
  }
});

alertRoutes.post('/api/alerts', requireAuth, async (c) => {
  const auth = c.get('auth')!;
  try {
    const body = (await c.req.json()) as {
      roomId?: string | null;
      assetType?: 'solana_token' | 'rwa';
      tokenAddress?: string | null;
      poolAddress?: string | null;
      coingeckoId?: string | null;
      symbol?: string;
      condition?: 'price_above' | 'price_below' | 'liquidity_drop_pct';
      thresholdValue?: number;
      baselineValue?: number | null;
    };

    const validationError = validateAlertInput(body);
    if (validationError) {
      return c.json({ error: { code: 'INVALID_ALERT', message: validationError } }, 400);
    }

    let baselineValue: number | null =
      body.baselineValue !== undefined && body.baselineValue !== null
        ? Number(body.baselineValue)
        : null;
    let poolAddress = body.poolAddress?.trim() || null;

    // Capture live liquidity baseline automatically for liquidity_drop_pct alerts
    if (
      body.condition === 'liquidity_drop_pct' &&
      body.assetType === 'solana_token' &&
      body.tokenAddress &&
      baselineValue === null
    ) {
      const intel = await fetchSolanaTokenIntel(c.env, body.tokenAddress.trim());
      baselineValue = intel.liquidityUsd;
      poolAddress = poolAddress ?? intel.poolAddress;
    }

    const supabase = createSupabaseAdmin(c.env);
    const { data, error } = await supabase
      .from('price_alerts')
      .insert({
        wallet_address: auth.walletAddress,
        room_id: body.roomId?.trim() || null,
        asset_type: body.assetType!,
        token_address: body.tokenAddress?.trim() || null,
        pool_address: poolAddress,
        coingecko_id: body.coingeckoId?.trim() || null,
        symbol: body.symbol!.trim().toUpperCase().slice(0, 20),
        condition: body.condition!,
        threshold_value: Number(body.thresholdValue),
        baseline_value: baselineValue,
        is_active: true,
      })
      .select('*')
      .single();

    if (error || !data) {
      return c.json({ error: { code: 'DB_ERROR', message: error?.message ?? 'Failed to create alert' } }, 500);
    }

    return c.json({ alert: formatAlert(data as AlertRow) }, 201);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to create alert';
    return c.json({ error: { code: 'INTERNAL_ERROR', message } }, 500);
  }
});

alertRoutes.delete('/api/alerts/:id', requireAuth, async (c) => {
  const auth = c.get('auth')!;
  const alertId = c.req.param('id');

  try {
    const supabase = createSupabaseAdmin(c.env);
    const { error } = await supabase
      .from('price_alerts')
      .delete()
      .eq('id', alertId)
      .eq('wallet_address', auth.walletAddress);

    if (error) {
      return c.json({ error: { code: 'DB_ERROR', message: error.message } }, 500);
    }

    return c.json({ deleted: true, id: alertId });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to delete alert';
    return c.json({ error: { code: 'INTERNAL_ERROR', message } }, 500);
  }
});
