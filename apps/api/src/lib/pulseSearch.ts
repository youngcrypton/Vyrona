/**
 * Pure, unit-tested Solana search relevance, deduplication, spoof-filtering,
 * and pool-grouping helpers for Vyrona Pulse.
 */

export interface RawSearchPool {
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
  poolCreatedAt: string;
  imageUrl: string | null;
  coingeckoCoinId: string | null;
  gtVerified?: boolean;
}

export interface SearchMarketPoolItem {
  poolAddress: string;
  pair: string;
  dex: string;
  tokenAddress: string;
  name: string;
  symbol: string;
  priceUsd: number | null;
  change24hPct: number | null;
  liquidityUsd: number | null;
  volume24hUsd: number | null;
  poolCreatedAt: string;
  imageUrl: string | null;
  isVerified: boolean;
  isWrapped: boolean;
}

export interface GroupedSearchTokenItem {
  tokenAddress: string;
  poolAddress: string;
  name: string;
  symbol: string;
  priceUsd: number | null;
  change24hPct: number | null;
  liquidityUsd: number | null;
  volume24hUsd: number | null;
  imageUrl: string | null;
  coingeckoCoinId: string | null;
  isVerified: boolean;
  isWrapped: boolean;
  poolCount: number;
  pools: Array<{
    poolAddress: string;
    pair: string;
    dex: string;
    priceUsd: number | null;
    change24hPct: number | null;
    liquidityUsd: number | null;
    volume24hUsd: number | null;
    poolCreatedAt: string;
  }>;
}

const SPOOF_UNVERIFIED_LIQUIDITY_THRESHOLD_USD = 50_000_000;

/**
 * Canonical Solana wrapped/bridged symbol aliases for major non-native tickers.
 * Keeps search strictly Solana-native while surfacing real wrapped assets (e.g. cbBTC, WBTC, WETH)
 * ahead of unverified copycats.
 */
const CANONICAL_WRAPPED_ALIASES: Record<string, string[]> = {
  btc: ['cbbtc', 'wbtc', 'xbtc', 'tbtc', 'zbtc', 'solvbtc'],
  bitcoin: ['cbbtc', 'wbtc', 'xbtc', 'tbtc', 'zbtc', 'solvbtc'],
  eth: ['weth', 'steth', 'wsteth', 'cbeth'],
  ethereum: ['weth', 'steth', 'wsteth', 'cbeth'],
  sol: ['sol', 'wsol'],
};

const WRAPPED_SYMBOL_SET = new Set([
  'cbbtc',
  'wbtc',
  'xbtc',
  'tbtc',
  'zbtc',
  'solvbtc',
  'weth',
  'wsol',
  'wsteth',
  'cbeth',
]);

/**
 * Strips leading `$` ticker prefixes and trims whitespace so `$BTC`, `$ETH`, and `$SOL`
 * search cleanly without corrupting Solana base58 addresses.
 */
export function normalizeSearchQuery(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  return trimmed.startsWith('$') ? trimmed.slice(1).trim() : trimmed;
}

/**
 * Detects unverified copycat/wash-liquidity SPL pools claiming impossible liquidity
 * (e.g. >$50M reserve with neither a CoinGecko coin listing nor GeckoTerminal verification).
 */
export function isLikelySpoofPool(pool: {
  liquidityUsd: number | null;
  coingeckoCoinId: string | null;
  gtVerified?: boolean;
}): boolean {
  const isVerified = Boolean(pool.coingeckoCoinId) || Boolean(pool.gtVerified);
  if (isVerified) return false;
  if (pool.liquidityUsd !== null && pool.liquidityUsd > SPOOF_UNVERIFIED_LIQUIDITY_THRESHOLD_USD) {
    return true;
  }
  return false;
}

/**
 * Identifies wrapped or bridged assets on Solana (e.g. cbBTC, WBTC, xBTC, WETH, Wrapped SOL).
 */
export function isWrappedSolanaAsset(token: { symbol: string; name: string }): boolean {
  const sym = token.symbol.trim().toLowerCase();
  if (WRAPPED_SYMBOL_SET.has(sym)) return true;
  const lowerName = token.name.trim().toLowerCase();
  return lowerName.includes('wrapped') || lowerName.includes('wormhole') || lowerName.includes('bridged');
}

/**
 * Computes relevance score for a Solana token against a normalized query.
 * Returns -1 when the token itself does not match the query at all (eliminating
 * unrelated pool-pair bleed such as SOL appearing under a BTC query).
 */
export function computeTokenSearchRank(
  token: {
    tokenAddress: string;
    symbol: string;
    name: string;
    isVerified: boolean;
  },
  normalizedQuery: string,
): number {
  const q = normalizedQuery.trim();
  if (!q) return -1;

  // 1. Exact Solana base58 mint address (case-sensitive)
  if (token.tokenAddress === q) return 1000;

  const lowerQ = q.toLowerCase();
  const sym = token.symbol.trim().toLowerCase();
  const name = token.name.trim().toLowerCase();
  const wrappedAliases = CANONICAL_WRAPPED_ALIASES[lowerQ] ?? [];

  // 2. Exact symbol or canonical wrapped alias on Solana (tie-broken by liquidity)
  if (sym === lowerQ || wrappedAliases.includes(sym)) {
    return token.isVerified ? 920 : 760;
  }

  // 3. Exact token name
  if (name === lowerQ) {
    return token.isVerified ? 820 : 660;
  }

  // 4. Partial symbol match
  if (sym.startsWith(lowerQ)) {
    return token.isVerified ? 700 : 540;
  }
  if (sym.includes(lowerQ)) {
    return token.isVerified ? 640 : 480;
  }

  // 5. Partial name match
  if (name.includes(lowerQ)) {
    return token.isVerified ? 580 : 420;
  }

  // Unrelated base token pulled in only because it was paired with the searched quote token
  return -1;
}

/**
 * Formats GeckoTerminal DEX slugs (e.g. `raydium-clmm`, `orca`, `meteora`) into clean labels.
 */
export function formatSolanaDexLabel(rawDex: string | null | undefined): string {
  if (!rawDex) return 'Solana DEX';
  const cleaned = rawDex.trim();
  if (!cleaned) return 'Solana DEX';
  const map: Record<string, string> = {
    raydium: 'Raydium',
    'raydium-clmm': 'Raydium CLMM',
    'raydium-cp': 'Raydium CP',
    orca: 'Orca',
    meteora: 'Meteora',
    'meteora-dlmm': 'Meteora DLMM',
    pumpswap: 'PumpSwap',
    pumpfun: 'Pump.fun',
    whirlpool: 'Orca Whirlpool',
    lifinity: 'Lifinity',
    phoenix: 'Phoenix',
  };
  const lower = cleaned.toLowerCase();
  if (map[lower]) return map[lower];
  return cleaned
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

/**
 * Deduplicates Solana pools by unique base58 `tokenAddress`, filters out unverified spoof pools,
 * prevents unrelated pool-pair bleed, ranks by strict relevance, and returns both grouped
 * `tokens[]` (with expandable `pools[]`) and individual `markets[]`.
 */
export function groupAndRankSolanaSearch(
  rawPools: RawSearchPool[],
  normalizedQuery: string,
): {
  tokens: GroupedSearchTokenItem[];
  markets: SearchMarketPoolItem[];
  filteredSpoofCount: number;
} {
  let filteredSpoofCount = 0;
  const spoofMints = new Set<string>();
  const validPools: Array<RawSearchPool & { isVerified: boolean; isWrapped: boolean; rank: number }> = [];

  for (const pool of rawPools) {
    if (!pool.tokenAddress) continue;

    if (isLikelySpoofPool(pool)) {
      if (!spoofMints.has(pool.tokenAddress)) {
        spoofMints.add(pool.tokenAddress);
        filteredSpoofCount += 1;
      }
      continue;
    }

    const isVerified = Boolean(pool.coingeckoCoinId) || Boolean(pool.gtVerified);
    const rank = computeTokenSearchRank(
      {
        tokenAddress: pool.tokenAddress,
        symbol: pool.symbol,
        name: pool.name,
        isVerified,
      },
      normalizedQuery,
    );

    if (rank < 0) continue;

    validPools.push({
      ...pool,
      isVerified,
      isWrapped: isWrappedSolanaAsset({ symbol: pool.symbol, name: pool.name }),
      rank,
    });
  }

  // Group pools by exact Solana base58 mint address (never lowercased)
  const groupedMap = new Map<string, GroupedSearchTokenItem & { _rank: number }>();

  for (const pool of validPools) {
    const existing = groupedMap.get(pool.tokenAddress);
    const poolSummary = {
      poolAddress: pool.poolAddress,
      pair: pool.poolName,
      dex: formatSolanaDexLabel(pool.dex),
      priceUsd: pool.priceUsd,
      change24hPct: pool.change24hPct,
      liquidityUsd: pool.liquidityUsd,
      volume24hUsd: pool.volume24hUsd,
      poolCreatedAt: pool.poolCreatedAt,
    };

    if (!existing) {
      groupedMap.set(pool.tokenAddress, {
        tokenAddress: pool.tokenAddress,
        poolAddress: pool.poolAddress,
        name: pool.name,
        symbol: pool.symbol,
        priceUsd: pool.priceUsd,
        change24hPct: pool.change24hPct,
        liquidityUsd: pool.liquidityUsd,
        volume24hUsd: pool.volume24hUsd,
        imageUrl: pool.imageUrl,
        coingeckoCoinId: pool.coingeckoCoinId,
        isVerified: pool.isVerified,
        isWrapped: pool.isWrapped,
        poolCount: pool.poolAddress ? 1 : 0,
        pools: pool.poolAddress ? [poolSummary] : [],
        _rank: pool.rank,
      });
    } else {
      if (pool.poolAddress && !existing.pools.some((p) => p.poolAddress === pool.poolAddress)) {
        existing.pools.push(poolSummary);
        existing.poolCount = existing.pools.length;
      }
      if (!existing.imageUrl && pool.imageUrl) {
        existing.imageUrl = pool.imageUrl;
      }
      if (!existing.isVerified && pool.isVerified) {
        existing.isVerified = true;
        existing.coingeckoCoinId = pool.coingeckoCoinId ?? existing.coingeckoCoinId;
        existing._rank = Math.max(existing._rank, pool.rank);
      }
      if ((pool.liquidityUsd ?? -1) > (existing.liquidityUsd ?? -1)) {
        existing.poolAddress = pool.poolAddress || existing.poolAddress;
        existing.priceUsd = pool.priceUsd ?? existing.priceUsd;
        existing.change24hPct = pool.change24hPct ?? existing.change24hPct;
        existing.liquidityUsd = pool.liquidityUsd;
        existing.volume24hUsd = pool.volume24hUsd ?? existing.volume24hUsd;
      }
    }
  }

  const tokens = Array.from(groupedMap.values())
    .map((entry) => {
      entry.pools.sort((a, b) => (b.liquidityUsd ?? -1) - (a.liquidityUsd ?? -1));
      return entry;
    })
    .sort((a, b) => {
      if (b._rank !== a._rank) return b._rank - a._rank;
      if (Number(b.isVerified) !== Number(a.isVerified)) return Number(b.isVerified) - Number(a.isVerified);
      return (b.liquidityUsd ?? -1) - (a.liquidityUsd ?? -1);
    })
    .slice(0, 15)
    .map(({ _rank: _unused, ...rest }) => rest);

  // Build individual DEX Markets list (deduplicated by poolAddress)
  const seenPools = new Set<string>();
  const markets: SearchMarketPoolItem[] = [];
  const sortedMarkets = [...validPools].sort((a, b) => {
    if (b.rank !== a.rank) return b.rank - a.rank;
    if (Number(b.isVerified) !== Number(a.isVerified)) return Number(b.isVerified) - Number(a.isVerified);
    return (b.liquidityUsd ?? -1) - (a.liquidityUsd ?? -1);
  });

  for (const pool of sortedMarkets) {
    if (!pool.poolAddress || seenPools.has(pool.poolAddress)) continue;
    seenPools.add(pool.poolAddress);
    markets.push({
      poolAddress: pool.poolAddress,
      pair: pool.poolName,
      dex: formatSolanaDexLabel(pool.dex),
      tokenAddress: pool.tokenAddress,
      name: pool.name,
      symbol: pool.symbol,
      priceUsd: pool.priceUsd,
      change24hPct: pool.change24hPct,
      liquidityUsd: pool.liquidityUsd,
      volume24hUsd: pool.volume24hUsd,
      poolCreatedAt: pool.poolCreatedAt,
      imageUrl: pool.imageUrl,
      isVerified: pool.isVerified,
      isWrapped: pool.isWrapped,
    });
    if (markets.length >= 20) break;
  }

  return { tokens, markets, filteredSpoofCount };
}
