import { createCoinGeckoClient, parseFiniteNumber } from '../lib/coingecko';
import { computeAlphaCallRoiPct } from '../lib/ed25519';
import { broadcastRealtime, createSupabaseAdmin } from '../lib/supabase';
import { cgRoutes } from '../routes/cg';
import { isValidSolanaAddress, type Env } from '../types';

export interface MarketTickSummary {
  tokensRefreshed: number;
  callsUpdated: number;
  alertsTriggered: number;
  scheduledDispatched: number;
  edgeCachesWarmed: number;
  ts: string;
}

const PREWARM_CG_PATHS = [
  '/api/cg/solana/pulse?tab=trending&page=1',
  '/api/cg/solana/pulse?tab=new&page=1',
  '/api/cg/solana/pulse?tab=radar&page=1',
  '/api/cg/rwa/markets?page=1',
  '/api/cg/skr',
] as const;

async function prewarmEdgeCaches(env: Env): Promise<number> {
  const results = await Promise.allSettled(
    PREWARM_CG_PATHS.map(async (path) => {
      const req = new Request(`https://vyrona-edge-cache.internal${path}`, { method: 'GET' });
      const res = await cgRoutes.fetch(req, env);
      return res.ok;
    }),
  );
  return results.filter((r) => r.status === 'fulfilled' && r.value).length;
}

async function dispatchDueScheduledMessages(env: Env, nowIso: string): Promise<number> {
  const supabase = createSupabaseAdmin(env);
  const { data: dueRows, error } = await supabase
    .from('messages')
    .select('*')
    .not('scheduled_for', 'is', null)
    .is('dispatched_at', null)
    .is('deleted_at', null)
    .lte('scheduled_for', nowIso)
    .order('scheduled_for', { ascending: true })
    .limit(50);

  if (error || !dueRows || dueRows.length === 0) {
    return 0;
  }

  const senderWallets = Array.from(
    new Set(
      dueRows
        .map((r) => r.sender_wallet as string | null)
        .filter((w): w is string => Boolean(w)),
    ),
  );
  const profileMap = new Map<
    string,
    { skrDomain: string | null; hasSgt: boolean; displayName: string | null }
  >();
  if (senderWallets.length > 0) {
    const { data: profiles } = await supabase
      .from('users')
      .select('wallet_address, skr_domain, has_sgt, display_name')
      .in('wallet_address', senderWallets);
    for (const p of profiles ?? []) {
      profileMap.set(p.wallet_address as string, {
        skrDomain: (p.skr_domain as string | null) ?? null,
        hasSgt: Boolean(p.has_sgt),
        displayName: (p.display_name as string | null) ?? null,
      });
    }
  }

  let dispatched = 0;
  for (const row of dueRows) {
    const { data: updated, error: updErr } = await supabase
      .from('messages')
      .update({ dispatched_at: nowIso, created_at: nowIso })
      .eq('id', row.id)
      .is('dispatched_at', null)
      .select('*')
      .maybeSingle();

    if (updErr || !updated) continue;
    dispatched += 1;

    await supabase
      .from('rooms')
      .update({ updated_at: nowIso })
      .eq('id', updated.room_id);

    const sender = updated.sender_wallet ? profileMap.get(updated.sender_wallet as string) : null;
    const messageDto = {
      id: updated.id,
      roomId: updated.room_id,
      senderWallet: updated.sender_wallet,
      senderSkrDomain: sender?.skrDomain ?? null,
      senderHasSgt: sender?.hasSgt ?? false,
      senderDisplayName: sender?.displayName ?? null,
      replyToId: updated.reply_to_id,
      kind: updated.kind,
      body: updated.body,
      metadata: updated.metadata ?? {},
      reactions: updated.reactions ?? {},
      isPinned: Boolean(updated.is_pinned),
      editedAt: updated.edited_at ?? null,
      forwardedFrom: updated.forwarded_from ?? null,
      scheduledFor: updated.scheduled_for ?? null,
      dispatchedAt: updated.dispatched_at ?? null,
      encryptionVersion: updated.encryption_version ?? null,
      createdAt: updated.created_at,
    };

    await broadcastRealtime(env, `room:${updated.room_id}`, 'message:new', { message: messageDto });
  }

  return dispatched;
}

/**
 * Option B ($0 Free Tier) batched REST refresh:
 * - Fetches up to 100 active Solana token mints in ONE CoinGecko call (1 credit)
 * - Updates alpha_calls.current_price_usd, current_roi_pct, and lp_warning
 * - Evaluates active price_alerts and broadcasts Realtime events
 */
export async function runMarketTick(env: Env): Promise<MarketTickSummary> {
  const supabase = createSupabaseAdmin(env);
  const cg = createCoinGeckoClient(env);
  const nowIso = new Date().toISOString();

  const [{ data: activeCalls }, { data: activeAlerts }] = await Promise.all([
    supabase
      .from('alpha_calls')
      .select(
        'id, message_id, room_id, asset_type, token_address, pool_address, coingecko_id, symbol, direction, entry_price_usd, lp_warning',
      )
      .order('created_at', { ascending: false })
      .limit(100),
    supabase
      .from('price_alerts')
      .select('*')
      .eq('is_active', true)
      .limit(100),
  ]);

  const calls = activeCalls ?? [];
  const alerts = activeAlerts ?? [];

  // Collect up to 100 unique Solana base58 mint addresses (exact case preserved)
  const solanaAddressSet = new Set<string>();
  const rwaIdSet = new Set<string>();

  for (const call of calls) {
    if (call.asset_type === 'solana_token' && call.token_address && isValidSolanaAddress(call.token_address)) {
      solanaAddressSet.add(call.token_address);
    } else if (call.asset_type === 'rwa' && call.coingecko_id) {
      rwaIdSet.add(call.coingecko_id);
    }
  }
  for (const alert of alerts) {
    if (alert.asset_type === 'solana_token' && alert.token_address && isValidSolanaAddress(alert.token_address)) {
      solanaAddressSet.add(alert.token_address);
    } else if (alert.asset_type === 'rwa' && alert.coingecko_id) {
      rwaIdSet.add(alert.coingecko_id);
    }
  }

  const solanaAddresses = Array.from(solanaAddressSet).slice(0, 100);
  const priceMap: Record<string, { usd: number | null; change24hPct: number | null; liquidityUsd: number | null }> = {};

  // 1. Batched Solana on-chain price call (up to 100 addresses = 1 credit)
  if (solanaAddresses.length > 0) {
    const batchRes = await cg.onchain.simple.networks.tokenPrice.getAddresses(
      solanaAddresses.join(','),
      {
        network: 'solana',
        include_24hr_price_change: true,
        include_total_reserve_in_usd: true,
      },
    );
    const attrs = batchRes.data?.attributes;
    for (const addr of solanaAddresses) {
      priceMap[addr] = {
        usd: parseFiniteNumber(attrs?.token_prices?.[addr]),
        change24hPct: parseFiniteNumber(attrs?.h24_price_change_percentage?.[addr]),
        liquidityUsd: parseFiniteNumber(attrs?.total_reserve_in_usd?.[addr]),
      };
    }
  }

  // 2. Batched RWA price call if any RWA calls/alerts exist
  const rwaIds = Array.from(rwaIdSet).slice(0, 50);
  if (rwaIds.length > 0) {
    const rwaMarkets = await cg.rwas.getMarkets({
      ids: rwaIds.join(','),
      per_page: 50,
      sparkline: false,
      price_change_percentage: '24h',
    });
    for (const item of rwaMarkets ?? []) {
      priceMap[`rwa:${item.id}`] = {
        usd: parseFiniteNumber(item.tokenized_market_data?.current_price),
        change24hPct: parseFiniteNumber(item.tokenized_market_data?.price_change_percentage_24h),
        liquidityUsd: null,
      };
    }
  }

  // 3. Check recent LP drain warnings on up to 5 distinct active Solana call pools
  const poolLpWarningMap = new Map<string, boolean>();
  const uniquePools = Array.from(
    new Set(
      calls
        .map((c) => c.pool_address as string | null)
        .filter((p): p is string => Boolean(p && isValidSolanaAddress(p))),
    ),
  ).slice(0, 5);

  await Promise.allSettled(
    uniquePools.map(async (poolAddr) => {
      const evRes = await cg.onchain.networks.pools.liquidityEvents.get(poolAddr, {
        network: 'solana',
      });
      const removes = (evRes.data ?? []).slice(0, 10).filter((e) => e.attributes.kind === 'remove');
      const totalRemoved = removes.reduce((acc, e) => acc + (parseFiniteNumber(e.attributes.volume_in_usd) ?? 0), 0);
      poolLpWarningMap.set(
        poolAddr,
        removes.some((e) => (parseFiniteNumber(e.attributes.volume_in_usd) ?? 0) >= 25_000) ||
          totalRemoved >= 50_000,
      );
    }),
  );

  // 4. Update alpha_calls ROI & prepare Realtime broadcast
  const callUpdates: Array<{
    callId: string;
    messageId: string;
    roomId: string;
    currentPriceUsd: number;
    currentRoiPct: number;
    lpWarning: boolean;
  }> = [];

  for (const call of calls) {
    const key =
      call.asset_type === 'rwa'
        ? `rwa:${call.coingecko_id}`
        : (call.token_address as string | null);
    if (!key) continue;

    const latest = priceMap[key];
    if (!latest || latest.usd === null) continue;

    const roiPct = computeAlphaCallRoiPct({
      direction: call.direction as 'bullish' | 'bearish' | 'watch',
      entryPriceUsd: Number(call.entry_price_usd),
      currentPriceUsd: latest.usd,
    });
    if (roiPct === null) continue;

    const lpWarning = call.pool_address
      ? poolLpWarningMap.get(call.pool_address as string) ?? Boolean(call.lp_warning)
      : Boolean(call.lp_warning);

    await supabase
      .from('alpha_calls')
      .update({
        current_price_usd: latest.usd,
        current_roi_pct: roiPct,
        lp_warning: lpWarning,
        price_updated_at: nowIso,
      })
      .eq('id', call.id);

    callUpdates.push({
      callId: call.id as string,
      messageId: call.message_id as string,
      roomId: call.room_id as string,
      currentPriceUsd: latest.usd,
      currentRoiPct: roiPct,
      lpWarning,
    });
  }

  // 5. Evaluate active price & liquidity alerts
  let alertsTriggered = 0;
  for (const alert of alerts) {
    const key =
      alert.asset_type === 'rwa'
        ? `rwa:${alert.coingecko_id}`
        : (alert.token_address as string | null);
    if (!key) continue;
    const latest = priceMap[key];
    if (!latest) continue;

    const threshold = Number(alert.threshold_value);
    let observed: number | null = null;
    let triggered = false;

    if (alert.condition === 'price_above' && latest.usd !== null) {
      observed = latest.usd;
      triggered = latest.usd >= threshold;
    } else if (alert.condition === 'price_below' && latest.usd !== null) {
      observed = latest.usd;
      triggered = latest.usd <= threshold;
    } else if (
      alert.condition === 'liquidity_drop_pct' &&
      latest.liquidityUsd !== null &&
      alert.baseline_value !== null &&
      Number(alert.baseline_value) > 0
    ) {
      const baseLiq = Number(alert.baseline_value);
      const dropPct = ((baseLiq - latest.liquidityUsd) / baseLiq) * 100;
      observed = Number(dropPct.toFixed(2));
      triggered = dropPct >= threshold;
    }

    if (triggered && observed !== null) {
      alertsTriggered += 1;
      await supabase
        .from('price_alerts')
        .update({ is_active: false, triggered_at: nowIso })
        .eq('id', alert.id);

      await broadcastRealtime(env, `user:${alert.wallet_address}`, 'alert:triggered', {
        alertId: alert.id,
        roomId: alert.room_id ?? null,
        symbol: alert.symbol,
        tokenAddress: alert.token_address ?? null,
        condition: alert.condition,
        thresholdValue: threshold,
        observedValue: observed,
        triggeredAt: nowIso,
      });
    }
  }

  // 6. Broadcast batched price:tick and call:roi to market:ticks
  const compactPrices: Record<string, { usd: number | null; change24hPct: number | null }> = {};
  for (const [k, v] of Object.entries(priceMap)) {
    compactPrices[k] = { usd: v.usd, change24hPct: v.change24hPct };
  }

  if (Object.keys(compactPrices).length > 0) {
    await broadcastRealtime(env, 'market:ticks', 'price:tick', {
      ts: nowIso,
      prices: compactPrices,
    });
  }

  if (callUpdates.length > 0) {
    await broadcastRealtime(env, 'market:ticks', 'call:roi', {
      ts: nowIso,
      updates: callUpdates,
    });
  }

  const [scheduledDispatched, edgeCachesWarmed] = await Promise.all([
    dispatchDueScheduledMessages(env, nowIso).catch(() => 0),
    prewarmEdgeCaches(env).catch(() => 0),
  ]);

  return {
    tokensRefreshed: Object.keys(priceMap).length,
    callsUpdated: callUpdates.length,
    alertsTriggered,
    scheduledDispatched,
    edgeCachesWarmed,
    ts: nowIso,
  };
}
