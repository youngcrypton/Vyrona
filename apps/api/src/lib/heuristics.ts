export const VYRONA_HEURISTIC_DISCLAIMER = 'Vyrona heuristic — not a CoinGecko rating';

export interface SolanaHolderBuckets {
  top_10: number | null;
  '11_20': number | null;
  '21_40': number | null;
  rest: number | null;
}

export interface VyronaSafetyHeuristic {
  tier: 'low_risk' | 'caution' | 'high_risk' | 'rwa_regulated';
  label: string;
  disclaimer: string;
  flags: string[];
  isUnvettedMetadata: boolean;
}

function parsePct(val: string | number | null | undefined): number | null {
  if (val === null || val === undefined || val === '') return null;
  const n = typeof val === 'number' ? val : Number(val);
  return Number.isFinite(n) ? Number(n.toFixed(2)) : null;
}

/**
 * Solana holder distribution keys on CoinGecko are strictly:
 * top_10, 11_20, 21_40, rest (NOT 11_30 / 31_50).
 */
export function parseSolanaHolderBuckets(
  dist: Record<string, string> | undefined | null,
): SolanaHolderBuckets {
  return {
    top_10: parsePct(dist?.top_10),
    '11_20': parsePct(dist?.['11_20']),
    '21_40': parsePct(dist?.['21_40']),
    rest: parsePct(dist?.rest),
  };
}

export function isActiveAuthority(val: string | null | undefined): boolean {
  if (!val) return false;
  const clean = val.trim().toLowerCase();
  return clean !== '' && clean !== 'no' && clean !== 'false' && clean !== 'null' && clean !== 'revoked' && clean !== 'none';
}

export function evaluateVyronaSafetyHeuristic(params: {
  isRwa: boolean;
  isNsfw?: boolean | null;
  gtScore?: number | null;
  gtVerified?: boolean | null;
  coingeckoCoinId?: string | null;
  mintAuthority?: string | null;
  freezeAuthority?: string | null;
  liquidityUsd?: number | null;
  holderBuckets?: SolanaHolderBuckets;
}): VyronaSafetyHeuristic {
  const isUnvettedMetadata = !params.gtVerified && !params.coingeckoCoinId && !params.isRwa;

  // Regulated RWA / tokenized stocks intentionally retain mint & freeze authorities.
  if (params.isRwa) {
    return {
      tier: 'rwa_regulated',
      label: 'RWA Issuer Controls',
      disclaimer: VYRONA_HEURISTIC_DISCLAIMER,
      flags: ['Regulated RWA issuer — mint/freeze authority controls are expected and not flagged as rug risk.'],
      isUnvettedMetadata: false,
    };
  }

  const flags: string[] = [];
  let riskScore = 0;

  const isVerifiedEcosystemToken =
    Boolean(params.gtVerified || params.coingeckoCoinId) &&
    (params.gtScore === null || params.gtScore === undefined || params.gtScore >= 60) &&
    (params.liquidityUsd === null || params.liquidityUsd === undefined || params.liquidityUsd >= 50_000);

  if (params.isNsfw) {
    flags.push('Flagged NSFW by GeckoTerminal metadata');
    riskScore += 3;
  }

  // Verified CoinGecko/GeckoTerminal ecosystem tokens (e.g. SKR, USDC, USDT) intentionally
  // manage mint/freeze authorities without being rug risks; show authority state neutrally instead.
  if (isActiveAuthority(params.mintAuthority) && !isVerifiedEcosystemToken) {
    flags.push('Mint authority active');
    riskScore += 2;
  }

  if (isActiveAuthority(params.freezeAuthority) && !isVerifiedEcosystemToken) {
    flags.push('Freeze authority active');
    riskScore += 2;
  }

  if (params.liquidityUsd !== null && params.liquidityUsd !== undefined && params.liquidityUsd < 10_000) {
    flags.push('Low liquidity (< $10K)');
    riskScore += 2;
  }

  if (params.gtScore !== null && params.gtScore !== undefined && params.gtScore < 50) {
    flags.push(`Low GT Score (${params.gtScore.toFixed(0)}/100)`);
    riskScore += 2;
  }

  const top10 = params.holderBuckets?.top_10;
  if (top10 !== null && top10 !== undefined && top10 >= 50) {
    flags.push(`Concentrated Top 10 holders (${top10.toFixed(1)}%)`);
    riskScore += 1;
  }

  if (isUnvettedMetadata) {
    flags.push('Unvetted token metadata (not GT-verified or CoinGecko-listed)');
    riskScore += 1;
  }

  if (riskScore >= 4) {
    return {
      tier: 'high_risk',
      label: 'High Risk',
      disclaimer: VYRONA_HEURISTIC_DISCLAIMER,
      flags,
      isUnvettedMetadata,
    };
  }

  if (riskScore >= 2) {
    return {
      tier: 'caution',
      label: 'Caution',
      disclaimer: VYRONA_HEURISTIC_DISCLAIMER,
      flags,
      isUnvettedMetadata,
    };
  }

  return {
    tier: 'low_risk',
    label: 'Strong Signals',
    disclaimer: VYRONA_HEURISTIC_DISCLAIMER,
    flags: flags.length > 0 ? flags : ['No major authority or liquidity red flags detected'],
    isUnvettedMetadata,
  };
}
