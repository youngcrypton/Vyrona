import Coingecko from '@coingecko/coingecko-typescript';
import type { Env } from '../types';

export const COINGECKO_MARKET_ATTRIBUTION = {
  label: 'Powered by Coingecko API',
  url: 'https://www.coingecko.com/en/api/?utm_source=vyrona&utm_medium=referral',
  source: 'coingecko' as const,
};

export const GECKOTERMINAL_ONCHAIN_ATTRIBUTION = {
  label: 'On-chain data provided by GeckoTerminal',
  url: 'https://www.geckoterminal.com/?utm_source=vyrona&utm_medium=referral',
  source: 'geckoterminal' as const,
};

export function createCoinGeckoClient(env: Env): Coingecko {
  if (!env.COINGECKO_PRO_API_KEY) {
    throw new Error('COINGECKO_PRO_API_KEY secret is not configured.');
  }
  return new Coingecko({
    proAPIKey: env.COINGECKO_PRO_API_KEY,
    environment: 'pro',
    maxRetries: 2,
  });
}

export function parseFiniteNumber(val: string | number | null | undefined): number | null {
  if (val === null || val === undefined || val === '') return null;
  const num = typeof val === 'number' ? val : Number(val);
  return Number.isFinite(num) ? num : null;
}

function canonicalEdgeCacheKey(cacheKeyUrl: string): string {
  try {
    const parsed = new URL(cacheKeyUrl);
    return `https://vyrona-edge-cache.internal${parsed.pathname}${parsed.search}`;
  } catch {
    return cacheKeyUrl;
  }
}

export async function cachedEdgeJson<T extends Record<string, unknown>>(
  cacheKeyUrl: string,
  ttlSeconds: number,
  producer: () => Promise<T>,
): Promise<{ data: T; cacheStatus: 'HIT' | 'MISS' }> {
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const key = new Request(canonicalEdgeCacheKey(cacheKeyUrl), { method: 'GET' });

  if (cache) {
    const hit = await cache.match(key);
    if (hit) {
      const parsed = (await hit.json()) as T;
      return { data: parsed, cacheStatus: 'HIT' };
    }
  }

  const data = await producer();
  if (cache) {
    const res = new Response(JSON.stringify(data), {
      status: 200,
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': `public, max-age=${ttlSeconds}`,
      },
    });
    await cache.put(key, res);
  }

  return { data, cacheStatus: 'MISS' };
}
