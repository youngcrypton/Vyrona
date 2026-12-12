const SOLANA_BASE58_REGEX = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/
const SOLANA_INLINE_REGEX = /[1-9A-HJ-NP-Za-km-z]{32,44}/g

export interface ParsedSolanaQr {
  address: string
  kind: 'solana_pay_spl' | 'solana_uri' | 'raw_address' | 'url_address'
}

/**
 * Extracts a case-sensitive Solana base58 address from:
 * - Raw mint/wallet addresses
 * - Solana Pay URIs (prioritizing ?spl-token=<mint> if present)
 * - Explorer / GeckoTerminal / Birdeye URLs
 */
export function parseSolanaQrPayload(raw: string): ParsedSolanaQr | null {
  const trimmed = raw.trim()
  if (!trimmed) return null

  if (SOLANA_BASE58_REGEX.test(trimmed)) {
    return { address: trimmed, kind: 'raw_address' }
  }

  if (trimmed.toLowerCase().startsWith('solana:')) {
    const withoutScheme = trimmed.slice('solana:'.length)
    const [addrPart, queryPart] = withoutScheme.split('?')
    if (queryPart) {
      const params = new URLSearchParams(queryPart)
      const splMint = params.get('spl-token')?.trim()
      if (splMint && SOLANA_BASE58_REGEX.test(splMint)) {
        return { address: splMint, kind: 'solana_pay_spl' }
      }
    }
    const cleanAddr = addrPart?.trim() ?? ''
    if (SOLANA_BASE58_REGEX.test(cleanAddr)) {
      return { address: cleanAddr, kind: 'solana_uri' }
    }
  }

  const candidates = trimmed.match(SOLANA_INLINE_REGEX)
  if (candidates) {
    for (const c of candidates) {
      if (SOLANA_BASE58_REGEX.test(c)) {
        return { address: c, kind: 'url_address' }
      }
    }
  }

  return null
}
