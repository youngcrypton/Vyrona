import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getAddressDecoder, getBase58Decoder } from '@solana/kit';
import {
  computeAlphaCallRoiPct,
  extractDetachedEd25519Signature,
  verifySolanaEd25519Signature,
} from '../src/lib/ed25519.ts';
import {
  filterSolanaWalletBalances,
  NATIVE_SOL_BALANCE_ADDRESS,
} from '../src/lib/walletFilter.ts';

test('Ed25519 alpha call verification handles both MWA concatenated and detached 64-byte signatures', async () => {
  const kp = (await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify'])) as CryptoKeyPair;
  const pubRaw = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
  const walletAddress = getAddressDecoder().decode(pubRaw).toString();

  const payload = `VYRONA_ALPHA_CALL_V1\nwallet:${walletAddress}\ndirection:BULLISH\nthesis:Strong liquidity growth`;
  const msgBytes = new TextEncoder().encode(payload);
  const rawSig = new Uint8Array(await crypto.subtle.sign('Ed25519', kp.privateKey, msgBytes));

  // Simulate MWA signMessages concatenated return: message || 64-byte signature
  const mwaConcatenated = new Uint8Array(msgBytes.length + rawSig.length);
  mwaConcatenated.set(msgBytes, 0);
  mwaConcatenated.set(rawSig, msgBytes.length);

  const extractedFromMwa = extractDetachedEd25519Signature(mwaConcatenated);
  assert.equal(extractedFromMwa.length, 64);

  const extractedFromDetached = extractDetachedEd25519Signature(rawSig);
  assert.equal(extractedFromDetached.length, 64);

  const sigBase58 = getBase58Decoder().decode(extractedFromMwa);
  const ok = await verifySolanaEd25519Signature({
    walletAddress,
    messageUtf8: payload,
    signatureBase58: sigBase58,
  });
  assert.equal(ok, true);

  // Tampered message must fail
  const tampered = await verifySolanaEd25519Signature({
    walletAddress,
    messageUtf8: payload + ' tampered',
    signatureBase58: sigBase58,
  });
  assert.equal(tampered, false);
});

test('Alpha call ROI math handles bullish, bearish, and watch calls cleanly', () => {
  assert.equal(
    computeAlphaCallRoiPct({ direction: 'bullish', entryPriceUsd: 1.0, currentPriceUsd: 1.25 }),
    25,
  );
  assert.equal(
    computeAlphaCallRoiPct({ direction: 'bearish', entryPriceUsd: 1.0, currentPriceUsd: 0.8 }),
    20,
  );
  assert.equal(
    computeAlphaCallRoiPct({ direction: 'watch', entryPriceUsd: 2.0, currentPriceUsd: 1.5 }),
    -25,
  );
});

test('Solana wallet balance filter preserves native SOL, falls back to balance_raw, excludes <$10K liq & <$1 dust & null USD', () => {
  const result = filterSolanaWalletBalances([
    {
      address: NATIVE_SOL_BALANCE_ADDRESS,
      balance: null,
      balance_raw: '2500000000', // 2.5 SOL
      decimals: 9,
      name: 'Solana',
      symbol: 'SOL',
      token_type: 'native',
      price_usd: '150',
      value_usd: '375',
      total_reserve_in_usd: null,
      h24_price_change_percentage: '2.5',
    },
    {
      address: 'SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3',
      balance: '10000',
      balance_raw: '10000000000',
      decimals: 6,
      name: 'Seeker',
      symbol: 'SKR',
      token_type: 'spl',
      price_usd: '0.0089',
      value_usd: '89',
      total_reserve_in_usd: '500000',
      h24_price_change_percentage: '3.1',
    },
    {
      address: 'LowLiqMint111111111111111111111111111111111',
      balance: '100',
      balance_raw: '100',
      decimals: 0,
      name: 'Illiquid',
      symbol: 'ILLIQ',
      token_type: 'spl',
      price_usd: '5',
      value_usd: '500',
      total_reserve_in_usd: '4000', // < $10K must be excluded
      h24_price_change_percentage: null,
    },
    {
      address: 'DustMint11111111111111111111111111111111111',
      balance: '1',
      balance_raw: '1',
      decimals: 0,
      name: 'Dust',
      symbol: 'DUST',
      token_type: 'spl',
      price_usd: '0.5',
      value_usd: '0.5', // < $1 dust must be excluded
      total_reserve_in_usd: '100000',
      h24_price_change_percentage: null,
    },
    {
      address: 'UnpricedMint1111111111111111111111111111111',
      balance: '50',
      balance_raw: '50',
      decimals: 0,
      name: 'Unpriced',
      symbol: 'NULL',
      token_type: 'spl',
      price_usd: null,
      value_usd: null, // null value_usd must stay unpriced
      total_reserve_in_usd: '100000',
      h24_price_change_percentage: null,
    },
  ]);

  assert.equal(result.filteredTotalUsd, 464); // 375 + 89
  assert.equal(result.excludedCount, 3);
  assert.equal(result.holdings[0].balance, 2.5);
  assert.equal(result.holdings[4].valueUsd, null);
});
