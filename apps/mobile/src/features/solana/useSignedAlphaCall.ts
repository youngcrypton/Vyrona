import { getBase58Decoder } from '@solana/kit'
import { getAddMemoInstruction } from '@solana-program/memo'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { useState } from 'react'

import { useVyronaAuth } from '@/features/auth/auth-context'
import { isWalletCancelled } from '@/features/auth/wallet-errors'
import {
  findRecentDevnetSignature,
  isSessionClosedError,
} from '@/features/solana/session-recovery'
import { createSignedAlphaCall, type AlphaCallDTO } from '@/lib/api'

export function useSignedAlphaCall() {
  const { account, connect, sendTransactions, signMessages } = useMobileWallet()
  const { token, user } = useVyronaAuth()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submitAlphaCall(params: {
    roomId: string
    assetType: 'solana_token' | 'rwa'
    tokenAddress?: string | null
    coingeckoId?: string | null
    symbol: string
    direction: 'bullish' | 'bearish' | 'watch'
    thesis: string
    includeMemoProof: boolean
  }): Promise<{ cancelled?: boolean; alphaCall?: AlphaCallDTO }> {
    if (!token || !user) {
      setError('Sign in with Solana (SIWS) first.')
      return {}
    }

    setBusy(true)
    setError(null)
    try {
      const walletAddress = user.walletAddress
      const assetRef =
        params.assetType === 'solana_token' ? params.tokenAddress ?? '' : params.coingeckoId ?? ''
      const ts = new Date().toISOString()

      const canonicalPayload = [
        'VYRONA_ALPHA_CALL_V1',
        `wallet:${walletAddress}`,
        `room:${params.roomId}`,
        `asset:${params.assetType}:${assetRef}`,
        `symbol:${params.symbol}`,
        `direction:${params.direction.toUpperCase()}`,
        `thesis:${params.thesis.trim()}`,
        `ts:${ts}`,
      ].join('\n')

      // Mandatory MWA rule: signMessages MUST receive Uint8Array via new TextEncoder().encode(...)
      const payloadBytes = new TextEncoder().encode(canonicalPayload)
      const signedPayload = await signMessages(payloadBytes)
      if (!signedPayload || signedPayload.length < 64) {
        throw new Error('Wallet did not return a valid Ed25519 signature.')
      }

      // MWA 2.0 returns message || 64-byte signature concatenated; handle both concatenated and detached 64-byte
      const detachedSigBytes =
        signedPayload.length === 64
          ? signedPayload
          : signedPayload.slice(signedPayload.length - 64)
      const signatureBase58 = getBase58Decoder().decode(detachedSigBytes)

      // Optional Devnet Memo proof transaction
      let memoTxSignature: string | null = null
      if (params.includeMemoProof) {
        if (!account) {
          await connect()
        }
        const startedAtSec = Math.floor(Date.now() / 1000)
        const memoText = `Vyrona ${params.direction.toUpperCase()} $${params.symbol} | sig:${signatureBase58.slice(0, 16)}`
        const memoIx = getAddMemoInstruction({ memo: memoText })
        try {
          memoTxSignature = await sendTransactions([memoIx])
        } catch (memoErr) {
          if (isWalletCancelled(memoErr)) {
            // User declined optional on-chain memo; proceed with off-chain Ed25519 signed call
            memoTxSignature = null
          } else if (isSessionClosedError(memoErr)) {
            // Never auto-retry blindly: check Devnet fee-payer signatures first
            memoTxSignature = await findRecentDevnetSignature(walletAddress, startedAtSec)
          } else {
            throw memoErr
          }
        }
      }

      const res = await createSignedAlphaCall(token, {
        roomId: params.roomId,
        assetType: params.assetType,
        tokenAddress: params.tokenAddress ?? undefined,
        coingeckoId: params.coingeckoId ?? undefined,
        direction: params.direction,
        thesis: params.thesis.trim(),
        signedPayload: canonicalPayload,
        signatureBase58,
        memoTxSignature: memoTxSignature ?? undefined,
      })

      return { alphaCall: res.alphaCall }
    } catch (err) {
      if (isWalletCancelled(err)) {
        return { cancelled: true }
      }
      setError(err instanceof Error ? err.message : 'Could not post signed alpha call')
      return {}
    } finally {
      setBusy(false)
    }
  }

  return {
    busy,
    error,
    clearError: () => setError(null),
    submitAlphaCall,
  }
}
