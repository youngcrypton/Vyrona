import assert from 'node:assert/strict';
import { test } from 'node:test';

function buildDailySeedKey(prefix: string, id: string, date = new Date()): string {
  const day = date.toISOString().slice(0, 10);
  return `${prefix}:${id}:${day}`;
}

const SOLANA_BASE58_REGEX = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

function validateAlertInputLocal(body: {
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
  if (body.assetType === 'solana_token' && (!body.tokenAddress || !SOLANA_BASE58_REGEX.test(body.tokenAddress))) {
    return 'Valid Solana base58 tokenAddress is required for solana_token alerts.';
  }
  if (body.assetType === 'rwa' && !body.coingeckoId?.trim()) {
    return 'coingeckoId is required for rwa alerts.';
  }
  if (!body.symbol?.trim()) return 'symbol is required.';
  if (!body.condition || !['price_above', 'price_below', 'liquidity_drop_pct'].includes(body.condition)) {
    return 'condition must be price_above, price_below, or liquidity_drop_pct.';
  }
  const threshold = Number(body.thresholdValue);
  if (!Number.isFinite(threshold) || threshold <= 0) return 'thresholdValue must be positive.';
  if (body.condition === 'liquidity_drop_pct' && threshold >= 100) {
    return 'liquidity_drop_pct threshold must be between 1 and 99.';
  }
  return null;
}

test('Daily seeder idempotency key is deterministic per asset & UTC day', () => {
  const fixedDate = new Date('2026-12-13T10:00:00Z');
  const k1 = buildDailySeedKey('pulse-trending', 'SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3', fixedDate);
  const k2 = buildDailySeedKey('pulse-trending', 'SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3', fixedDate);
  assert.equal(k1, k2);
  assert.equal(k1, 'pulse-trending:SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3:2026-12-13');
});

test('Alert input validation enforces base58 addresses and valid thresholds', () => {
  assert.equal(
    validateAlertInputLocal({
      assetType: 'solana_token',
      tokenAddress: 'SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3',
      symbol: 'SKR',
      condition: 'price_above',
      thresholdValue: 0.02,
    }),
    null,
  );
  assert.ok(
    validateAlertInputLocal({
      assetType: 'solana_token',
      tokenAddress: '0xNotSolana',
      symbol: 'SKR',
      condition: 'price_above',
      thresholdValue: 0.02,
    }),
  );
  assert.ok(
    validateAlertInputLocal({
      assetType: 'solana_token',
      tokenAddress: 'SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3',
      symbol: 'SKR',
      condition: 'liquidity_drop_pct',
      thresholdValue: 120,
    }),
  );
});
