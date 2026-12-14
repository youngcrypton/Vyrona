import { ENV } from '@/config/env'

export function isSessionClosedError(error: unknown): boolean {
  if (!error) return false
  const text = (
    error instanceof Error
      ? `${error.name} ${error.message}`
      : typeof error === 'object' && error !== null
        ? JSON.stringify(error)
        : String(error)
  ).toLowerCase()

  return (
    text.includes('session-closed') ||
    text.includes('session_closed') ||
    text.includes('session closed') ||
    text.includes('local association closed') ||
    text.includes('error_session_closed')
  )
}

/**
 * MWA dropped-session safety rule:
 * After signAndSendTransactions throws session-closed, NEVER auto-retry blindly.
 * Poll the fee payer's recent Devnet signatures to check if the wallet already submitted it.
 */
export async function findRecentDevnetSignature(
  feePayerAddress: string,
  startedAtUnixSec: number,
): Promise<string | null> {
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const res = await fetch(ENV.solanaMainnetRpcUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'getSignaturesForAddress',
          params: [feePayerAddress, { limit: 5 }],
        }),
      })

      if (res.ok) {
        const json = (await res.json()) as {
          result?: Array<{ signature: string; blockTime: number | null; err: unknown }>
        }
        const match = (json.result ?? []).find(
          (item) =>
            item.err === null &&
            item.blockTime !== null &&
            item.blockTime >= startedAtUnixSec - 5,
        )
        if (match?.signature) {
          return match.signature
        }
      }
    } catch {
      // Transient RPC error; continue checking until window finishes
    }

    await new Promise((r) => setTimeout(r, 1500))
  }
  return null
}
