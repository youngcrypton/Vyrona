import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeTokenSearchRank,
  groupAndRankSolanaSearch,
  isLikelySpoofPool,
  isWrappedSolanaAsset,
  normalizeSearchQuery,
  type RawSearchPool,
} from '../src/lib/pulseSearch.ts';

test('normalizeSearchQuery strips leading $ ticker prefix without altering base58 mint case', () => {
  assert.equal(normalizeSearchQuery('$BTC'), 'BTC');
  assert.equal(normalizeSearchQuery('  $ETH  '), 'ETH');
  assert.equal(
    normalizeSearchQuery('SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3'),
    'SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3',
  );
  assert.equal(normalizeSearchQuery('   '), '');
});

test('isLikelySpoofPool flags unverified wash-liquidity copycats while keeping verified pools', () => {
  assert.equal(
    isLikelySpoofPool({ liquidityUsd: 846_000_000, coingeckoCoinId: null, gtVerified: false }),
    true,
  );
  assert.equal(
    isLikelySpoofPool({ liquidityUsd: 846_000_000, coingeckoCoinId: 'coinbase-wrapped-btc', gtVerified: true }),
    false,
  );
  assert.equal(
    isLikelySpoofPool({ liquidityUsd: 120_000, coingeckoCoinId: null, gtVerified: false }),
    false,
  );
});

test('isWrappedSolanaAsset flags canonical Solana wrapped tokens', () => {
  assert.equal(isWrappedSolanaAsset({ symbol: 'cbBTC', name: 'Coinbase Wrapped BTC' }), true);
  assert.equal(isWrappedSolanaAsset({ symbol: 'WETH', name: 'Wrapped Ether (Wormhole)' }), true);
  assert.equal(isWrappedSolanaAsset({ symbol: 'SKR', name: 'Seeker' }), false);
});

test('groupAndRankSolanaSearch for $BTC deduplicates pools by mint, removes SOL bleed, and filters spoofs', () => {
  const samplePools: RawSearchPool[] = [
    {
      poolAddress: 'pool-cbbtc-1',
      poolName: 'cbBTC / USDC',
      dex: 'orca',
      tokenAddress: 'cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij',
      name: 'Coinbase Wrapped BTC',
      symbol: 'cbBTC',
      priceUsd: 88295,
      change24hPct: 1.4,
      liquidityUsd: 2_860_000,
      volume24hUsd: 4_200_000,
      poolCreatedAt: '2025-01-01T00:00:00Z',
      imageUrl: 'https://coin-images.coingecko.com/coins/images/40143/large/cbbtc.webp',
      coingeckoCoinId: 'coinbase-wrapped-btc',
    },
    {
      poolAddress: 'pool-cbbtc-2',
      poolName: 'cbBTC / SOL',
      dex: 'raydium-clmm',
      tokenAddress: 'cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij',
      name: 'Coinbase Wrapped BTC',
      symbol: 'cbBTC',
      priceUsd: 88290,
      change24hPct: 1.35,
      liquidityUsd: 1_100_000,
      volume24hUsd: 1_900_000,
      poolCreatedAt: '2025-02-01T00:00:00Z',
      imageUrl: 'https://coin-images.coingecko.com/coins/images/40143/large/cbbtc.webp',
      coingeckoCoinId: 'coinbase-wrapped-btc',
    },
    {
      poolAddress: 'pool-sol-bleed',
      poolName: 'SOL / cbBTC',
      dex: 'orca',
      tokenAddress: 'So11111111111111111111111111111111111111112',
      name: 'Wrapped SOL',
      symbol: 'SOL',
      priceUsd: 150,
      change24hPct: 2.1,
      liquidityUsd: 750_000,
      volume24hUsd: 800_000,
      poolCreatedAt: '2025-01-01T00:00:00Z',
      imageUrl: 'https://coin-images.coingecko.com/coins/images/4128/large/solana.png',
      coingeckoCoinId: 'solana',
    },
    {
      poolAddress: 'pool-spoof-btc',
      poolName: 'BTC / SOL',
      dex: 'raydium',
      tokenAddress: '4ighq4oFakeSpoofBtcMint11111111111111111111',
      name: 'Bitcoin',
      symbol: 'BTC',
      priceUsd: 42264,
      change24hPct: 0,
      liquidityUsd: 846_870_000,
      volume24hUsd: 1200,
      poolCreatedAt: '2026-01-01T00:00:00Z',
      imageUrl: null,
      coingeckoCoinId: null,
    },
    {
      poolAddress: 'pool-wbtc-1',
      poolName: 'WBTC / USDC',
      dex: 'meteora',
      tokenAddress: '3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh',
      name: 'Wrapped BTC (Wormhole)',
      symbol: 'WBTC',
      priceUsd: 88311,
      change24hPct: 1.2,
      liquidityUsd: 1_510_000,
      volume24hUsd: 900_000,
      poolCreatedAt: '2024-05-01T00:00:00Z',
      imageUrl: 'https://coin-images.coingecko.com/coins/images/7598/large/wbtc.png',
      coingeckoCoinId: 'wrapped-bitcoin',
    },
  ];

  const { tokens, markets, filteredSpoofCount } = groupAndRankSolanaSearch(
    samplePools,
    normalizeSearchQuery('$BTC'),
  );

  assert.equal(filteredSpoofCount, 1);
  assert.equal(tokens.length, 2);
  assert.equal(tokens[0].symbol, 'cbBTC');
  assert.equal(tokens[0].poolCount, 2);
  assert.equal(tokens[0].isVerified, true);
  assert.equal(tokens[0].isWrapped, true);
  assert.equal(tokens[0].pools[0].dex, 'Orca');
  assert.equal(tokens[0].pools[1].dex, 'Raydium CLMM');
  assert.equal(tokens[1].symbol, 'WBTC');
  // Zero SOL bleed and zero spoof BTC in either mode
  assert.equal(tokens.some((t) => t.symbol === 'SOL' || t.symbol === 'BTC'), false);
  assert.equal(markets.length, 3);
  assert.equal(markets.some((m) => m.symbol === 'SOL' || m.symbol === 'BTC'), false);
});

test('groupAndRankSolanaSearch for $ETH surfaces WETH and eliminates RAY bleed and spoof ETH pools', () => {
  const samplePools: RawSearchPool[] = [
    {
      poolAddress: 'pool-spoof-eth',
      poolName: 'ETH / SOL',
      dex: 'raydium',
      tokenAddress: 'SpoofEthMint1111111111111111111111111111111',
      name: 'Ethereum',
      symbol: 'ETH',
      priceUsd: 1772,
      change24hPct: 0,
      liquidityUsd: 1_740_000_000,
      volume24hUsd: 500,
      poolCreatedAt: '2026-01-01T00:00:00Z',
      imageUrl: null,
      coingeckoCoinId: null,
    },
    {
      poolAddress: 'pool-ray-bleed',
      poolName: 'RAY / WETH',
      dex: 'raydium',
      tokenAddress: '4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R',
      name: 'Raydium',
      symbol: 'RAY',
      priceUsd: 1.12,
      change24hPct: -1.1,
      liquidityUsd: 256_600,
      volume24hUsd: 110_000,
      poolCreatedAt: '2024-01-01T00:00:00Z',
      imageUrl: 'https://coin-images.coingecko.com/coins/images/13928/large/ray.png',
      coingeckoCoinId: 'raydium',
    },
    {
      poolAddress: 'pool-weth-1',
      poolName: 'WETH / USDC',
      dex: 'orca',
      tokenAddress: '7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs',
      name: 'Wrapped Ether (Wormhole)',
      symbol: 'WETH',
      priceUsd: 2474,
      change24hPct: 0.9,
      liquidityUsd: 3_070_000,
      volume24hUsd: 5_200_000,
      poolCreatedAt: '2024-01-01T00:00:00Z',
      imageUrl: 'https://coin-images.coingecko.com/coins/images/2518/large/weth.png',
      coingeckoCoinId: 'weth',
    },
  ];

  const { tokens, filteredSpoofCount } = groupAndRankSolanaSearch(
    samplePools,
    normalizeSearchQuery('$ETH'),
  );

  assert.equal(filteredSpoofCount, 1);
  assert.equal(tokens.length, 1);
  assert.equal(tokens[0].symbol, 'WETH');
  assert.equal(tokens[0].isVerified, true);
  assert.equal(tokens[0].isWrapped, true);
});

test('computeTokenSearchRank prioritizes exact Solana mint address above symbol matches', () => {
  const mint = 'SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3';
  const mintRank = computeTokenSearchRank(
    { tokenAddress: mint, symbol: 'SKR', name: 'Seeker', isVerified: true },
    mint,
  );
  const symbolRank = computeTokenSearchRank(
    { tokenAddress: mint, symbol: 'SKR', name: 'Seeker', isVerified: true },
    'SKR',
  );
  assert.equal(mintRank, 1000);
  assert.ok(mintRank > symbolRank);
});
