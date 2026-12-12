import {
  address as toSolanaAddress,
  getAddressEncoder,
  getProgramDerivedAddress,
} from '@solana/kit';
import type { Env } from '../types';

const METAPLEX_METADATA_PROGRAM = 'metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s';
const LOGO_CACHE_TTL_SEC = 86_400; // 24 hours
const METADATA_FETCH_TIMEOUT_MS = 1_500;

export const FAST_IPFS_PRIMARY_GATEWAY = 'https://pump.mypinata.cloud/ipfs/';
export const FAST_IPFS_SECONDARY_GATEWAY = 'https://ipfs.filebase.io/ipfs/';

const IPFS_GATEWAY_PREFIXES = [
  'ipfs://',
  'https://ipfs.io/ipfs/',
  'http://ipfs.io/ipfs/',
  'https://gateway.pinata.cloud/ipfs/',
  'http://gateway.pinata.cloud/ipfs/',
  'https://nftstorage.link/ipfs/',
  'http://nftstorage.link/ipfs/',
  'https://cf-ipfs.com/ipfs/',
  'http://cf-ipfs.com/ipfs/',
] as const;

/**
 * Extracts `<cid>[/subpath]` from an `ipfs://` URI or a rate-limited/deprecated
 * public IPFS gateway URL (`ipfs.io`, `gateway.pinata.cloud`, `nftstorage.link`, `cf-ipfs.com`).
 */
export function extractIpfsCidPath(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const lower = trimmed.toLowerCase();
  for (const prefix of IPFS_GATEWAY_PREFIXES) {
    if (lower.startsWith(prefix)) {
      let rest = trimmed.slice(prefix.length).replace(/^\/+/, '');
      if (prefix === 'ipfs://') {
        rest = rest.replace(/^ipfs\//i, '');
      }
      const clean = rest.split('#')[0]?.trim() ?? '';
      return clean.length > 0 ? clean : null;
    }
  }

  return null;
}

/**
 * Rewrites `ipfs://` and deprecated/rate-limited IPFS gateway URLs to our fast
 * Pinata/Pump gateway so mobile `<Image>` never receives `ipfs.io` HTTP 429 URLs.
 */
export function rewriteFastIpfsUrl(raw: string): string {
  const cidPath = extractIpfsCidPath(raw);
  if (cidPath) {
    return `${FAST_IPFS_PRIMARY_GATEWAY}${cidPath}`;
  }
  return raw;
}

/**
 * Sanitizes external logo URLs from CoinGecko, GeckoTerminal, or on-chain metadata.
 * - Rewrites `ipfs://`, `ipfs.io`, `gateway.pinata.cloud`, `nftstorage.link`, `cf-ipfs.com`
 *   to fast `https://pump.mypinata.cloud/ipfs/<cid>`.
 * - Rewrites `ar://` to `https://arweave.net/<id>`.
 * - Rejects `missing.png`, non-HTTPS URLs, and broken CoinGecko trailing-dot `.?` 403 URLs.
 */
export function sanitizeLogoUrl(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  let trimmed = raw.trim();
  if (!trimmed) return null;

  const cidPath = extractIpfsCidPath(trimmed);
  if (cidPath) {
    trimmed = `${FAST_IPFS_PRIMARY_GATEWAY}${cidPath}`;
  } else if (trimmed.toLowerCase().startsWith('ar://')) {
    trimmed = `https://arweave.net/${trimmed.slice('ar://'.length)}`;
  }

  if (!trimmed.startsWith('https://')) return null;
  if (trimmed.length > 1000) return null;
  const lowerTrimmed = trimmed.toLowerCase();
  if (lowerTrimmed.includes('missing.png')) return null;
  // Reject Cloudflare-gated GeckoTerminal asset proxies that return HTTP 403 on Android mobile clients
  // so tokens cleanly fall through to CoinGecko CDN or on-chain Metaplex/IPFS logos.
  if (lowerTrimmed.startsWith('https://assets.geckoterminal.com/')) return null;
  if (/\.\?(?:|$)|\.$/.test(trimmed)) return null;

  return trimmed;
}

function decodeBase64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

/**
 * Parses the metadata JSON `uri` from a Metaplex Token Metadata V1 account buffer:
 * [1 byte key][32 bytes updateAuthority][32 bytes mint][borsh name][borsh symbol][borsh uri]
 */
export function parseMetaplexMetadataUri(accountBytes: Uint8Array): string | null {
  if (accountBytes.length < 69) return null;
  const view = new DataView(accountBytes.buffer, accountBytes.byteOffset, accountBytes.byteLength);
  let offset = 1 + 32 + 32; // key + updateAuthority + mint

  const readBorshString = (): string | null => {
    if (offset + 4 > accountBytes.length) return null;
    const len = view.getUint32(offset, true);
    offset += 4;
    if (len > 2048 || offset + len > accountBytes.length) return null;
    const slice = accountBytes.subarray(offset, offset + len);
    offset += len;
    return new TextDecoder().decode(slice).replace(/\0+$/g, '').trim();
  };

  const name = readBorshString();
  const symbol = readBorshString();
  const uri = readBorshString();
  if (name === null || symbol === null || !uri) return null;
  return uri;
}

function buildMetadataCandidateUrls(raw: string): string[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];

  const cidPath = extractIpfsCidPath(trimmed);
  if (cidPath) {
    return [
      `${FAST_IPFS_PRIMARY_GATEWAY}${cidPath}`,
      `${FAST_IPFS_SECONDARY_GATEWAY}${cidPath}`,
    ];
  }

  if (trimmed.toLowerCase().startsWith('ar://')) {
    return [`https://arweave.net/${trimmed.slice('ar://'.length)}`];
  }

  if (trimmed.startsWith('https://')) {
    return [trimmed];
  }

  return [];
}

const FALLBACK_SOLANA_MAINNET_RPC = 'https://solana-rpc.publicnode.com';

async function postSolanaRpc<T>(env: Env, body: Record<string, unknown>, timeoutMs: number): Promise<T | null> {
  const primary = env.SOLANA_MAINNET_RPC_URL || 'https://api.mainnet-beta.solana.com';
  const endpoints = primary === FALLBACK_SOLANA_MAINNET_RPC ? [primary] : [primary, FALLBACK_SOLANA_MAINNET_RPC];

  for (const rpcUrl of endpoints) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const rpcRes = await fetch(rpcUrl, {
        method: 'POST',
        signal: controller.signal,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (rpcRes.ok) {
        return (await rpcRes.json()) as T;
      }
    } catch {
      // Try next RPC endpoint
    } finally {
      clearTimeout(timer);
    }
  }

  return null;
}

async function fetchSingleMetadataJson(httpsUri: string): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), METADATA_FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(httpsUri, {
      signal: controller.signal,
      headers: {
        accept: 'application/json, */*',
        'user-agent': 'Vyrona/1.1',
      },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const contentType = res.headers.get('content-type') ?? '';
    if (contentType.startsWith('image/')) {
      const direct = sanitizeLogoUrl(httpsUri);
      if (direct) return direct;
      throw new Error('Invalid image URL');
    }
    const json = (await res.json()) as { image?: string | null; logoURI?: string | null };
    const clean = sanitizeLogoUrl(json.image ?? json.logoURI ?? null);
    if (!clean) {
      throw new Error('No usable image field in metadata JSON');
    }
    return clean;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchImageFromMetadataJson(uri: string): Promise<string | null> {
  const candidates = buildMetadataCandidateUrls(uri);
  if (candidates.length === 0) return null;
  if (candidates.length === 1) {
    return fetchSingleMetadataJson(candidates[0]!).catch(() => null);
  }
  // Race fast IPFS gateways (pump.mypinata.cloud vs ipfs.filebase.io, 1500ms timeout)
  return Promise.any(candidates.map((url) => fetchSingleMetadataJson(url))).catch(() => null);
}

/**
 * Pure helper enforcing Tier 3 zero-null cache policy:
 * only non-empty HTTPS logo URLs are eligible for 24h edge caching.
 */
export function shouldCacheResolvedLogo(imageUrl: string | null | undefined): imageUrl is string {
  return Boolean(imageUrl && typeof imageUrl === 'string' && imageUrl.startsWith('https://'));
}

async function readCachedLogo(mint: string): Promise<string | null> {
  try {
    const cache = (caches as unknown as { default?: Cache }).default;
    if (!cache) return null;
    const req = new Request(`https://vyrona-logo-cache.internal/v2/solana/${mint}`);
    const match = await cache.match(req);
    if (!match) return null;
    const body = (await match.json()) as { imageUrl?: string | null };
    return sanitizeLogoUrl(body.imageUrl ?? null);
  } catch {
    return null;
  }
}

async function writeCachedLogo(mint: string, imageUrl: string | null): Promise<void> {
  // Tier 3: NEVER poison 24h cache with null on transient failure
  if (!shouldCacheResolvedLogo(imageUrl)) return;
  try {
    const cache = (caches as unknown as { default?: Cache }).default;
    if (!cache) return;
    const req = new Request(`https://vyrona-logo-cache.internal/v2/solana/${mint}`);
    const res = new Response(JSON.stringify({ imageUrl }), {
      headers: {
        'content-type': 'application/json',
        'cache-control': `public, max-age=${LOGO_CACHE_TTL_SEC}`,
      },
    });
    await cache.put(req, res);
  } catch {
    // Non-fatal cache write error
  }
}

async function deriveMetaplexPda(mint: string): Promise<string | null> {
  try {
    const encoder = getAddressEncoder();
    const programAddr = toSolanaAddress(METAPLEX_METADATA_PROGRAM);
    const mintAddr = toSolanaAddress(mint);
    const [pda] = await getProgramDerivedAddress({
      programAddress: programAddr,
      seeds: [
        new TextEncoder().encode('metadata'),
        encoder.encode(programAddr),
        encoder.encode(mintAddr),
      ],
    });
    return String(pda);
  } catch {
    return null;
  }
}

/**
 * Resolves missing/broken Solana token logos strictly from Solana Mainnet on-chain
 * Metaplex Token Metadata PDAs & Token-2022 extensions via batched `getMultipleAccounts`.
 * Races fast IPFS gateways (1.5s timeout) and caches only non-null results for 24h.
 */
export async function resolveMissingSolanaLogosOnChain(
  env: Env,
  mints: string[],
): Promise<Record<string, string | null>> {
  const unique = Array.from(new Set(mints.filter((m) => m.length >= 32 && m.length <= 44))).slice(0, 30);
  const resolved: Record<string, string | null> = {};
  if (unique.length === 0) return resolved;

  // 1. Check 24h Cloudflare Cache API first (non-null hits only)
  const uncached: string[] = [];
  await Promise.all(
    unique.map(async (mint) => {
      const cached = await readCachedLogo(mint);
      if (cached) {
        resolved[mint] = cached;
      } else {
        uncached.push(mint);
      }
    }),
  );

  if (uncached.length === 0) return resolved;

  // 2. Derive Metaplex PDAs for all uncached mints
  const pdaPairs = await Promise.all(
    uncached.map(async (mint) => ({ mint, pda: await deriveMetaplexPda(mint) })),
  );
  const validPdaPairs = pdaPairs.filter((p): p is { mint: string; pda: string } => Boolean(p.pda));

  const uriByMint = new Map<string, string>();

  // 3. Single batched getMultipleAccounts RPC call for Metaplex PDAs (with publicnode 429 fallback)
  if (validPdaPairs.length > 0) {
    const json = await postSolanaRpc<{
      result?: { value?: Array<{ data?: [string, string] } | null> };
    }>(
      env,
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'getMultipleAccounts',
        params: [validPdaPairs.map((p) => p.pda), { encoding: 'base64' }],
      },
      2_200,
    );
    const accounts = json?.result?.value ?? [];
    for (let i = 0; i < validPdaPairs.length; i += 1) {
      const b64 = accounts[i]?.data?.[0];
      if (!b64) continue;
      const uri = parseMetaplexMetadataUri(decodeBase64ToBytes(b64));
      if (uri) uriByMint.set(validPdaPairs[i].mint, uri);
    }
  }

  // 4. Token-2022 metadata extension fallback for mints without a Metaplex PDA
  const remainingForT22 = uncached.filter((m) => !uriByMint.has(m));
  if (remainingForT22.length > 0) {
    const json = await postSolanaRpc<{
      result?: {
        value?: Array<{
          data?: {
            parsed?: {
              info?: {
                extensions?: Array<{
                  extension?: string;
                  state?: { uri?: string };
                }>;
              };
            };
          };
        } | null>;
      };
    }>(
      env,
      {
        jsonrpc: '2.0',
        id: 2,
        method: 'getMultipleAccounts',
        params: [remainingForT22, { encoding: 'jsonParsed' }],
      },
      2_200,
    );
    const accounts = json?.result?.value ?? [];
    for (let i = 0; i < remainingForT22.length; i += 1) {
      const exts = accounts[i]?.data?.parsed?.info?.extensions ?? [];
      const metaExt = exts.find((e) => e.extension === 'tokenMetadata' && e.state?.uri);
      if (metaExt?.state?.uri) {
        uriByMint.set(remainingForT22[i], metaExt.state.uri);
      }
    }
  }

  // 5. Fetch metadata JSON `image` URLs in parallel (racing fast IPFS gateways, 1.5s timeout)
  await Promise.allSettled(
    uncached.map(async (mint) => {
      const uri = uriByMint.get(mint);
      const img = uri ? await fetchImageFromMetadataJson(uri) : null;
      resolved[mint] = img;
      if (shouldCacheResolvedLogo(img)) {
        await writeCachedLogo(mint, img);
      }
    }),
  );

  return resolved;
}
