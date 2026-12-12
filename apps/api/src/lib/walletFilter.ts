function parseFiniteNumber(val: string | number | null | undefined): number | null {
  if (val === null || val === undefined || val === '') return null;
  const num = typeof val === 'number' ? val : Number(val);
  return Number.isFinite(num) ? num : null;
}

export const NATIVE_SOL_BALANCE_ADDRESS = '11111111111111111111111111111111';
export const WALLET_PNL_DISCLAIMER =
  'Wallet PnL covers on-chain DEX trades only (wallet transfers have zero cost basis).';

export interface RawWalletBalanceItem {
  address: string;
  balance: string | null;
  balance_raw: string;
  decimals: number;
  name: string;
  symbol: string;
  token_type: string;
  price_usd: string | null;
  value_usd: string | null;
  total_reserve_in_usd: string | null;
  h24_price_change_percentage: string | null;
}

export interface FilteredHolding {
  address: string;
  name: string;
  symbol: string;
  tokenType: string;
  balance: number;
  priceUsd: number | null;
  valueUsd: number | null;
  liquidityUsd: number | null;
  change24hPct: number | null;
  includedInTotal: boolean;
  excludeReason: string | null;
}

/**
 * Enforces mandatory CoinGecko Solana wallet quirks:
 * - Native SOL = 11111111111111111111111111111111 (always included if >= $1)
 * - If balance is null, fall back to balance_raw / 10^decimals
 * - Leave value_usd: null unpriced (never $0)
 * - Filter <$10K liquidity (for non-native SPL) and <$1 dust from portfolio totals
 */
export function filterSolanaWalletBalances(rawBalances: RawWalletBalanceItem[]): {
  filteredTotalUsd: number;
  excludedCount: number;
  holdings: FilteredHolding[];
} {
  let filteredTotalUsd = 0;
  let excludedCount = 0;

  const holdings: FilteredHolding[] = rawBalances.map((item) => {
    const isNativeSol =
      item.address === NATIVE_SOL_BALANCE_ADDRESS || item.token_type.toLowerCase() === 'native';

    const parsedBal = parseFiniteNumber(item.balance);
    const fallbackBal =
      parsedBal !== null
        ? parsedBal
        : Number(item.balance_raw || '0') / Math.pow(10, item.decimals || 0);

    const priceUsd = parseFiniteNumber(item.price_usd);
    const valueUsd = parseFiniteNumber(item.value_usd);
    const liquidityUsd = parseFiniteNumber(item.total_reserve_in_usd);
    const change24hPct = parseFiniteNumber(item.h24_price_change_percentage);

    let includedInTotal = true;
    let excludeReason: string | null = null;

    if (valueUsd === null) {
      includedInTotal = false;
      excludeReason = 'Unpriced (value_usd: null)';
    } else if (valueUsd < 1) {
      includedInTotal = false;
      excludeReason = 'Dust (< $1)';
    } else if (!isNativeSol && (liquidityUsd === null || liquidityUsd < 10_000)) {
      includedInTotal = false;
      excludeReason = 'Low liquidity (< $10K)';
    }

    if (includedInTotal && valueUsd !== null) {
      filteredTotalUsd += valueUsd;
    } else {
      excludedCount += 1;
    }

    return {
      address: item.address,
      name: item.name,
      symbol: item.symbol,
      tokenType: item.token_type,
      balance: Number.isFinite(fallbackBal) ? fallbackBal : 0,
      priceUsd,
      valueUsd,
      liquidityUsd,
      change24hPct,
      includedInTotal,
      excludeReason,
    };
  });

  return {
    filteredTotalUsd: Number(filteredTotalUsd.toFixed(2)),
    excludedCount,
    holdings,
  };
}
