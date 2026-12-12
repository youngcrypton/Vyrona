import { Hono } from 'hono';
import {
  cachedEdgeJson,
  COINGECKO_MARKET_ATTRIBUTION,
  createCoinGeckoClient,
  GECKOTERMINAL_ONCHAIN_ATTRIBUTION,
  parseFiniteNumber,
} from '../lib/coingecko';
import {
  evaluateVyronaSafetyHeuristic,
  isActiveAuthority,
  parseSolanaHolderBuckets,
  type SolanaHolderBuckets,
  type VyronaSafetyHeuristic,
} from '../lib/heuristics';
import {
  formatSolanaDexLabel,
  groupAndRankSolanaSearch,
  normalizeSearchQuery,
  type RawSearchPool,
} from '../lib/pulseSearch';
import { resolveMissingSolanaLogosOnChain, sanitizeLogoUrl } from '../lib/solanaTokenLogos';
import { createSupabaseAdmin } from '../lib/supabase';
import {
  filterSolanaWalletBalances,
  WALLET_PNL_DISCLAIMER,
  type RawWalletBalanceItem,
} from '../lib/walletFilter';
import { requireAuth } from '../middleware/auth';
import { isValidSolanaAddress, type AppVariables, type Env } from '../types';

export { sanitizeLogoUrl };

const SKR_TOKEN_MINT = 'SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3';
const NATIVE_SOL_ADDRESS = '11111111111111111111111111111111';
const WSOL_MINT_ADDRESS = 'So11111111111111111111111111111111111111112';

export async function fetchSolanaLogoMap(
  env: Env,
  addresses: string[],
): Promise<Record<string, string | null>> {
  const result: Record<string, string | null> = {};
  const querySet = new Set<string>();

  for (const addr of addresses) {
    if (addr === NATIVE_SOL_ADDRESS) {
      querySet.add(WSOL_MINT_ADDRESS);
    } else if (isValidSolanaAddress(addr)) {
      querySet.add(addr);
    }
  }

  const uniqueMints = Array.from(querySet).slice(0, 50);
  if (uniqueMints.length === 0) return result;

  try {
    const cg = createCoinGeckoClient(env);
    const multiRes = await cg.onchain.networks.tokens.multi.getAddresses(uniqueMints.join(','), {
      network: 'solana',
    });
    for (const tok of multiRes.data ?? []) {
      const addr = tok.attributes?.address;
      if (addr) {
        result[addr] = sanitizeLogoUrl(tok.attributes?.image_url);
      }
    }
  } catch {
    // Non-fatal logo enrichment failure
  }

  const missingMints = uniqueMints.filter((mint) => !result[mint]);
  if (missingMints.length > 0) {
    const onChainFallback = await resolveMissingSolanaLogosOnChain(env, missingMints);
    for (const [mint, url] of Object.entries(onChainFallback)) {
      if (url) result[mint] = url;
    }
  }

  if (result[WSOL_MINT_ADDRESS]) {
    result[NATIVE_SOL_ADDRESS] = result[WSOL_MINT_ADDRESS];
  }

  return result;
}

const ALLOWED_OHLCV_AGGREGATES: Record<'day' | 'hour' | 'minute' | 'second', string[]> = {
  day: ['1'],
  hour: ['1', '4', '12'],
  minute: ['1', '5', '15'],
  second: ['1', '15', '30'],
};

export interface TokenCardSnapshot {
  assetType: 'solana_token' | 'rwa';
  id: string;
  tokenAddress: string | null;
  poolAddress: string | null;
  name: string;
  symbol: string;
  priceUsd: number | null;
  change24hPct: number | null;
  liquidityUsd: number | null;
  volume24hUsd: number | null;
  marketCapUsd: number | null;
  gtScore: number | null;
  isRwa: boolean;
  isNsfw: boolean;
  gtVerified: boolean;
  coingeckoCoinId: string | null;
  mintAuthorityActive: boolean;
  freezeAuthorityActive: boolean;
  holderBuckets: SolanaHolderBuckets | null;
  sparkline7d: number[];
  imageUrl: string | null;
  heuristic: VyronaSafetyHeuristic;
  attribution: typeof COINGECKO_MARKET_ATTRIBUTION | typeof GECKOTERMINAL_ONCHAIN_ATTRIBUTION;
  updatedAt: string;
}

function isRwaTagged(categories: string[] | undefined, name: string, symbol: string): boolean {
  const joined = `${(categories ?? []).join(' ')} ${name} ${symbol}`.toLowerCase();
  return (
    joined.includes('real world asset') ||
    joined.includes('tokenized stock') ||
    joined.includes('xstock') ||
    /\brwa\b/.test(joined)
  );
}

function extractTokenAddressFromRelationshipId(relId: string | undefined): string | null {
  if (!relId) return null;
  const idx = relId.indexOf('_');
  const candidate = idx >= 0 ? relId.slice(idx + 1) : relId;
  return isValidSolanaAddress(candidate) ? candidate : null;
}

function stripHtmlTags(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.length > 0 ? cleaned.slice(0, 600) : null;
}

function sanitizeHttpsLink(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (trimmed.startsWith('https://')) return trimmed;
  return null;
}

export interface TokenTimeframeMetrics {
  m5: number | null;
  m15: number | null;
  h1: number | null;
  h6: number | null;
  h24: number | null;
}

export interface TokenTxWindow {
  buys: number;
  sells: number;
  buyers: number;
  sellers: number;
}

export interface TokenFundamentals {
  marketCapRank: number | null;
  high24hUsd: number | null;
  low24hUsd: number | null;
  athUsd: number | null;
  athChangePct: number | null;
  athDate: string | null;
  atlUsd: number | null;
  atlChangePct: number | null;
  circulatingSupply: number | null;
  totalSupply: number | null;
  maxSupply: number | null;
  change7dPct: number | null;
  change30dPct: number | null;
  change1yPct: number | null;
}

export interface TokenTradeItem {
  id: string;
  kind: 'buy' | 'sell';
  volumeUsd: number | null;
  priceUsd: number | null;
  dex: string | null;
  txHash: string;
  blockTimestamp: string;
}

export async function fetchSolanaTokenIntel(env: Env, address: string): Promise<TokenCardSnapshot & {
  holdersCount: number | null;
  topHolders: Array<{ rank: number; address: string; percentage: number | null; valueUsd: number | null; label: string | null }>;
  gtScoreDetails: { pool?: number; transaction?: number; creation?: number; holders?: number; info?: number } | null;
  fdvUsd: number | null;
  websites: string[];
  poolName: string | null;
  poolDex: string | null;
  poolCreatedAt: string | null;
  priceChanges: TokenTimeframeMetrics;
  volumes: TokenTimeframeMetrics;
  transactions: { h1: TokenTxWindow | null; h24: TokenTxWindow | null };
  developerHoldingPct: number | null;
  launchpadDetails: { completed: boolean; completedAt: string | null; graduationPercentage: number | null } | null;
  description: string | null;
  categories: string[];
  links: { website: string | null; twitter: string | null; discord: string | null; solscan: string };
  fundamentals: TokenFundamentals | null;
  trades: TokenTradeItem[];
}> {
  const cg = createCoinGeckoClient(env);

  const [infoResult, multiResult, holdersResult, ohlcvResult, tradesResult] = await Promise.allSettled([
    cg.onchain.networks.tokens.info.get(address, { network: 'solana' }),
    cg.onchain.networks.tokens.multi.getAddresses(address, {
      network: 'solana',
      include: 'top_pools',
    }),
    cg.onchain.networks.tokens.topHolders.get(address, {
      network: 'solana',
      holders: '40',
    }),
    cg.onchain.networks.tokens.ohlcv.getTimeframe('hour', {
      network: 'solana',
      token_address: address,
      aggregate: '4',
      limit: 42,
    }),
    cg.onchain.networks.tokens.trades.get(address, {
      network: 'solana',
    }),
  ]);

  if (infoResult.status === 'rejected' && multiResult.status === 'rejected') {
    throw infoResult.reason ?? multiResult.reason ?? new Error('Token not found on Solana');
  }

  const infoAttr = infoResult.status === 'fulfilled' ? infoResult.value.data?.attributes : undefined;
  const tokenItem = multiResult.status === 'fulfilled' ? multiResult.value.data?.[0] : undefined;
  const topPool = multiResult.status === 'fulfilled' ? multiResult.value.included?.[0] : undefined;

  const name = infoAttr?.name ?? tokenItem?.attributes?.name ?? 'Unknown Token';
  const symbol = infoAttr?.symbol ?? tokenItem?.attributes?.symbol ?? 'TOKEN';
  const priceUsd = parseFiniteNumber(tokenItem?.attributes?.price_usd);
  const change24hPct = parseFiniteNumber(topPool?.attributes?.price_change_percentage?.h24);
  const liquidityUsd = parseFiniteNumber(
    topPool?.attributes?.reserve_in_usd ?? tokenItem?.attributes?.total_reserve_in_usd,
  );
  const volume24hUsd = parseFiniteNumber(
    tokenItem?.attributes?.volume_usd?.h24 ?? topPool?.attributes?.volume_usd?.h24,
  );
  const marketCapUsd = parseFiniteNumber(tokenItem?.attributes?.market_cap_usd);
  const fdvUsd = parseFiniteNumber(tokenItem?.attributes?.fdv_usd);
  const gtScore = parseFiniteNumber(infoAttr?.gt_score);
  const isNsfw = Boolean(infoAttr?.is_nsfw);
  const gtVerified = Boolean(infoAttr?.gt_verified);
  const coingeckoCoinId = infoAttr?.coingecko_coin_id ?? tokenItem?.attributes?.coingecko_coin_id ?? null;
  const isRwa = isRwaTagged(infoAttr?.categories, name, symbol);
  const holderBuckets = parseSolanaHolderBuckets(infoAttr?.holders?.distribution_percentage);

  const mintAuthorityActive = isActiveAuthority(infoAttr?.mint_authority);
  const freezeAuthorityActive = isActiveAuthority(infoAttr?.freeze_authority);

  const heuristic = evaluateVyronaSafetyHeuristic({
    isRwa,
    isNsfw,
    gtScore,
    gtVerified,
    coingeckoCoinId,
    mintAuthority: infoAttr?.mint_authority,
    freezeAuthority: infoAttr?.freeze_authority,
    liquidityUsd,
    holderBuckets,
  });

  // Optional 5-minute cached CoinGecko full fundamentals when token has a CoinGecko ID
  let fundamentals: TokenFundamentals | null = null;
  let coinDescription: string | null = null;
  let coinCategories: string[] = [];
  let coinWebsite: string | null = null;
  let coinTwitter: string | null = null;
  let coinDiscord: string | null = null;

  if (coingeckoCoinId) {
    try {
      const { data: coinPayload } = await cachedEdgeJson(
        `https://vyrona-edge-cache.internal/__coin_fundamentals/${encodeURIComponent(coingeckoCoinId)}`,
        300,
        async () => {
          const coinRes = await cg.coins.getID(coingeckoCoinId, {
            localization: false,
            tickers: false,
            market_data: true,
            community_data: false,
            developer_data: false,
            sparkline: false,
          });
          const md = coinRes.market_data;
          const chatUrls = coinRes.links?.chat_url ?? [];
          const discordFromChat = chatUrls.find((u) => typeof u === 'string' && u.toLowerCase().includes('discord')) ?? null;
          return {
            fundamentals: {
              marketCapRank: coinRes.market_cap_rank ?? md?.market_cap_rank ?? null,
              high24hUsd: parseFiniteNumber(md?.high_24h?.usd),
              low24hUsd: parseFiniteNumber(md?.low_24h?.usd),
              athUsd: parseFiniteNumber(md?.ath?.usd),
              athChangePct: parseFiniteNumber(md?.ath_change_percentage?.usd),
              athDate: md?.ath_date?.usd ?? null,
              atlUsd: parseFiniteNumber(md?.atl?.usd),
              atlChangePct: parseFiniteNumber(md?.atl_change_percentage?.usd),
              circulatingSupply: parseFiniteNumber(md?.circulating_supply),
              totalSupply: parseFiniteNumber(md?.total_supply),
              maxSupply: parseFiniteNumber(md?.max_supply),
              change7dPct: parseFiniteNumber(md?.price_change_percentage_7d_in_currency?.usd ?? md?.price_change_percentage_7d),
              change30dPct: parseFiniteNumber(md?.price_change_percentage_30d_in_currency?.usd ?? md?.price_change_percentage_30d),
              change1yPct: parseFiniteNumber(md?.price_change_percentage_1y_in_currency?.usd ?? md?.price_change_percentage_1y),
            },
            description: stripHtmlTags(coinRes.description?.en),
            categories: (coinRes.categories ?? []).filter(Boolean).slice(0, 8),
            website: sanitizeHttpsLink(coinRes.links?.homepage?.[0]),
            twitter: coinRes.links?.twitter_screen_name
              ? `https://x.com/${coinRes.links.twitter_screen_name.replace(/^@/, '')}`
              : null,
            discord: sanitizeHttpsLink(discordFromChat),
          };
        },
      );
      fundamentals = (coinPayload.fundamentals as TokenFundamentals | null) ?? null;
      coinDescription = (coinPayload.description as string | null) ?? null;
      coinCategories = Array.isArray(coinPayload.categories) ? (coinPayload.categories as string[]) : [];
      coinWebsite = (coinPayload.website as string | null) ?? null;
      coinTwitter = (coinPayload.twitter as string | null) ?? null;
      coinDiscord = (coinPayload.discord as string | null) ?? null;
    } catch {
      // Non-fatal: on-chain data still renders cleanly
    }
  }

  const ohlcvList =
    ohlcvResult.status === 'fulfilled' ? ohlcvResult.value.data?.attributes?.ohlcv_list ?? [] : [];
  // CoinGecko OHLCV returns newest-first; reverse for left-to-right sparkline using close prices [idx 4]
  const sparkline7d = [...ohlcvList]
    .reverse()
    .map((candle) => Number(candle[4]))
    .filter((n) => Number.isFinite(n));

  const topHoldersRaw =
    holdersResult.status === 'fulfilled' ? holdersResult.value.data?.attributes?.holders ?? [] : [];
  const topHolders = topHoldersRaw.slice(0, 10).map((h) => ({
    rank: h.rank,
    address: h.address,
    percentage: parseFiniteNumber(h.percentage),
    valueUsd: parseFiniteNumber(h.value),
    label: h.label ?? null,
  }));

  const tradesRaw =
    tradesResult.status === 'fulfilled' ? tradesResult.value.data ?? [] : [];
  const trades: TokenTradeItem[] = tradesRaw.slice(0, 10).map((t) => {
    const kind: 'buy' | 'sell' = t.attributes.kind?.toLowerCase() === 'sell' ? 'sell' : 'buy';
    const priceVal =
      kind === 'buy'
        ? parseFiniteNumber(t.attributes.price_to_in_usd) ?? parseFiniteNumber(t.attributes.price_from_in_usd)
        : parseFiniteNumber(t.attributes.price_from_in_usd) ?? parseFiniteNumber(t.attributes.price_to_in_usd);
    return {
      id: t.id,
      kind,
      volumeUsd: parseFiniteNumber(t.attributes.volume_in_usd),
      priceUsd: priceVal,
      dex: t.attributes.pool_dex ?? null,
      txHash: t.attributes.tx_hash,
      blockTimestamp: t.attributes.block_timestamp,
    };
  });

  const pcp = topPool?.attributes?.price_change_percentage;
  const vol = topPool?.attributes?.volume_usd;
  const txs = topPool?.attributes?.transactions;

  const parseTxWindow = (
    w: { buys?: number; sells?: number; buyers?: number; sellers?: number } | undefined,
  ): TokenTxWindow | null => {
    if (!w) return null;
    const buys = Number(w.buys ?? 0);
    const sells = Number(w.sells ?? 0);
    const buyers = Number(w.buyers ?? 0);
    const sellers = Number(w.sellers ?? 0);
    if (buys === 0 && sells === 0 && buyers === 0 && sellers === 0) return null;
    return { buys, sells, buyers, sellers };
  };

  let imageUrl = sanitizeLogoUrl(infoAttr?.image_url ?? tokenItem?.attributes?.image_url);
  if (!imageUrl) {
    const fallback = await resolveMissingSolanaLogosOnChain(env, [address]);
    imageUrl = fallback[address] ?? null;
  }

  const infoWebsite = sanitizeHttpsLink(infoAttr?.websites?.[0]);
  const infoTwitter = infoAttr?.twitter_handle
    ? `https://x.com/${infoAttr.twitter_handle.replace(/^@/, '')}`
    : null;
  const infoDiscord = sanitizeHttpsLink(infoAttr?.discord_url);

  const mergedCategories = Array.from(
    new Set([...(infoAttr?.categories ?? []), ...coinCategories].filter((c) => Boolean(c && c.trim()))),
  ).slice(0, 8);

  return {
    assetType: 'solana_token',
    id: address,
    tokenAddress: address,
    poolAddress: topPool?.attributes?.address ?? null,
    poolName: topPool?.attributes?.name ?? null,
    poolDex: topPool?.relationships?.dex?.data?.id ?? null,
    poolCreatedAt: topPool?.attributes?.pool_created_at ?? null,
    name,
    symbol,
    priceUsd,
    change24hPct,
    liquidityUsd,
    volume24hUsd,
    marketCapUsd,
    fdvUsd,
    gtScore,
    gtScoreDetails: infoAttr?.gt_score_details
      ? {
          creation: infoAttr.gt_score_details.creation,
          holders: infoAttr.gt_score_details.holders,
          info: infoAttr.gt_score_details.info,
          pool: infoAttr.gt_score_details.pool,
          transaction: infoAttr.gt_score_details.transaction,
        }
      : null,
    isRwa,
    isNsfw,
    gtVerified,
    coingeckoCoinId,
    mintAuthorityActive,
    freezeAuthorityActive,
    holderBuckets,
    holdersCount: infoAttr?.holders?.count ?? null,
    topHolders,
    sparkline7d,
    imageUrl,
    websites: infoAttr?.websites ?? [],
    priceChanges: {
      m5: parseFiniteNumber(pcp?.m5),
      m15: parseFiniteNumber(pcp?.m15),
      h1: parseFiniteNumber(pcp?.h1),
      h6: parseFiniteNumber(pcp?.h6),
      h24: parseFiniteNumber(pcp?.h24),
    },
    volumes: {
      m5: parseFiniteNumber(vol?.m5),
      m15: parseFiniteNumber(vol?.m15),
      h1: parseFiniteNumber(vol?.h1),
      h6: parseFiniteNumber(vol?.h6),
      h24: parseFiniteNumber(vol?.h24),
    },
    transactions: {
      h1: parseTxWindow(txs?.h1),
      h24: parseTxWindow(txs?.h24),
    },
    developerHoldingPct: parseFiniteNumber(infoAttr?.developer_holding_percentage),
    launchpadDetails: infoAttr?.launchpad_details
      ? {
          completed: Boolean(infoAttr.launchpad_details.completed),
          completedAt: infoAttr.launchpad_details.completed_at ?? null,
          graduationPercentage: parseFiniteNumber(infoAttr.launchpad_details.graduation_percentage),
        }
      : null,
    description: stripHtmlTags(infoAttr?.description) ?? coinDescription,
    categories: mergedCategories,
    links: {
      website: infoWebsite ?? coinWebsite,
      twitter: infoTwitter ?? coinTwitter,
      discord: infoDiscord ?? coinDiscord,
      solscan: `https://solscan.io/token/${address}`,
    },
    fundamentals,
    trades,
    heuristic,
    attribution: GECKOTERMINAL_ONCHAIN_ATTRIBUTION,
    updatedAt: new Date().toISOString(),
  };
}

export async function fetchRwaIntel(env: Env, rwaId: string) {
  const cg = createCoinGeckoClient(env);
  const [rwaRes, chartRes, tickersRes] = await Promise.all([
    cg.rwas.getID(rwaId, {
      tokenized_market_data: true,
      perps_market_data: true,
      sparkline: true,
      tokens: true,
    }),
    cg.rwas.marketChart.get(rwaId, { days: '7' }).catch(() => null),
    cg.rwas.tickers
      .get(rwaId, {
        depth: true,
        dex_pair_format: 'symbol',
        order: 'volume_desc',
      })
      .catch(() => null),
  ]);

  const md = rwaRes.tokenized_market_data;
  const perps = rwaRes.perps_market_data;
  const sparklineFromField = md?.sparkline_in_7d?.price ?? [];
  const sparklineFromChart = (chartRes?.tokenized_prices ?? [])
    .map((pt) => Number(pt[1]))
    .filter((n) => Number.isFinite(n));
  const sparkline7d = sparklineFromField.length >= 2 ? sparklineFromField : sparklineFromChart;

  const rawTokens = (rwaRes.tokens ?? []).slice(0, 12);
  const rwaTokens = rawTokens.map((t) => {
    const platforms = t.platforms ?? {};
    const solanaAddress =
      typeof platforms.solana === 'string' && isValidSolanaAddress(platforms.solana)
        ? platforms.solana
        : null;
    return {
      id: t.id ?? '',
      name: t.name ?? rwaRes.name,
      symbol: (t.symbol ?? rwaRes.symbol).toUpperCase(),
      issuerId: t.issuer_details?.id ?? null,
      issuerName: t.issuer_details?.name ?? null,
      chains: Object.keys(platforms),
      solanaAddress,
    };
  });

  // Prefer a Solana-backed tokenized version if available, otherwise the first listed token
  const primaryCoinId =
    rwaTokens.find((t) => t.solanaAddress && t.id)?.id ??
    rwaTokens.find((t) => t.id)?.id ??
    null;

  let fundamentals: {
    marketCapRank: number | null;
    circulatingSupply: number | null;
    totalSupply: number | null;
    maxSupply: number | null;
    athUsd: number | null;
    athChangePct: number | null;
    athDate: string | null;
    atlUsd: number | null;
    atlDate: string | null;
    high24hUsd: number | null;
    low24hUsd: number | null;
    change7dPct: number | null;
    change30dPct: number | null;
    change1yPct: number | null;
  } | null = null;
  let description: string | null = null;
  let categories: string[] = [];
  let links: {
    website: string | null;
    twitter: string | null;
    discord: string | null;
    solscan: string | null;
  } = {
    website: rwaRes.web_slug ? `https://www.coingecko.com/en/rwa/${rwaRes.web_slug}` : null,
    twitter: null,
    discord: null,
    solscan: null,
  };

  const solanaMint = rwaTokens.find((t) => t.solanaAddress)?.solanaAddress ?? null;
  if (solanaMint) {
    links.solscan = `https://solscan.io/token/${solanaMint}`;
  }

  if (primaryCoinId) {
    try {
      const coinCacheKey = `https://vyrona-edge-cache.internal/cg-coin-v1/${encodeURIComponent(primaryCoinId)}`;
      const { data: coinData } = await cachedEdgeJson(coinCacheKey, 300, async () => {
        const res = await cg.coins.getID(primaryCoinId, {
          localization: false,
          tickers: false,
          market_data: true,
          community_data: false,
          developer_data: false,
          sparkline: false,
        });
        return res as unknown as Record<string, unknown>;
      });

      const coinMd = coinData.market_data as
        | {
            circulating_supply?: number | null;
            total_supply?: number | null;
            max_supply?: number | null;
            ath?: { usd?: number | null };
            ath_change_percentage?: { usd?: number | null };
            ath_date?: { usd?: string | null };
            atl?: { usd?: number | null };
            atl_date?: { usd?: string | null };
          }
        | undefined;
      const coinDesc = coinData.description as { en?: string } | undefined;
      const coinLinks = coinData.links as
        | { homepage?: string[]; twitter_screen_name?: string; chat_url?: string[] }
        | undefined;

      description = stripHtmlTags(coinDesc?.en);
      categories = Array.isArray(coinData.categories)
        ? (coinData.categories as string[]).filter((s) => typeof s === 'string' && s.trim().length > 0).slice(0, 6)
        : [];
      const firstHomepage = (coinLinks?.homepage ?? []).find((u) => typeof u === 'string' && u.startsWith('https://')) ?? null;
      const twitterHandle = coinLinks?.twitter_screen_name?.trim() || null;
      const discordUrl =
        (coinLinks?.chat_url ?? []).find((u) => typeof u === 'string' && u.includes('discord')) ?? null;
      links = {
        website: firstHomepage ?? links.website,
        twitter: twitterHandle ? `https://x.com/${twitterHandle.replace(/^@/, '')}` : null,
        discord: discordUrl && discordUrl.startsWith('https://') ? discordUrl : null,
        solscan: links.solscan,
      };
      fundamentals = {
        marketCapRank: parseFiniteNumber(coinData.market_cap_rank as number | null | undefined),
        circulatingSupply: parseFiniteNumber(coinMd?.circulating_supply),
        totalSupply: parseFiniteNumber(coinMd?.total_supply),
        maxSupply: parseFiniteNumber(coinMd?.max_supply),
        athUsd: parseFiniteNumber(coinMd?.ath?.usd),
        athChangePct: parseFiniteNumber(coinMd?.ath_change_percentage?.usd),
        athDate: coinMd?.ath_date?.usd ?? null,
        atlUsd: parseFiniteNumber(coinMd?.atl?.usd),
        atlDate: coinMd?.atl_date?.usd ?? null,
        high24hUsd: parseFiniteNumber(md?.high_24h),
        low24hUsd: parseFiniteNumber(md?.low_24h),
        change7dPct: parseFiniteNumber(md?.price_change_percentage_7d_in_currency),
        change30dPct: parseFiniteNumber(md?.price_change_percentage_30d_in_currency),
        change1yPct: parseFiniteNumber(md?.price_change_percentage_1y_in_currency),
      };
    } catch {
      // Non-fatal: RWA endpoint already provides core data
    }
  }

  const rwaTickers = (tickersRes?.tickers ?? [])
    .filter((tk) => !tk.is_stale && !tk.is_anomaly)
    .slice(0, 12)
    .map((tk) => ({
      marketName: tk.market?.name ?? 'Exchange',
      marketIdentifier: tk.market?.identifier ?? null,
      marketLogo: sanitizeLogoUrl(tk.market?.logo),
      pair: `${tk.base}/${tk.target}`,
      priceUsd: parseFiniteNumber(tk.converted_last?.usd ?? tk.last),
      volume24hUsd: parseFiniteNumber(tk.converted_volume?.usd),
      spreadPct: parseFiniteNumber(tk.bid_ask_spread_percentage),
      costToMoveUpUsd: parseFiniteNumber(tk.cost_to_move_up_usd),
      costToMoveDownUsd: parseFiniteNumber(tk.cost_to_move_down_usd),
      tradeUrl: tk.trade_url && tk.trade_url.startsWith('https://') ? tk.trade_url : null,
      lastTradedAt: tk.last_traded_at ?? tk.timestamp ?? null,
    }));

  const heuristic = evaluateVyronaSafetyHeuristic({ isRwa: true });

  return {
    assetType: 'rwa' as const,
    id: rwaRes.id,
    tokenAddress: solanaMint,
    poolAddress: null,
    name: rwaRes.name,
    symbol: rwaRes.symbol.toUpperCase(),
    rwaAssetType: rwaRes.asset_type,
    priceUsd: parseFiniteNumber(md?.current_price),
    change24hPct: parseFiniteNumber(
      md?.price_change_percentage_24h ?? md?.price_change_percentage_24h_in_currency,
    ),
    high24hUsd: parseFiniteNumber(md?.high_24h),
    low24hUsd: parseFiniteNumber(md?.low_24h),
    priceChange24hUsd: parseFiniteNumber(md?.price_change_24h),
    marketCapChange24hPct: parseFiniteNumber(md?.market_cap_change_percentage_24h),
    rwaPriceChanges: {
      h1: parseFiniteNumber(md?.price_change_percentage_1h_in_currency),
      h24: parseFiniteNumber(md?.price_change_percentage_24h_in_currency ?? md?.price_change_percentage_24h),
      d7: parseFiniteNumber(md?.price_change_percentage_7d_in_currency),
      d14: parseFiniteNumber(md?.price_change_percentage_14d_in_currency),
      d30: parseFiniteNumber(md?.price_change_percentage_30d_in_currency),
      d200: parseFiniteNumber(md?.price_change_percentage_200d_in_currency),
      y1: parseFiniteNumber(md?.price_change_percentage_1y_in_currency),
    },
    perpsMarketData:
      perps && (perps.open_interest_24h != null || perps.volume_24h != null)
        ? {
            openInterest24hUsd: parseFiniteNumber(perps.open_interest_24h),
            volume24hUsd: parseFiniteNumber(perps.volume_24h),
          }
        : null,
    liquidityUsd: null,
    volume24hUsd: parseFiniteNumber(md?.total_volume),
    marketCapUsd: parseFiniteNumber(md?.market_cap),
    fdvUsd: null,
    gtScore: null,
    isRwa: true,
    isNsfw: false,
    gtVerified: true,
    coingeckoCoinId: primaryCoinId ?? rwaRes.id,
    mintAuthorityActive: false,
    freezeAuthorityActive: false,
    holderBuckets: null,
    holdersCount: null,
    topHolders: [],
    sparkline7d,
    imageUrl: sanitizeLogoUrl(rwaRes.image?.large ?? rwaRes.image?.small),
    tokens: rawTokens,
    rwaTokens,
    rwaTickers,
    description,
    categories,
    links,
    fundamentals,
    heuristic,
    attribution: COINGECKO_MARKET_ATTRIBUTION,
    updatedAt: rwaRes.last_updated || new Date().toISOString(),
  };
}

export async function buildUnfurledTokenCard(
  env: Env,
  ref: { assetType: 'solana_token' | 'rwa'; id: string },
): Promise<TokenCardSnapshot | null> {
  try {
    if (ref.assetType === 'rwa') {
      const rwa = await fetchRwaIntel(env, ref.id);
      return {
        assetType: 'rwa',
        id: rwa.id,
        tokenAddress: null,
        poolAddress: null,
        name: rwa.name,
        symbol: rwa.symbol,
        priceUsd: rwa.priceUsd,
        change24hPct: rwa.change24hPct,
        liquidityUsd: null,
        volume24hUsd: rwa.volume24hUsd,
        marketCapUsd: rwa.marketCapUsd,
        gtScore: null,
        isRwa: true,
        isNsfw: false,
        gtVerified: true,
        coingeckoCoinId: rwa.id,
        mintAuthorityActive: false,
        freezeAuthorityActive: false,
        holderBuckets: null,
        sparkline7d: rwa.sparkline7d.slice(-28),
        imageUrl: rwa.imageUrl,
        heuristic: rwa.heuristic,
        attribution: rwa.attribution,
        updatedAt: rwa.updatedAt,
      };
    }

    if (!isValidSolanaAddress(ref.id)) return null;
    const intel = await fetchSolanaTokenIntel(env, ref.id);
    if (intel.isNsfw) return null;
    return {
      assetType: 'solana_token',
      id: intel.id,
      tokenAddress: intel.tokenAddress,
      poolAddress: intel.poolAddress,
      name: intel.name,
      symbol: intel.symbol,
      priceUsd: intel.priceUsd,
      change24hPct: intel.change24hPct,
      liquidityUsd: intel.liquidityUsd,
      volume24hUsd: intel.volume24hUsd,
      marketCapUsd: intel.marketCapUsd,
      gtScore: intel.gtScore,
      isRwa: intel.isRwa,
      isNsfw: intel.isNsfw,
      gtVerified: intel.gtVerified,
      coingeckoCoinId: intel.coingeckoCoinId,
      mintAuthorityActive: intel.mintAuthorityActive,
      freezeAuthorityActive: intel.freezeAuthorityActive,
      holderBuckets: intel.holderBuckets,
      sparkline7d: intel.sparkline7d.slice(-28),
      imageUrl: intel.imageUrl,
      heuristic: intel.heuristic,
      attribution: intel.attribution,
      updatedAt: intel.updatedAt,
    };
  } catch {
    return null;
  }
}

export const cgRoutes = new Hono<{ Bindings: Env; Variables: AppVariables }>();

cgRoutes.get('/api/cg/quota', async (c) => {
  const secret = c.req.header('x-internal-secret');
  if (!c.env.INTERNAL_TICK_SECRET || !secret || secret !== c.env.INTERNAL_TICK_SECRET) {
    return c.json(
      { error: { code: 'UNAUTHORIZED', message: 'Valid x-internal-secret header required.' } },
      401,
    );
  }

  try {
    const cg = createCoinGeckoClient(c.env);
    const keyInfo = await cg.key.get();
    return c.json({
      plan: keyInfo.plan,
      rateLimitPerMin: keyInfo.rate_limit_request_per_minute,
      monthlyCredits: keyInfo.monthly_call_credit,
      usedCredits: keyInfo.current_total_monthly_calls,
      remainingCredits: keyInfo.current_remaining_monthly_calls,
      checkedAt: new Date().toISOString(),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'CoinGecko quota lookup failed';
    return c.json({ error: { code: 'COINGECKO_ERROR', message } }, 502);
  }
});

cgRoutes.get('/api/cg/skr', async (c) => {
  try {
    const { data, cacheStatus } = await cachedEdgeJson(c.req.url, 60, async () => {
      const cg = createCoinGeckoClient(c.env);
      const [multiRes, infoRes] = await Promise.all([
        cg.onchain.networks.tokens.multi.getAddresses(SKR_TOKEN_MINT, {
          network: 'solana',
          include: 'top_pools',
        }),
        cg.onchain.networks.tokens.info.get(SKR_TOKEN_MINT, {
          network: 'solana',
        }),
      ]);

      const tokenItem = multiRes.data?.[0];
      const topPool = multiRes.included?.[0];
      const infoAttr = infoRes.data?.attributes;

      let imageUrl = sanitizeLogoUrl(infoAttr?.image_url ?? tokenItem?.attributes?.image_url);
      if (!imageUrl) {
        const fallback = await resolveMissingSolanaLogosOnChain(c.env, [SKR_TOKEN_MINT]);
        imageUrl = fallback[SKR_TOKEN_MINT] ?? null;
      }

      return {
        mint: SKR_TOKEN_MINT,
        name: infoAttr?.name ?? tokenItem?.attributes?.name ?? 'Seeker',
        symbol: infoAttr?.symbol ?? tokenItem?.attributes?.symbol ?? 'SKR',
        priceUsd: parseFiniteNumber(tokenItem?.attributes?.price_usd),
        change24hPct: parseFiniteNumber(topPool?.attributes?.price_change_percentage?.h24),
        volume24hUsd: parseFiniteNumber(tokenItem?.attributes?.volume_usd?.h24),
        fdvUsd: parseFiniteNumber(tokenItem?.attributes?.fdv_usd),
        marketCapUsd: parseFiniteNumber(tokenItem?.attributes?.market_cap_usd),
        totalReserveUsd: parseFiniteNumber(tokenItem?.attributes?.total_reserve_in_usd),
        gtScore: parseFiniteNumber(infoAttr?.gt_score),
        imageUrl,
        updatedAt: new Date().toISOString(),
        attribution: GECKOTERMINAL_ONCHAIN_ATTRIBUTION,
      };
    });

    c.header('x-vyrona-cache', cacheStatus);
    return c.json(data);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'CoinGecko SKR lookup failed';
    return c.json({ error: { code: 'COINGECKO_ERROR', message } }, 502);
  }
});

cgRoutes.get('/api/cg/solana/tokens/meta', async (c) => {
  const raw = c.req.query('addresses') ?? '';
  const addresses = Array.from(
    new Set(
      raw
        .split(',')
        .map((s) => s.trim())
        .filter((s) => s === NATIVE_SOL_ADDRESS || isValidSolanaAddress(s)),
    ),
  );

  if (addresses.length === 0 || addresses.length > 50) {
    return c.json(
      { error: { code: 'INVALID_ADDRESSES', message: 'Provide 1 to 50 valid Solana addresses.' } },
      400,
    );
  }

  try {
    const { data, cacheStatus } = await cachedEdgeJson(c.req.url, 86_400, async () => {
      const logos = await fetchSolanaLogoMap(c.env, addresses);
      return {
        logos,
        updatedAt: new Date().toISOString(),
        attribution: GECKOTERMINAL_ONCHAIN_ATTRIBUTION,
      };
    });

    c.header('x-vyrona-cache', cacheStatus);
    return c.json(data);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Token logo metadata lookup failed';
    return c.json({ error: { code: 'COINGECKO_ERROR', message } }, 502);
  }
});

cgRoutes.get('/api/cg/solana/prices', async (c) => {
  const raw = c.req.query('addresses') ?? '';
  const addresses = Array.from(
    new Set(
      raw
        .split(',')
        .map((s) => s.trim())
        .filter((s) => isValidSolanaAddress(s)),
    ),
  );

  if (addresses.length === 0 || addresses.length > 100) {
    return c.json(
      {
        error: {
          code: 'INVALID_ADDRESSES',
          message: 'Provide 1 to 100 valid Solana base58 addresses separated by commas.',
        },
      },
      400,
    );
  }

  try {
    const { data, cacheStatus } = await cachedEdgeJson(c.req.url, 15, async () => {
      const cg = createCoinGeckoClient(c.env);
      const res = await cg.onchain.simple.networks.tokenPrice.getAddresses(addresses.join(','), {
        network: 'solana',
        include_24hr_price_change: true,
        include_24hr_vol: true,
        include_market_cap: true,
        include_total_reserve_in_usd: true,
      });

      const attrs = res.data?.attributes;
      const prices: Record<
        string,
        {
          priceUsd: number | null;
          change24hPct: number | null;
          volume24hUsd: number | null;
          liquidityUsd: number | null;
          marketCapUsd: number | null;
        }
      > = {};

      for (const addr of addresses) {
        prices[addr] = {
          priceUsd: parseFiniteNumber(attrs?.token_prices?.[addr]),
          change24hPct: parseFiniteNumber(attrs?.h24_price_change_percentage?.[addr]),
          volume24hUsd: parseFiniteNumber(attrs?.h24_volume_usd?.[addr]),
          liquidityUsd: parseFiniteNumber(attrs?.total_reserve_in_usd?.[addr]),
          marketCapUsd: parseFiniteNumber(attrs?.market_cap_usd?.[addr]),
        };
      }

      return {
        prices,
        updatedAt: new Date().toISOString(),
        attribution: GECKOTERMINAL_ONCHAIN_ATTRIBUTION,
      };
    });

    c.header('x-vyrona-cache', cacheStatus);
    return c.json(data);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Batch Solana price lookup failed';
    return c.json({ error: { code: 'COINGECKO_ERROR', message } }, 502);
  }
});

cgRoutes.get('/api/cg/solana/token/:address', async (c) => {
  const address = c.req.param('address');
  if (!isValidSolanaAddress(address)) {
    return c.json(
      { error: { code: 'INVALID_ADDRESS', message: 'Valid Solana base58 address required.' } },
      400,
    );
  }

  try {
    const { data, cacheStatus } = await cachedEdgeJson(c.req.url, 20, async () => {
      const intel = await fetchSolanaTokenIntel(c.env, address);
      return intel as unknown as Record<string, unknown>;
    });

    c.header('x-vyrona-cache', cacheStatus);
    return c.json(data);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Solana token lookup failed';
    return c.json({ error: { code: 'COINGECKO_ERROR', message } }, 502);
  }
});

cgRoutes.get('/api/cg/solana/token/:address/ohlcv', async (c) => {
  const address = c.req.param('address');
  if (!isValidSolanaAddress(address)) {
    return c.json(
      { error: { code: 'INVALID_ADDRESS', message: 'Valid Solana base58 address required.' } },
      400,
    );
  }

  const tfRaw = (c.req.query('timeframe') ?? 'hour') as 'day' | 'hour' | 'minute' | 'second';
  if (!(tfRaw in ALLOWED_OHLCV_AGGREGATES)) {
    return c.json(
      { error: { code: 'INVALID_TIMEFRAME', message: 'Timeframe must be day, hour, minute, or second.' } },
      400,
    );
  }

  const aggRaw = c.req.query('aggregate') ?? (tfRaw === 'hour' ? '4' : '1');
  if (!ALLOWED_OHLCV_AGGREGATES[tfRaw].includes(aggRaw)) {
    return c.json(
      {
        error: {
          code: 'INVALID_AGGREGATE',
          message: `Allowed aggregates for ${tfRaw}: ${ALLOWED_OHLCV_AGGREGATES[tfRaw].join(', ')}`,
        },
      },
      400,
    );
  }

  const limitNum = Math.min(Math.max(Number(c.req.query('limit') ?? 42) || 42, 2), 1000);

  try {
    const { data, cacheStatus } = await cachedEdgeJson(c.req.url, 60, async () => {
      const cg = createCoinGeckoClient(c.env);
      const res = await cg.onchain.networks.tokens.ohlcv.getTimeframe(tfRaw, {
        network: 'solana',
        token_address: address,
        aggregate: aggRaw,
        limit: limitNum,
      });

      const candles = [...(res.data?.attributes?.ohlcv_list ?? [])].reverse().map((row) => ({
        ts: row[0],
        open: row[1],
        high: row[2],
        low: row[3],
        close: row[4],
        volume: row[5],
      }));

      return {
        address,
        timeframe: tfRaw,
        aggregate: aggRaw,
        candles,
        closes: candles.map((x) => x.close),
        attribution: GECKOTERMINAL_ONCHAIN_ATTRIBUTION,
      };
    });

    c.header('x-vyrona-cache', cacheStatus);
    return c.json(data);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'OHLCV fetch failed';
    return c.json({ error: { code: 'COINGECKO_ERROR', message } }, 502);
  }
});

cgRoutes.get('/api/cg/solana/pool/:address/liquidity-events', async (c) => {
  const poolAddress = c.req.param('address');
  if (!isValidSolanaAddress(poolAddress)) {
    return c.json(
      { error: { code: 'INVALID_ADDRESS', message: 'Valid Solana base58 pool address required.' } },
      400,
    );
  }

  try {
    const { data, cacheStatus } = await cachedEdgeJson(c.req.url, 60, async () => {
      const cg = createCoinGeckoClient(c.env);
      const res = await cg.onchain.networks.pools.liquidityEvents.get(poolAddress, {
        network: 'solana',
      });

      const events = (res.data ?? []).slice(0, 15).map((ev) => ({
        id: ev.id,
        kind: ev.attributes.kind,
        volumeUsd: parseFiniteNumber(ev.attributes.volume_in_usd),
        blockTimestamp: ev.attributes.block_timestamp,
        txHash: ev.attributes.tx_hash,
      }));

      const recentRemoves = events.filter((e) => e.kind === 'remove');
      const totalRemovedUsd = recentRemoves.reduce((acc, e) => acc + (e.volumeUsd ?? 0), 0);
      const lpDrainWarning = recentRemoves.some((e) => (e.volumeUsd ?? 0) >= 25_000) || totalRemovedUsd >= 50_000;

      return {
        poolAddress,
        lpDrainWarning,
        recentRemoveCount: recentRemoves.length,
        totalRecentRemovedUsd: Number(totalRemovedUsd.toFixed(2)),
        events,
        attribution: GECKOTERMINAL_ONCHAIN_ATTRIBUTION,
      };
    });

    c.header('x-vyrona-cache', cacheStatus);
    return c.json(data);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Liquidity events lookup failed';
    return c.json({ error: { code: 'COINGECKO_ERROR', message } }, 502);
  }
});

cgRoutes.get('/api/cg/solana/pulse', async (c) => {
  const tab = (c.req.query('tab') ?? 'trending').toLowerCase();
  if (!['trending', 'new', 'radar'].includes(tab)) {
    return c.json(
      { error: { code: 'INVALID_TAB', message: 'tab must be trending, new, or radar.' } },
      400,
    );
  }

  const parsedPage = Number(c.req.query('page') ?? 1);
  const page = Number.isFinite(parsedPage) ? Math.min(Math.max(Math.floor(parsedPage), 1), 10) : 1;

  try {
    const cacheKey = `https://vyrona-edge-cache.internal/api/cg/solana/pulse?tab=${tab}&page=${page}`;
    const { data, cacheStatus } = await cachedEdgeJson(cacheKey, 60, async () => {
      const cg = createCoinGeckoClient(c.env);

      const res =
        tab === 'new'
          ? await cg.onchain.networks.newPools.getNetwork('solana', {
              include: 'base_token,quote_token,dex',
              page,
            })
          : tab === 'radar'
            ? await cg.onchain.pools.megafilter.get({
                networks: 'solana',
                checks: 'good_gt_score',
                include: 'base_token,quote_token,dex',
                sort: 'h24_volume_usd_desc',
                reserve_in_usd_min: 10_000,
                page,
              })
            : await cg.onchain.networks.trendingPools.getNetwork('solana', {
                include: 'base_token,quote_token,dex',
                duration: '24h',
                page,
              });

      const includedMap = new Map<
        string,
        { address?: string; name?: string; symbol?: string; image_url?: string | null; coingecko_coin_id?: string | null }
      >();

      for (const inc of res.included ?? []) {
        if (inc.id && inc.attributes) {
          includedMap.set(inc.id, inc.attributes as {
            address?: string;
            name?: string;
            symbol?: string;
            image_url?: string | null;
            coingecko_coin_id?: string | null;
          });
        }
      }

      const rawPools = res.data ?? [];
      const dedupedByMint = new Map<
        string,
        {
          poolAddress: string;
          poolName: string;
          tokenAddress: string;
          name: string;
          symbol: string;
          priceUsd: number | null;
          change24hPct: number | null;
          liquidityUsd: number | null;
          volume24hUsd: number | null;
          fdvUsd: number | null;
          marketCapUsd: number | null;
          imageUrl: string | null;
          coingeckoCoinId: string | null;
          poolCreatedAt: string;
        }
      >();

      for (const pool of rawPools) {
        const baseId = pool.relationships?.base_token?.data?.id;
        const baseMeta = baseId ? includedMap.get(baseId) : undefined;
        const tokenAddress = baseMeta?.address ?? extractTokenAddressFromRelationshipId(baseId);
        if (!tokenAddress) continue;

        const name = baseMeta?.name ?? pool.attributes.name;
        const symbol = baseMeta?.symbol ?? pool.attributes.name.split('/')[0]?.trim() ?? 'SOL';
        const liquidityUsd = parseFiniteNumber(pool.attributes.reserve_in_usd);
        const volume24hUsd = parseFiniteNumber(pool.attributes.volume_usd?.h24);
        const priceUsd = parseFiniteNumber(pool.attributes.base_token_price_usd);
        const change24hPct = parseFiniteNumber(pool.attributes.price_change_percentage?.h24);

        const candidate = {
          poolAddress: pool.attributes.address,
          poolName: pool.attributes.name,
          tokenAddress,
          name,
          symbol,
          priceUsd,
          change24hPct,
          liquidityUsd,
          volume24hUsd,
          fdvUsd: parseFiniteNumber(pool.attributes.fdv_usd),
          marketCapUsd: parseFiniteNumber(pool.attributes.market_cap_usd),
          imageUrl: sanitizeLogoUrl(baseMeta?.image_url),
          coingeckoCoinId: baseMeta?.coingecko_coin_id ?? null,
          poolCreatedAt: pool.attributes.pool_created_at,
        };

        const existing = dedupedByMint.get(tokenAddress);
        if (!existing || (candidate.liquidityUsd ?? -1) > (existing.liquidityUsd ?? -1)) {
          dedupedByMint.set(tokenAddress, candidate);
        }
      }

      const items = Array.from(dedupedByMint.values()).slice(0, 20);

      // Tier 1: Batch-enrich missing logos via CoinGecko/GeckoTerminal token multi endpoint (up to 30 mints = 1 credit)
      const tier1Missing = items.filter((item) => !item.imageUrl).map((item) => item.tokenAddress).slice(0, 30);
      if (tier1Missing.length > 0) {
        try {
          const multiRes = await cg.onchain.networks.tokens.multi.getAddresses(tier1Missing.join(','), {
            network: 'solana',
          });
          const cgHostedMap = new Map<string, string>();
          for (const tok of multiRes.data ?? []) {
            const addr = tok.attributes?.address;
            const img = sanitizeLogoUrl(tok.attributes?.image_url);
            if (addr && img) {
              cgHostedMap.set(addr, img);
            }
          }
          for (const item of items) {
            if (!item.imageUrl) {
              const found = cgHostedMap.get(item.tokenAddress);
              if (found) item.imageUrl = found;
            }
          }
        } catch {
          // Proceed to Tier 2 on-chain fallback
        }
      }

      // Tier 2: Fast IPFS-rewritten Solana on-chain Metaplex / Token-2022 fallback for any remaining missing logos
      const tier2Missing = items.filter((item) => !item.imageUrl).map((item) => item.tokenAddress);
      if (tier2Missing.length > 0) {
        const onChainLogos = await resolveMissingSolanaLogosOnChain(c.env, tier2Missing);
        for (const item of items) {
          if (!item.imageUrl && onChainLogos[item.tokenAddress]) {
            item.imageUrl = onChainLogos[item.tokenAddress];
          }
        }
      }

      return {
        tab,
        page,
        hasMore: rawPools.length >= 10 && page < 10,
        items,
        updatedAt: new Date().toISOString(),
        attribution: GECKOTERMINAL_ONCHAIN_ATTRIBUTION,
      };
    });

    c.header('x-vyrona-cache', cacheStatus);
    return c.json(data);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Solana pulse fetch failed';
    return c.json({ error: { code: 'COINGECKO_ERROR', message } }, 502);
  }
});

cgRoutes.get('/api/cg/solana/search', async (c) => {
  const rawQ = (c.req.query('q') ?? '').trim();
  const q = normalizeSearchQuery(rawQ);
  if (q.length < 2) {
    return c.json({
      query: q,
      tokens: [],
      markets: [],
      solanaTokens: [],
      rwas: [],
      filteredSpoofCount: 0,
      updatedAt: new Date().toISOString(),
      attribution: GECKOTERMINAL_ONCHAIN_ATTRIBUTION,
    });
  }

  try {
    const cacheKey = `https://vyrona-edge-cache.internal/api/cg/solana/search?q=${encodeURIComponent(q)}`;
    const { data, cacheStatus } = await cachedEdgeJson(cacheKey, 30, async () => {
      const cg = createCoinGeckoClient(c.env);
      const isDirectMint = isValidSolanaAddress(q);
      const [poolsRes, rwasRes, directMintRes] = await Promise.allSettled([
        cg.onchain.search.pools.get({
          query: q,
          network: 'solana',
          include: 'base_token,quote_token,dex',
        }),
        cg.rwas.getMarkets({ per_page: 50, order: 'market_cap_desc', sparkline: false }),
        isDirectMint
          ? cg.onchain.networks.tokens.multi.getAddresses(q, {
              network: 'solana',
              include: 'top_pools',
            })
          : Promise.resolve(null),
      ]);

      const rawPools: RawSearchPool[] = [];

      if (isDirectMint && directMintRes.status === 'fulfilled' && directMintRes.value?.data?.[0]) {
        const tok = directMintRes.value.data[0];
        const topPool = directMintRes.value.included?.[0];
        const addr = tok.attributes?.address ?? q;
        rawPools.push({
          poolAddress: topPool?.attributes?.address ?? '',
          poolName: topPool?.attributes?.name ?? `${tok.attributes?.symbol ?? 'TOKEN'} / SOL`,
          dex: 'Solana DEX',
          tokenAddress: addr,
          name: tok.attributes?.name ?? 'Solana Token',
          symbol: tok.attributes?.symbol ?? 'TOKEN',
          priceUsd: parseFiniteNumber(tok.attributes?.price_usd),
          change24hPct: parseFiniteNumber(topPool?.attributes?.price_change_percentage?.h24),
          liquidityUsd: parseFiniteNumber(topPool?.attributes?.reserve_in_usd ?? tok.attributes?.total_reserve_in_usd),
          volume24hUsd: parseFiniteNumber(topPool?.attributes?.volume_usd?.h24),
          poolCreatedAt: topPool?.attributes?.pool_created_at ?? '',
          imageUrl: sanitizeLogoUrl(tok.attributes?.image_url),
          coingeckoCoinId: tok.attributes?.coingecko_coin_id ?? null,
        });
      }

      if (poolsRes.status === 'fulfilled') {
        const incTokenMap = new Map<
          string,
          { address?: string; name?: string; symbol?: string; image_url?: string | null; coingecko_coin_id?: string | null }
        >();
        const incDexMap = new Map<string, string>();

        for (const inc of poolsRes.value.included ?? []) {
          if (!inc.id || !inc.attributes) continue;
          if (inc.type === 'dex') {
            const dexName = (inc.attributes as { name?: string }).name;
            if (dexName) incDexMap.set(inc.id, dexName);
          } else {
            incTokenMap.set(inc.id, inc.attributes as {
              address?: string;
              name?: string;
              symbol?: string;
              image_url?: string | null;
              coingecko_coin_id?: string | null;
            });
          }
        }

        for (const pool of poolsRes.value.data ?? []) {
          const baseId = pool.relationships?.base_token?.data?.id;
          const baseMeta = baseId ? incTokenMap.get(baseId) : undefined;
          const addr = baseMeta?.address ?? extractTokenAddressFromRelationshipId(baseId);
          if (!addr) continue;

          const dexId = pool.relationships?.dex?.data?.id;
          const dexName = (dexId ? incDexMap.get(dexId) : null) ?? dexId ?? 'Solana DEX';

          rawPools.push({
            poolAddress: pool.attributes.address,
            poolName: pool.attributes.name,
            dex: dexName,
            tokenAddress: addr,
            name: baseMeta?.name ?? pool.attributes.name,
            symbol: baseMeta?.symbol ?? pool.attributes.name.split('/')[0]?.trim() ?? 'TOKEN',
            priceUsd: parseFiniteNumber(pool.attributes.base_token_price_usd),
            change24hPct: parseFiniteNumber(pool.attributes.price_change_percentage?.h24),
            liquidityUsd: parseFiniteNumber(pool.attributes.reserve_in_usd),
            volume24hUsd: parseFiniteNumber(pool.attributes.volume_usd?.h24),
            poolCreatedAt: pool.attributes.pool_created_at,
            imageUrl: sanitizeLogoUrl(baseMeta?.image_url),
            coingeckoCoinId: baseMeta?.coingecko_coin_id ?? null,
          });
        }
      }

      // Tier 1: Batch-enrich candidate mints via CoinGecko Solana multi-token endpoint (up to 30 mints = 1 credit)
      // BEFORE spoof filtering & ranking so real CoinGecko-listed assets receive their coingecko_coin_id & CDN logo.
      const uniqueCandidateMints = Array.from(new Set(rawPools.map((p) => p.tokenAddress))).slice(0, 30);
      if (uniqueCandidateMints.length > 0) {
        try {
          const multiRes = await cg.onchain.networks.tokens.multi.getAddresses(uniqueCandidateMints.join(','), {
            network: 'solana',
          });
          const tokenMetaMap = new Map<string, { imageUrl: string | null; coingeckoCoinId: string | null }>();
          for (const tok of multiRes.data ?? []) {
            const addr = tok.attributes?.address;
            if (!addr) continue;
            tokenMetaMap.set(addr, {
              imageUrl: sanitizeLogoUrl(tok.attributes?.image_url),
              coingeckoCoinId: tok.attributes?.coingecko_coin_id ?? null,
            });
          }
          for (const pool of rawPools) {
            const enriched = tokenMetaMap.get(pool.tokenAddress);
            if (!enriched) continue;
            if (!pool.imageUrl && enriched.imageUrl) pool.imageUrl = enriched.imageUrl;
            if (!pool.coingeckoCoinId && enriched.coingeckoCoinId) {
              pool.coingeckoCoinId = enriched.coingeckoCoinId;
            }
          }
        } catch {
          // Proceed with pool-included metadata and Tier 2 fallback
        }
      }

      const { tokens, markets, filteredSpoofCount } = groupAndRankSolanaSearch(rawPools, q);

      // Tier 2: Fast IPFS-rewritten Solana on-chain Metaplex / Token-2022 fallback for any remaining missing logos
      const missingSearchMints = tokens
        .filter((item) => !item.imageUrl)
        .map((item) => item.tokenAddress);
      if (missingSearchMints.length > 0) {
        const onChainLogos = await resolveMissingSolanaLogosOnChain(c.env, missingSearchMints);
        for (const item of tokens) {
          if (!item.imageUrl && onChainLogos[item.tokenAddress]) {
            item.imageUrl = onChainLogos[item.tokenAddress];
          }
        }
        for (const market of markets) {
          if (!market.imageUrl && onChainLogos[market.tokenAddress]) {
            market.imageUrl = onChainLogos[market.tokenAddress];
          }
        }
      }

      const lowerQ = q.toLowerCase();
      const rwas =
        rwasRes.status === 'fulfilled'
          ? (rwasRes.value ?? [])
              .filter(
                (r) =>
                  r.name.toLowerCase().includes(lowerQ) ||
                  r.symbol.toLowerCase().includes(lowerQ) ||
                  r.id.toLowerCase().includes(lowerQ),
              )
              .slice(0, 8)
              .map((r) => ({
                id: r.id,
                name: r.name,
                symbol: r.symbol.toUpperCase(),
                assetType: r.asset_type,
                priceUsd: parseFiniteNumber(r.tokenized_market_data?.current_price),
                change24hPct: parseFiniteNumber(r.tokenized_market_data?.price_change_percentage_24h),
                imageUrl: sanitizeLogoUrl(r.image),
              }))
          : [];

      const solanaTokens = tokens.map((t) => ({
        tokenAddress: t.tokenAddress,
        poolAddress: t.poolAddress,
        name: t.name,
        symbol: t.symbol,
        priceUsd: t.priceUsd,
        liquidityUsd: t.liquidityUsd,
        imageUrl: t.imageUrl,
      }));

      return {
        query: q,
        tokens,
        markets,
        solanaTokens,
        rwas,
        filteredSpoofCount,
        updatedAt: new Date().toISOString(),
        attribution: GECKOTERMINAL_ONCHAIN_ATTRIBUTION,
      };
    });

    c.header('x-vyrona-cache', cacheStatus);
    return c.json(data);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Search failed';
    return c.json({ error: { code: 'COINGECKO_ERROR', message } }, 502);
  }
});

const SOLANA_DISCOVER_DEX_MAP: Record<string, string> = {
  raydium: 'raydium',
  orca: 'orca',
  meteora: 'meteora',
  pumpswap: 'pumpswap',
};

const ALLOWED_POOL_SORTS = new Set([
  'h24_volume_usd_desc',
  'reserve_in_usd_desc',
  'h24_price_change_percentage_desc',
  'pool_created_at_desc',
  'h24_tx_count_desc',
]);

const ALLOWED_COIN_SORTS = new Set(['market_cap_desc', 'volume_desc', 'market_cap_asc']);

cgRoutes.get('/api/cg/solana/discover', async (c) => {
  const mode = (c.req.query('mode') ?? 'pools').toLowerCase();
  if (mode !== 'pools' && mode !== 'coins') {
    return c.json(
      { error: { code: 'INVALID_MODE', message: 'mode must be pools or coins.' } },
      400,
    );
  }

  const parsedPage = Number(c.req.query('page') ?? 1);
  const maxPage = mode === 'coins' ? 5 : 10;
  const page = Number.isFinite(parsedPage) ? Math.min(Math.max(Math.floor(parsedPage), 1), maxPage) : 1;

  try {
    if (mode === 'pools') {
      const dexParam = (c.req.query('dex') ?? 'all').toLowerCase().trim();
      const dexes = SOLANA_DISCOVER_DEX_MAP[dexParam];
      const minLiquidityRaw = Number(c.req.query('minLiquidity') ?? 0);
      const minLiquidity = Number.isFinite(minLiquidityRaw) && minLiquidityRaw > 0 ? Math.floor(minLiquidityRaw) : undefined;
      const minVolumeRaw = Number(c.req.query('minVolume') ?? 0);
      const minVolume = Number.isFinite(minVolumeRaw) && minVolumeRaw > 0 ? Math.floor(minVolumeRaw) : undefined;
      const sortRaw = (c.req.query('sort') ?? 'h24_volume_usd_desc').trim();
      const sort = (ALLOWED_POOL_SORTS.has(sortRaw) ? sortRaw : 'h24_volume_usd_desc') as
        | 'h24_volume_usd_desc'
        | 'reserve_in_usd_desc'
        | 'h24_price_change_percentage_desc'
        | 'pool_created_at_desc'
        | 'h24_tx_count_desc';
      const goodGtScore = c.req.query('goodGtScore') === 'true';

      const cacheKey = `https://vyrona-edge-cache.internal/api/cg/solana/discover?mode=pools&dex=${encodeURIComponent(dexParam)}&minLiq=${minLiquidity ?? 0}&minVol=${minVolume ?? 0}&sort=${sort}&gt=${goodGtScore ? 1 : 0}&page=${page}`;
      const { data, cacheStatus } = await cachedEdgeJson(cacheKey, 45, async () => {
        const cg = createCoinGeckoClient(c.env);
        const res = await cg.onchain.pools.megafilter.get({
          networks: 'solana',
          ...(dexes ? { dexes } : {}),
          ...(minLiquidity !== undefined ? { reserve_in_usd_min: minLiquidity } : {}),
          ...(minVolume !== undefined ? { h24_volume_usd_min: minVolume } : {}),
          ...(goodGtScore ? { checks: 'good_gt_score' } : {}),
          sort,
          include: 'base_token,quote_token,dex',
          page,
        });

        const incTokenMap = new Map<
          string,
          { address?: string; name?: string; symbol?: string; image_url?: string | null; coingecko_coin_id?: string | null }
        >();
        const incDexMap = new Map<string, string>();
        for (const inc of res.included ?? []) {
          if (!inc.id || !inc.attributes) continue;
          if (inc.type === 'dex') {
            const dexName = (inc.attributes as { name?: string }).name;
            if (dexName) incDexMap.set(inc.id, dexName);
          } else {
            incTokenMap.set(inc.id, inc.attributes as {
              address?: string;
              name?: string;
              symbol?: string;
              image_url?: string | null;
              coingecko_coin_id?: string | null;
            });
          }
        }

        const rawPools = res.data ?? [];
        const dedupedByMint = new Map<
          string,
          {
            poolAddress: string;
            poolName: string;
            dex: string;
            tokenAddress: string;
            name: string;
            symbol: string;
            priceUsd: number | null;
            change24hPct: number | null;
            liquidityUsd: number | null;
            volume24hUsd: number | null;
            fdvUsd: number | null;
            marketCapUsd: number | null;
            imageUrl: string | null;
            coingeckoCoinId: string | null;
            poolCreatedAt: string;
          }
        >();

        for (const pool of rawPools) {
          const baseId = pool.relationships?.base_token?.data?.id;
          const baseMeta = baseId ? incTokenMap.get(baseId) : undefined;
          const tokenAddress = baseMeta?.address ?? extractTokenAddressFromRelationshipId(baseId);
          if (!tokenAddress) continue;

          const dexId = pool.relationships?.dex?.data?.id;
          const dex = formatSolanaDexLabel((dexId ? incDexMap.get(dexId) : null) ?? dexId);
          const candidate = {
            poolAddress: pool.attributes.address,
            poolName: pool.attributes.name,
            dex,
            tokenAddress,
            name: baseMeta?.name ?? pool.attributes.name,
            symbol: baseMeta?.symbol ?? pool.attributes.name.split('/')[0]?.trim() ?? 'SOL',
            priceUsd: parseFiniteNumber(pool.attributes.base_token_price_usd),
            change24hPct: parseFiniteNumber(pool.attributes.price_change_percentage?.h24),
            liquidityUsd: parseFiniteNumber(pool.attributes.reserve_in_usd),
            volume24hUsd: parseFiniteNumber(pool.attributes.volume_usd?.h24),
            fdvUsd: parseFiniteNumber(pool.attributes.fdv_usd),
            marketCapUsd: parseFiniteNumber(pool.attributes.market_cap_usd),
            imageUrl: sanitizeLogoUrl(baseMeta?.image_url),
            coingeckoCoinId: baseMeta?.coingecko_coin_id ?? null,
            poolCreatedAt: pool.attributes.pool_created_at,
          };

          const existing = dedupedByMint.get(tokenAddress);
          if (!existing || (candidate.liquidityUsd ?? -1) > (existing.liquidityUsd ?? -1)) {
            dedupedByMint.set(tokenAddress, candidate);
          }
        }

        const items = Array.from(dedupedByMint.values()).slice(0, 20);

        const tier1Missing = items.filter((item) => !item.imageUrl).map((item) => item.tokenAddress).slice(0, 30);
        if (tier1Missing.length > 0) {
          try {
            const multiRes = await cg.onchain.networks.tokens.multi.getAddresses(tier1Missing.join(','), {
              network: 'solana',
            });
            const cgHostedMap = new Map<string, string>();
            for (const tok of multiRes.data ?? []) {
              const addr = tok.attributes?.address;
              const img = sanitizeLogoUrl(tok.attributes?.image_url);
              if (addr && img) cgHostedMap.set(addr, img);
            }
            for (const item of items) {
              if (!item.imageUrl) {
                const found = cgHostedMap.get(item.tokenAddress);
                if (found) item.imageUrl = found;
              }
            }
          } catch {
            // Fall through to Tier 2
          }
        }

        const tier2Missing = items.filter((item) => !item.imageUrl).map((item) => item.tokenAddress);
        if (tier2Missing.length > 0) {
          const onChainLogos = await resolveMissingSolanaLogosOnChain(c.env, tier2Missing);
          for (const item of items) {
            if (!item.imageUrl && onChainLogos[item.tokenAddress]) {
              item.imageUrl = onChainLogos[item.tokenAddress];
            }
          }
        }

        return {
          mode: 'pools' as const,
          page,
          hasMore: rawPools.length >= 10 && page < 10,
          items,
          updatedAt: new Date().toISOString(),
          attribution: GECKOTERMINAL_ONCHAIN_ATTRIBUTION,
        };
      });

      c.header('x-vyrona-cache', cacheStatus);
      return c.json(data);
    }

    // mode === 'coins' — CoinGecko Solana Ecosystem Coin-Level Discovery (never mixed with pool reserves)
    const sortRaw = (c.req.query('sort') ?? 'market_cap_desc').trim();
    const order = (ALLOWED_COIN_SORTS.has(sortRaw) ? sortRaw : 'market_cap_desc') as
      | 'market_cap_desc'
      | 'volume_desc'
      | 'market_cap_asc';
    const minMarketCapRaw = Number(c.req.query('minMarketCap') ?? 0);
    const minMarketCap = Number.isFinite(minMarketCapRaw) && minMarketCapRaw > 0 ? minMarketCapRaw : 0;
    const minVolumeRaw = Number(c.req.query('minVolume') ?? 0);
    const minVolume = Number.isFinite(minVolumeRaw) && minVolumeRaw > 0 ? minVolumeRaw : 0;

    const platformMapKey = 'https://vyrona-edge-cache.internal/api/cg/solana-platform-map-v1';
    const coinsCacheKey = `https://vyrona-edge-cache.internal/api/cg/solana/discover?mode=coins&order=${order}&minMcap=${Math.floor(minMarketCap)}&minVol=${Math.floor(minVolume)}&page=${page}`;

    const [{ data: solanaPlatformMap }, { data: coinsPayload, cacheStatus }] = await Promise.all([
      cachedEdgeJson(platformMapKey, 86_400, async () => {
        const cg = createCoinGeckoClient(c.env);
        const list = await cg.coins.list.get({ include_platform: true });
        const map: Record<string, string> = {
          solana: WSOL_MINT_ADDRESS,
        };
        for (const coin of list ?? []) {
          const solAddr = coin.platforms?.solana;
          if (solAddr && typeof solAddr === 'string' && isValidSolanaAddress(solAddr.trim())) {
            map[coin.id] = solAddr.trim();
          }
        }
        return map;
      }),
      cachedEdgeJson(coinsCacheKey, 60, async () => {
        const cg = createCoinGeckoClient(c.env);
        const markets = await cg.coins.markets.get({
          vs_currency: 'usd',
          category: 'solana-ecosystem',
          order,
          per_page: 30,
          page,
          price_change_percentage: '24h',
          sparkline: false,
        });
        return { raw: markets ?? [] };
      }),
    ]);

    const rawCoins = coinsPayload.raw ?? [];
    const items = rawCoins
      .map((coin) => {
        const tokenAddress = solanaPlatformMap[coin.id] ?? null;
        return {
          id: coin.id,
          tokenAddress,
          name: coin.name,
          symbol: coin.symbol.toUpperCase(),
          priceUsd: parseFiniteNumber(coin.current_price),
          change24hPct: parseFiniteNumber(
            coin.price_change_percentage_24h ?? coin.price_change_percentage_24h_in_currency,
          ),
          marketCapUsd: parseFiniteNumber(coin.market_cap),
          fdvUsd: parseFiniteNumber(coin.fully_diluted_valuation),
          volume24hUsd: parseFiniteNumber(coin.total_volume),
          marketCapRank: coin.market_cap_rank ?? null,
          imageUrl: sanitizeLogoUrl(coin.image),
        };
      })
      .filter((coin) => {
        if (!coin.tokenAddress) return false;
        if (minMarketCap > 0 && (coin.marketCapUsd ?? 0) < minMarketCap) return false;
        if (minVolume > 0 && (coin.volume24hUsd ?? 0) < minVolume) return false;
        return true;
      })
      .slice(0, 25);

    c.header('x-vyrona-cache', cacheStatus);
    return c.json({
      mode: 'coins' as const,
      page,
      hasMore: rawCoins.length >= 25 && page < 5,
      items,
      updatedAt: new Date().toISOString(),
      attribution: COINGECKO_MARKET_ATTRIBUTION,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Solana discovery failed';
    return c.json({ error: { code: 'COINGECKO_ERROR', message } }, 502);
  }
});

cgRoutes.get('/api/cg/rwa/markets', async (c) => {
  const parsedPage = Number(c.req.query('page') ?? 1);
  const page = Number.isFinite(parsedPage) ? Math.min(Math.max(Math.floor(parsedPage), 1), 5) : 1;

  try {
    const baseUrl = new URL(c.req.url);
    const issuersCacheKey = `${baseUrl.origin}/__cache/rwa-issuers-list`;
    const marketsCacheKey = `https://vyrona-edge-cache.internal/api/cg/rwa/markets?page=${page}`;

    const [{ data: issuersPayload }, { data: marketsPayload, cacheStatus }] = await Promise.all([
      // RWA issuers cached 24 hours per API contract
      cachedEdgeJson(issuersCacheKey, 86_400, async () => {
        const cg = createCoinGeckoClient(c.env);
        const list = await cg.rwas.issuers.getList();
        return { issuers: list.slice(0, 40) };
      }),
      cachedEdgeJson(marketsCacheKey, 60, async () => {
        const cg = createCoinGeckoClient(c.env);
        const markets = await cg.rwas.getMarkets({
          per_page: 25,
          page,
          order: 'market_cap_desc',
          sparkline: true,
          price_change_percentage: '24h,7d',
        });

        const heuristic = evaluateVyronaSafetyHeuristic({ isRwa: true });

        const items = (markets ?? []).map((item) => ({
          id: item.id,
          name: item.name,
          symbol: item.symbol.toUpperCase(),
          rwaAssetType: item.asset_type,
          priceUsd: parseFiniteNumber(item.tokenized_market_data?.current_price),
          change24hPct: parseFiniteNumber(
            item.tokenized_market_data?.price_change_percentage_24h ??
              item.tokenized_market_data?.price_change_percentage_24h_in_currency,
          ),
          volume24hUsd: parseFiniteNumber(item.tokenized_market_data?.total_volume),
          marketCapUsd: parseFiniteNumber(item.tokenized_market_data?.market_cap),
          sparkline7d: (item.tokenized_market_data?.sparkline_in_7d?.price ?? []).slice(-28),
          imageUrl: sanitizeLogoUrl(item.image),
          isRwa: true,
          heuristic,
        }));

        return {
          page,
          hasMore: items.length >= 20 && page < 5,
          items,
          updatedAt: new Date().toISOString(),
          attribution: COINGECKO_MARKET_ATTRIBUTION,
        };
      }),
    ]);

    c.header('x-vyrona-cache', cacheStatus);
    return c.json({
      ...marketsPayload,
      issuersCount: Array.isArray(issuersPayload.issuers) ? issuersPayload.issuers.length : 0,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'RWA markets fetch failed';
    return c.json({ error: { code: 'COINGECKO_ERROR', message } }, 502);
  }
});

cgRoutes.get('/api/cg/rwa/:id/chart', async (c) => {
  const rwaId = c.req.param('id').trim();
  const daysRaw = (c.req.query('days') ?? '7').trim();
  const allowedDays = new Set(['1', '7', '30', '365']);
  const days = allowedDays.has(daysRaw) ? daysRaw : '7';

  if (!rwaId) {
    return c.json({ error: { code: 'INVALID_ID', message: 'RWA id is required.' } }, 400);
  }

  try {
    const cacheKey = `https://vyrona-edge-cache.internal/api/cg/rwa/${encodeURIComponent(rwaId)}/chart?days=${days}`;
    const { data, cacheStatus } = await cachedEdgeJson(cacheKey, 60, async () => {
      const cg = createCoinGeckoClient(c.env);
      const res = await cg.rwas.marketChart.get(rwaId, { days });
      const closes = (res.tokenized_prices ?? [])
        .map((pt) => Number(pt[1]))
        .filter((n) => Number.isFinite(n));
      return {
        id: rwaId,
        days,
        closes,
        attribution: COINGECKO_MARKET_ATTRIBUTION,
      };
    });

    c.header('x-vyrona-cache', cacheStatus);
    return c.json(data);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'RWA chart fetch failed';
    return c.json({ error: { code: 'COINGECKO_ERROR', message } }, 502);
  }
});

cgRoutes.get('/api/cg/rwa/:id', async (c) => {
  const rwaId = c.req.param('id').trim();
  if (!rwaId) {
    return c.json({ error: { code: 'INVALID_ID', message: 'RWA id is required.' } }, 400);
  }

  try {
    const { data, cacheStatus } = await cachedEdgeJson(c.req.url, 60, async () => {
      const intel = await fetchRwaIntel(c.env, rwaId);
      return intel as unknown as Record<string, unknown>;
    });

    c.header('x-vyrona-cache', cacheStatus);
    return c.json(data);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'RWA detail fetch failed';
    return c.json({ error: { code: 'COINGECKO_ERROR', message } }, 502);
  }
});

cgRoutes.get('/api/cg/wallet/:address/summary', requireAuth, async (c) => {
  const auth = c.get('auth')!;
  const walletAddress = c.req.param('address').trim();

  if (!isValidSolanaAddress(walletAddress)) {
    return c.json(
      { error: { code: 'INVALID_WALLET', message: 'Valid Solana base58 wallet address required.' } },
      400,
    );
  }

  try {
    // Allow viewing own wallet OR another wallet only if that user opted in
    if (walletAddress !== auth.walletAddress) {
      const supabase = createSupabaseAdmin(c.env);
      const { data: targetUser } = await supabase
        .from('users')
        .select('pnl_opt_in')
        .eq('wallet_address', walletAddress)
        .maybeSingle();

      if (!targetUser?.pnl_opt_in) {
        return c.json(
          { error: { code: 'PNL_PRIVATE', message: 'This user has not opted in to public Wallet PnL sharing.' } },
          403,
        );
      }
    }

    const { data, cacheStatus } = await cachedEdgeJson(c.req.url, 30, async () => {
      const cg = createCoinGeckoClient(c.env);
      // Wallet endpoints MUST query networks=solana alone (never mix EVM VM families)
      const [balRes, pnlRes] = await Promise.allSettled([
        cg.onchain.wallets.balances.get(walletAddress, {
          networks: 'solana',
          per_page: 50,
          sort: 'value_usd_desc',
        }),
        cg.onchain.wallets.pnl.get(walletAddress, {
          networks: 'solana',
          per_page: 50,
          sort: 'realized_pnl_usd_desc',
        }),
      ]);

      const rawBalances: RawWalletBalanceItem[] =
        balRes.status === 'fulfilled'
          ? (balRes.value.data?.attributes?.balances ?? [])
          : [];

      const filtered = filterSolanaWalletBalances(rawBalances);
      const includedHoldings = filtered.holdings.filter((h) => h.includedInTotal).slice(0, 15);
      const pnlAttrs = pnlRes.status === 'fulfilled' ? pnlRes.value.data?.attributes : null;
      const realizedPnlUsd = parseFiniteNumber(pnlAttrs?.total_realized_pnl_usd);
      const unrealizedPnlUsd = parseFiniteNumber(pnlAttrs?.total_unrealized_pnl_usd);

      const logoLookupAddrs = [
        ...includedHoldings.map((h) => h.address),
        ...(pnlAttrs?.token_stats ?? []).slice(0, 8).map((s) => s.address),
      ];
      const logoMap = await fetchSolanaLogoMap(c.env, logoLookupAddrs);

      const topTrades = (pnlAttrs?.token_stats ?? []).slice(0, 8).map((s) => ({
        address: s.address,
        symbol: s.symbol,
        name: s.name,
        imageUrl: logoMap[s.address] ?? null,
        realizedPnlUsd: parseFiniteNumber(s.realized_pnl_usd),
        unrealizedPnlUsd: parseFiniteNumber(s.unrealized_pnl_usd),
        buyCount: s.total_buy_count,
        sellCount: s.total_sell_count,
      }));

      return {
        walletAddress,
        network: 'solana',
        filteredTotalUsd: filtered.filteredTotalUsd,
        excludedHoldingsCount: filtered.excludedCount,
        filterNote: 'Excludes tokens with < $10K liquidity, < $1 dust, or unpriced value_usd: null.',
        holdings: includedHoldings.map((h) => ({
          ...h,
          imageUrl: logoMap[h.address] ?? null,
        })),
        pnl: {
          realizedPnlUsd,
          unrealizedPnlUsd,
          tradedTokensCount: pnlAttrs?.total_tokens ?? 0,
          topTrades,
          disclaimer: WALLET_PNL_DISCLAIMER,
        },
        updatedAt: new Date().toISOString(),
        attribution: GECKOTERMINAL_ONCHAIN_ATTRIBUTION,
      };
    });

    c.header('x-vyrona-cache', cacheStatus);
    return c.json(data);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Solana wallet summary fetch failed';
    return c.json({ error: { code: 'COINGECKO_ERROR', message } }, 502);
  }
});
