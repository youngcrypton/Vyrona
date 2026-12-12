import { AccountRole, address as toAddress, type Instruction } from '@solana/kit'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { useState } from 'react'

import { useVyronaAuth } from '@/features/auth/auth-context'
import { isWalletCancelled } from '@/features/auth/wallet-errors'
import {
  findRecentDevnetSignature,
  isSessionClosedError,
} from '@/features/solana/session-recovery'
import { confirmDevnetTip } from '@/lib/api'

const SYSTEM_PROGRAM_ADDRESS = toAddress('11111111111111111111111111111111')

function buildSystemTransferInstruction(
  fromWallet: string,
  toWallet: string,
  lamports: bigint,
): Instruction {
  // SystemProgram::Transfer = u32 little-endian discriminator (2) + u64 little-endian lamports
  const data = new Uint8Array(12)
  const view = new DataView(data.buffer)
  view.setUint32(0, 2, true)
  view.setBigUint64(4, lamports, true)

  return {
    programAddress: SYSTEM_PROGRAM_ADDRESS,
    accounts: [
      { address: toAddress(fromWallet), role: AccountRole.WRITABLE_SIGNER },
      { address: toAddress(toWallet), role: AccountRole.WRITABLE },
    ],
    data,
  }
}

export function useDevnetTip() {
  const { account, connect, sendTransactions } = useMobileWallet()
  const { token, user } = useVyronaAuth()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function sendDevnetTip(params: {
    roomId: string
    recipientWallet: string
    amountSol: number
    note?: string
  }): Promise<{ cancelled?: boolean; txSignature?: string }> {
    if (!token || !user) {
      setError('Sign in with Solana (SIWS) first.')
      return {}
    }

    setBusy(true)
    setError(null)
    try {
      let senderAddress = account?.address.toString() ?? user.walletAddress
      if (!account) {
        const connected = await connect()
        senderAddress = connected.address.toString()
      }

      const lamports = BigInt(Math.round(params.amountSol * 1_000_000_000))
      const ix = buildSystemTransferInstruction(senderAddress, params.recipientWallet, lamports)
      const startedAtSec = Math.floor(Date.now() / 1000)

      let txSignature: string | null = null
      try {
        txSignature = await sendTransactions([ix])
      } catch (txErr) {
        if (isWalletCancelled(txErr)) {
          return { cancelled: true }
        }
        if (isSessionClosedError(txErr)) {
          // Dropped session: NEVER auto-retry blindly; check Devnet fee-payer signatures onchain first
          const recovered = await findRecentDevnetSignature(senderAddress, startedAtSec)
          if (!recovered) {
            setError(
              'Wallet session closed before returning a signature, and no recent Devnet transaction was found. Check your wallet before retrying.',
            )
            return {}
          }
          txSignature = recovered
        } else {
          throw txErr
        }
      }

      if (!txSignature) {
        throw new Error('Transaction did not return a signature.')
      }

      await confirmDevnetTip(token, {
        roomId: params.roomId,
        recipientWallet: params.recipientWallet,
        amountLamports: lamports.toString(),
        txSignature,
        note: params.note?.trim() || undefined,
      })

      return { txSignature }
    } catch (err) {
      if (isWalletCancelled(err)) {
        return { cancelled: true }
      }
      setError(err instanceof Error ? err.message : 'Devnet SOL tip failed')
      return {}
    } finally {
      setBusy(false)
    }
  }

  return {
    busy,
    error,
    clearError: () => setError(null),
    sendDevnetTip,
  }
}
