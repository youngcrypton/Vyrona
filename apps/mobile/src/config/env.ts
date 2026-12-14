const rawApiUrl = (process.env.EXPO_PUBLIC_API_URL ?? 'https://vyrona-web.pages.dev').replace(/\/$/, '')
const rawIdentityUri = (process.env.EXPO_PUBLIC_APP_IDENTITY_URI ?? 'https://vyrona-web.pages.dev').replace(/\/$/, '')
const rawDevnetRpc = process.env.EXPO_PUBLIC_SOLANA_DEVNET_RPC_URL ?? 'https://api.devnet.solana.com'
const rawMainnetRpc = process.env.EXPO_PUBLIC_SOLANA_MAINNET_RPC_URL ?? 'https://api.mainnet-beta.solana.com'

function extractHostname(url: string): string {
  try {
    return new URL(url).hostname
  } catch {
    return 'vyrona-web.pages.dev'
  }
}

export const ENV = {
  apiUrl: rawApiUrl,
  appIdentityUri: rawIdentityUri,
  // MWA AppIdentity.icon MUST be a relative path (never an absolute http(s):// URL)
  appIdentityIcon: 'favicon.png',
  appDomain: extractHostname(rawIdentityUri),
  solanaDevnetRpcUrl: rawDevnetRpc,
  solanaMainnetRpcUrl: rawMainnetRpc,
  supabaseUrl: process.env.EXPO_PUBLIC_SUPABASE_URL ?? '',
  supabaseAnonKey: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '',
} as const
