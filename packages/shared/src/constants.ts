export const VYRONA_APP_ID = 'xyz.vyrona.app';
export const VYRONA_CLUSTER_DEVNET = 'solana:devnet' as const;
export const VYRONA_CLUSTER_MAINNET = 'solana:mainnet' as const;

// Verified Solana & Seeker ecosystem addresses (NEVER .toLowerCase() base58 addresses)
export const SOLANA_NATIVE_SOL_BALANCE_ADDRESS = '11111111111111111111111111111111';
export const SOLANA_WSOL_MINT = 'So11111111111111111111111111111111111111112';

export const SEEKER_SGT_GROUP_ADDRESS = 'GT22s89nU4iWFkNXj1Bw6uYhJJWDRPpShHt4Bk8f99Te';
export const SKR_TOKEN_MINT = 'SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3';
export const SKR_STAKING_PROGRAM = 'SKRskrmtL83pcL4YqLWt6iPefDqwXQWHSw9S9vz94BZ';
export const SKR_STAKE_CONFIG = '4HQy82s9CHTv1GsYKnANHMiHfhcqesYkK6sB3RDSYyqw';
export const SKR_STAKE_VAULT = '8isViKbwhuhFhsv2t8vaFL74pKCqaFPQXo1KkeQwZbB8';
export const SKR_GUARDIAN_POOL = 'DPJ58trLsF9yPrBa2pk6UaRkvqW8hWUYjawe788WBuqr';

export const HEURISTIC_DISCLAIMER = 'Vyrona heuristic — not a CoinGecko rating';
export const MVP_SECURITY_DISCLOSURE =
  'Vyrona MVP uses TLS in transit and encrypted-at-rest cloud messaging. End-to-end encrypted 1:1 DMs (Stage 2) are planned post-MVP.';

export const COINGECKO_ATTRIBUTION = {
  marketLabel: 'Powered by Coingecko API',
  marketUrl: 'https://www.coingecko.com/en/api/?utm_source=vyrona&utm_medium=referral',
  onchainLabel: 'On-chain data provided by GeckoTerminal',
  onchainUrl: 'https://www.geckoterminal.com/?utm_source=vyrona&utm_medium=referral',
} as const;

const SOLANA_BASE58_REGEX = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export function isValidSolanaAddress(value: string): boolean {
  return SOLANA_BASE58_REGEX.test(value.trim());
}
