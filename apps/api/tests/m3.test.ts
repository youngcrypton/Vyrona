import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import {
  evaluateVyronaSafetyHeuristic,
  parseSolanaHolderBuckets,
  VYRONA_HEURISTIC_DISCLAIMER,
} from '../src/lib/heuristics.ts';

function collectTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...collectTsFiles(full));
    else if (entry.name.endsWith('.ts')) out.push(full);
  }
  return out;
}

test('Zero forbidden Enterprise CoinGecko endpoints and zero checks=no_honeypot in apps/api/src', () => {
  const forbiddenPatterns = [
    'circulating_supply_chart',
    'total_supply_chart',
    '/onchain/simple/token_price/multi',
    '/onchain/tokens/multi',
    'no_honeypot',
  ];

  const srcDir = path.resolve(import.meta.dirname, '../src');
  const files = collectTsFiles(srcDir);
  assert.ok(files.length > 0, 'Expected source files in apps/api/src');

  for (const file of files) {
    const content = fs.readFileSync(file, 'utf8');
    for (const pattern of forbiddenPatterns) {
      assert.equal(
        content.includes(pattern),
        false,
        `Forbidden pattern "${pattern}" found in ${file}`,
      );
    }
  }
});

test('Solana holder distribution uses strictly top_10, 11_20, 21_40, rest keys', () => {
  const parsed = parseSolanaHolderBuckets({
    top_10: '24.55',
    '11_20': '12.1',
    '21_40': '8.4',
    rest: '54.95',
    '11_30': '99.9', // EVM key must be ignored
  });

  assert.deepEqual(parsed, {
    top_10: 24.55,
    '11_20': 12.1,
    '21_40': 8.4,
    rest: 54.95,
  });
});

test('RWA issuers are exempt from mint/freeze authority flags while non-RWA tokens are flagged', () => {
  const rwaResult = evaluateVyronaSafetyHeuristic({
    isRwa: true,
    mintAuthority: 'yes',
    freezeAuthority: 'yes',
  });
  assert.equal(rwaResult.tier, 'rwa_regulated');
  assert.equal(rwaResult.disclaimer, VYRONA_HEURISTIC_DISCLAIMER);
  assert.equal(rwaResult.isUnvettedMetadata, false);

  const riskySolana = evaluateVyronaSafetyHeuristic({
    isRwa: false,
    isNsfw: false,
    gtScore: 35,
    gtVerified: false,
    coingeckoCoinId: null,
    mintAuthority: 'yes',
    freezeAuthority: 'yes',
    liquidityUsd: 4000,
    holderBuckets: { top_10: 68, '11_20': 10, '21_40': 5, rest: 17 },
  });
  assert.equal(riskySolana.tier, 'high_risk');
  assert.equal(riskySolana.disclaimer, VYRONA_HEURISTIC_DISCLAIMER);
  assert.equal(riskySolana.isUnvettedMetadata, true);
  assert.ok(riskySolana.flags.some((f) => f.includes('Mint authority')));
  assert.ok(riskySolana.flags.some((f) => f.includes('Freeze authority')));

  const strongSolana = evaluateVyronaSafetyHeuristic({
    isRwa: false,
    isNsfw: false,
    gtScore: 78,
    gtVerified: true,
    coingeckoCoinId: 'seeker',
    mintAuthority: 'no',
    freezeAuthority: 'no',
    liquidityUsd: 500_000,
    holderBuckets: { top_10: 22, '11_20': 10, '21_40': 8, rest: 60 },
  });
  assert.equal(strongSolana.tier, 'low_risk');
  assert.equal(strongSolana.disclaimer, VYRONA_HEURISTIC_DISCLAIMER);
  assert.equal(strongSolana.isUnvettedMetadata, false);
});
