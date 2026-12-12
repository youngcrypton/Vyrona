import { createCoinGeckoClient } from '../lib/coingecko';
import { createSupabaseAdmin } from '../lib/supabase';
import { buildUnfurledTokenCard } from '../routes/cg';
import { isValidSolanaAddress, type Env } from '../types';

const SKR_TOKEN_MINT = 'SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3';

export interface SeedSummary {
  dateKey: string;
  insertedCount: number;
  skippedExistingCount: number;
  channelsSeeded: Record<string, number>;
}

export function buildDailySeedKey(prefix: string, id: string, date = new Date()): string {
  const day = date.toISOString().slice(0, 10);
  return `${prefix}:${id}:${day}`;
}

function extractMintFromRel(relId: string | undefined): string | null {
  if (!relId) return null;
  const idx = relId.indexOf('_');
  const candidate = idx >= 0 ? relId.slice(idx + 1) : relId;
  return isValidSolanaAddress(candidate) ? candidate : null;
}

/**
 * Idempotent live CoinGecko channel seeder:
 * - Solana Pulse: live trending Solana DEX token cards
 * - RWA & xStocks: live CoinGecko RWA/xStocks cards (issuer-aware)
 * - Seeker Verified Alpha: live SKR + good_gt_score Megafilter watch cards
 */
export async function runLiveChannelSeeder(env: Env): Promise<SeedSummary> {
  const supabase = createSupabaseAdmin(env);
  const cg = createCoinGeckoClient(env);
  const today = new Date();
  const dateKey = today.toISOString().slice(0, 10);

  const { data: rooms } = await supabase
    .from('rooms')
    .select('id, slug')
    .in('slug', ['solana-pulse', 'rwa-xstocks', 'seeker-verified-alpha']);

  const roomBySlug = new Map<string, string>();
  for (const r of rooms ?? []) {
    if (r.slug) roomBySlug.set(r.slug as string, r.id as string);
  }

  // Fetch existing seed keys in those channels to prevent duplicates
  const roomIds = Array.from(roomBySlug.values());
  const existingKeys = new Set<string>();
  if (roomIds.length > 0) {
    const { data: existingMsgs } = await supabase
      .from('messages')
      .select('metadata')
      .in('room_id', roomIds)
      .order('created_at', { ascending: false })
      .limit(120);

    for (const m of existingMsgs ?? []) {
      const seedKey = (m.metadata as { seedKey?: string } | null)?.seedKey;
      if (seedKey) existingKeys.add(seedKey);
    }
  }

  let insertedCount = 0;
  let skippedExistingCount = 0;
  const channelsSeeded: Record<string, number> = {
    'solana-pulse': 0,
    'rwa-xstocks': 0,
    'seeker-verified-alpha': 0,
  };

  async function seedCardIfMissing(params: {
    slug: 'solana-pulse' | 'rwa-xstocks' | 'seeker-verified-alpha';
    seedKey: string;
    body: string;
    ref: { assetType: 'solana_token' | 'rwa'; id: string };
  }) {
    const roomId = roomBySlug.get(params.slug);
    if (!roomId) return;
    if (existingKeys.has(params.seedKey)) {
      skippedExistingCount += 1;
      return;
    }

    const card = await buildUnfurledTokenCard(env, params.ref);
    if (!card) return;

    const { error } = await supabase.from('messages').insert({
      room_id: roomId,
      sender_wallet: null,
      kind: 'token_card',
      body: params.body,
      metadata: {
        seedKey: params.seedKey,
        tokenCard: card,
      },
      encryption_version: null,
    });

    if (!error) {
      existingKeys.add(params.seedKey);
      insertedCount += 1;
      channelsSeeded[params.slug] += 1;
    }
  }

  const [trendingRes, radarRes, rwaRes] = await Promise.allSettled([
    cg.onchain.networks.trendingPools.getNetwork('solana', {
      include: 'base_token',
      duration: '24h',
    }),
    cg.onchain.pools.megafilter.get({
      networks: 'solana',
      checks: 'good_gt_score',
      include: 'base_token',
      sort: 'h24_volume_usd_desc',
      reserve_in_usd_min: 50_000,
    }),
    cg.rwas.getMarkets({
      per_page: 5,
      order: 'market_cap_desc',
      sparkline: false,
    }),
  ]);

  // 1. Seed Solana Pulse with top 2 live trending Solana tokens
  if (trendingRes.status === 'fulfilled') {
    const picked = new Set<string>();
    for (const pool of trendingRes.value.data ?? []) {
      const mint = extractMintFromRel(pool.relationships?.base_token?.data?.id);
      if (!mint || picked.has(mint)) continue;
      picked.add(mint);
      await seedCardIfMissing({
        slug: 'solana-pulse',
        seedKey: buildDailySeedKey('pulse-trending', mint, today),
        body: `Trending on Solana DEX (${pool.attributes.name}) — live CoinGecko liquidity & safety card:`,
        ref: { assetType: 'solana_token', id: mint },
      });
      if (picked.size >= 2) break;
    }
  }

  // 2. Seed RWA & xStocks with top 2 live CoinGecko RWA markets
  if (rwaRes.status === 'fulfilled') {
    for (const rwa of (rwaRes.value ?? []).slice(0, 2)) {
      await seedCardIfMissing({
        slug: 'rwa-xstocks',
        seedKey: buildDailySeedKey('rwa-market', rwa.id, today),
        body: `Live RWA Market Feed · ${rwa.name} (${rwa.symbol.toUpperCase()}) — regulated issuer controls exempt from mint/freeze risk:`,
        ref: { assetType: 'rwa', id: rwa.id },
      });
    }
  }

  // 3. Seed Seeker Verified Alpha with live SKR card + top good_gt_score Solana token
  await seedCardIfMissing({
    slug: 'seeker-verified-alpha',
    seedKey: buildDailySeedKey('alpha-skr', SKR_TOKEN_MINT, today),
    body: 'Seeker Ecosystem Watch · Live SKR on-chain liquidity, holder distribution & GT Score snapshot:',
    ref: { assetType: 'solana_token', id: SKR_TOKEN_MINT },
  });

  if (radarRes.status === 'fulfilled') {
    for (const pool of radarRes.value.data ?? []) {
      const mint = extractMintFromRel(pool.relationships?.base_token?.data?.id);
      if (!mint || mint === SKR_TOKEN_MINT) continue;
      await seedCardIfMissing({
        slug: 'seeker-verified-alpha',
        seedKey: buildDailySeedKey('alpha-radar', mint, today),
        body: `High-GT Radar Signal (${pool.attributes.name}) — passed good_gt_score & >= $50K liquidity filter:`,
        ref: { assetType: 'solana_token', id: mint },
      });
      break;
    }
  }

  return {
    dateKey,
    insertedCount,
    skippedExistingCount,
    channelsSeeded,
  };
}
