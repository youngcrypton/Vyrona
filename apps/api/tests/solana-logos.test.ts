import assert from 'node:assert/strict';
import test from 'node:test';
import {
  extractIpfsCidPath,
  FAST_IPFS_PRIMARY_GATEWAY,
  parseMetaplexMetadataUri,
  sanitizeLogoUrl,
  shouldCacheResolvedLogo,
} from '../src/lib/solanaTokenLogos.ts';

function buildMetaplexAccountBytes(name: string, symbol: string, uri: string): Uint8Array {
  const enc = new TextEncoder();
  const nameBytes = enc.encode(name);
  const symbolBytes = enc.encode(symbol);
  const uriBytes = enc.encode(uri);

  const totalLen = 1 + 32 + 32 + 4 + nameBytes.length + 4 + symbolBytes.length + 4 + uriBytes.length;
  const buf = new Uint8Array(totalLen);
  const view = new DataView(buf.buffer);
  buf[0] = 4; // MetadataV1 key
  let offset = 65;

  const writeBorsh = (bytes: Uint8Array) => {
    view.setUint32(offset, bytes.length, true);
    offset += 4;
    buf.set(bytes, offset);
    offset += bytes.length;
  };

  writeBorsh(nameBytes);
  writeBorsh(symbolBytes);
  writeBorsh(uriBytes);
  return buf;
}

test('sanitizeLogoUrl rejects broken CoinGecko .? 403 URLs, trailing dots, missing.png, and cleartext HTTP', () => {
  assert.equal(
    sanitizeLogoUrl(
      'https://coin-images.coingecko.com/coins/images/102180636/large/sje2wjw2pf30losm0bzis3h7mwup.?1796870949',
    ),
    null,
  );
  assert.equal(sanitizeLogoUrl('https://coin-images.coingecko.com/coins/images/1/large/token.'), null);
  assert.equal(sanitizeLogoUrl('https://assets.coingecko.com/coins/images/missing.png'), null);
  assert.equal(sanitizeLogoUrl('https://assets.geckoterminal.com/opaque403hash'), null);
  assert.equal(sanitizeLogoUrl('http://insecure.example.com/logo.png'), null);
  assert.equal(sanitizeLogoUrl('   '), null);
  assert.equal(sanitizeLogoUrl(null), null);
});

test('sanitizeLogoUrl rewrites ipfs:// and deprecated/429 IPFS gateways to fast Pinata gateway', () => {
  assert.equal(
    sanitizeLogoUrl('https://coin-images.coingecko.com/coins/images/4128/large/solana.png?1718769756'),
    'https://coin-images.coingecko.com/coins/images/4128/large/solana.png?1718769756',
  );
  assert.equal(
    sanitizeLogoUrl('ipfs://QmHash123/logo.png'),
    `${FAST_IPFS_PRIMARY_GATEWAY}QmHash123/logo.png`,
  );
  assert.equal(
    sanitizeLogoUrl('https://ipfs.io/ipfs/bafkreiabc123'),
    `${FAST_IPFS_PRIMARY_GATEWAY}bafkreiabc123`,
  );
  assert.equal(
    sanitizeLogoUrl('https://gateway.pinata.cloud/ipfs/QmPinata999'),
    `${FAST_IPFS_PRIMARY_GATEWAY}QmPinata999`,
  );
  assert.equal(
    sanitizeLogoUrl('https://nftstorage.link/ipfs/bafyDead429/img.png'),
    `${FAST_IPFS_PRIMARY_GATEWAY}bafyDead429/img.png`,
  );
  assert.equal(
    sanitizeLogoUrl('https://cf-ipfs.com/ipfs/QmCfGate777'),
    `${FAST_IPFS_PRIMARY_GATEWAY}QmCfGate777`,
  );
  assert.equal(
    sanitizeLogoUrl('ar://abc123def456'),
    'https://arweave.net/abc123def456',
  );
  assert.equal(extractIpfsCidPath('https://example.com/logo.png'), null);
});

test('shouldCacheResolvedLogo prevents 24h null cache poisoning and allows only valid HTTPS URLs', () => {
  assert.equal(shouldCacheResolvedLogo(null), false);
  assert.equal(shouldCacheResolvedLogo(undefined), false);
  assert.equal(shouldCacheResolvedLogo(''), false);
  assert.equal(shouldCacheResolvedLogo('http://insecure.test/a.png'), false);
  assert.equal(shouldCacheResolvedLogo(`${FAST_IPFS_PRIMARY_GATEWAY}QmValidCid`), true);
});

test('parseMetaplexMetadataUri decodes padded Metaplex Token Metadata V1 accounts and rejects malformed data', () => {
  const validBytes = buildMetaplexAccountBytes(
    'Seeker\0\0\0\0',
    'SKR\0\0',
    'https://arweave.net/sample-token-metadata.json\0\0\0',
  );
  assert.equal(
    parseMetaplexMetadataUri(validBytes),
    'https://arweave.net/sample-token-metadata.json',
  );

  assert.equal(parseMetaplexMetadataUri(new Uint8Array(16)), null);
  const emptyUriBytes = buildMetaplexAccountBytes('Test', 'TST', '\0\0\0');
  assert.equal(parseMetaplexMetadataUri(emptyUriBytes), null);
});
