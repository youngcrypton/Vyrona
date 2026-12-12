import { toUint8Array, useMobileWallet } from '@wallet-ui/react-native-kit'
import * as SecureStore from 'expo-secure-store'
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { AppState } from 'react-native'

import { isWalletCancelled } from '@/features/auth/wallet-errors'
import {
  deleteAccountData,
  requestSiwsNonce,
  sendAccountHeartbeat,
  updateAccountProfile,
  verifySiws,
  type VyronaUser,
} from '@/lib/api'

const SESSION_STORAGE_KEY = 'vyrona_session_v1'

interface StoredSession {
  token: string
  user: VyronaUser
}

interface VyronaAuthContextValue {
  token: string | null
  user: VyronaUser | null
  isRestoring: boolean
  isSigningIn: boolean
  authError: string | null
  signInWithSiws: () => Promise<boolean>
  signOut: () => Promise<void>
  updateProfile: (payload: {
    displayName?: string | null
    bio?: string | null
    avatarUrl?: string | null
    pnlOptIn?: boolean
    readReceiptsEnabled?: boolean
    lastSeenEnabled?: boolean
  }) => Promise<void>
  deleteMyAccount: () => Promise<void>
  clearError: () => void
}

const VyronaAuthContext = createContext<VyronaAuthContextValue | null>(null)

export function VyronaAuthProvider({ children }: { children: ReactNode }) {
  const { disconnect, signIn } = useMobileWallet()
  const [token, setToken] = useState<string | null>(null)
  const [user, setUser] = useState<VyronaUser | null>(null)
  const [isRestoring, setIsRestoring] = useState(true)
  const [isSigningIn, setIsSigningIn] = useState(false)
  const [authError, setAuthError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    async function restore() {
      try {
        const raw = await SecureStore.getItemAsync(SESSION_STORAGE_KEY)
        if (raw && active) {
          const parsed = JSON.parse(raw) as StoredSession
          if (parsed?.token && parsed?.user?.walletAddress) {
            setToken(parsed.token)
            setUser(parsed.user)
          }
        }
      } catch {
        // Ignore corrupted cache
      } finally {
        if (active) setIsRestoring(false)
      }
    }
    void restore()
    return () => {
      active = false
    }
  }, [])

  // Lightweight online/last-seen heartbeat on sign-in & foreground resume
  useEffect(() => {
    if (!token) return
    void sendAccountHeartbeat(token).catch(() => {})
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        void sendAccountHeartbeat(token).catch(() => {})
      }
    })
    return () => {
      sub.remove()
    }
  }, [token])

  const persistSession = useCallback(async (session: StoredSession | null) => {
    if (!session) {
      await SecureStore.deleteItemAsync(SESSION_STORAGE_KEY)
      setToken(null)
      setUser(null)
      return
    }
    await SecureStore.setItemAsync(SESSION_STORAGE_KEY, JSON.stringify(session))
    setToken(session.token)
    setUser(session.user)
  }, [])

  const signInWithSiws = useCallback(async (): Promise<boolean> => {
    setIsSigningIn(true)
    setAuthError(null)
    try {
      const challenge = await requestSiwsNonce()

      const result = await signIn({
        chainId: challenge.chainId,
        domain: challenge.domain,
        issuedAt: challenge.issuedAt,
        expirationTime: challenge.expirationTime,
        nonce: challenge.nonce,
        statement: challenge.statement,
        uri: challenge.uri,
        version: challenge.version,
      })

      // Always read address directly from resolved signIn() promise (never stale hook state)
      const signedAddress = result.account.address.toString()

      // Workaround for @wallet-ui/react-native-kit@4.4.1: convertSignInResult UTF-8 encodes
      // MWA's Base64 strings instead of Base64-decoding them (yielding 88 ASCII bytes instead of 64).
      let signatureBytes = result.signature
      let signedMessageBytes = result.signedMessage
      if (signatureBytes.length !== 64) {
        const decoder = new TextDecoder()
        signatureBytes = toUint8Array(decoder.decode(signatureBytes))
        signedMessageBytes = toUint8Array(decoder.decode(signedMessageBytes))
      }

      const verified = await verifySiws({
        input: {
          domain: challenge.domain,
          statement: challenge.statement,
          uri: challenge.uri,
          version: challenge.version,
          chainId: challenge.chainId,
          nonce: challenge.nonce,
          issuedAt: challenge.issuedAt,
          expirationTime: challenge.expirationTime,
        },
        output: {
          account: { address: signedAddress },
          signedMessage: Array.from(signedMessageBytes),
          signature: Array.from(signatureBytes),
        },
      })

      await persistSession({ token: verified.token, user: verified.user })
      return true
    } catch (err) {
      if (isWalletCancelled(err)) {
        return false
      }
      setAuthError(err instanceof Error ? err.message : 'Wallet sign-in failed')
      return false
    } finally {
      setIsSigningIn(false)
    }
  }, [persistSession, signIn])

  const signOut = useCallback(async () => {
    setAuthError(null)
    await persistSession(null)
    try {
      await disconnect()
    } catch {
      // Safe local cleanup if wallet session already cleared
    }
  }, [disconnect, persistSession])

  const updateProfile = useCallback(
    async (payload: {
      displayName?: string | null
      bio?: string | null
      avatarUrl?: string | null
      pnlOptIn?: boolean
      readReceiptsEnabled?: boolean
      lastSeenEnabled?: boolean
    }) => {
      if (!token) throw new Error('Sign in required')
      const res = await updateAccountProfile(token, payload)
      await persistSession({ token, user: res.user })
    },
    [persistSession, token],
  )

  const deleteMyAccount = useCallback(async () => {
    if (!token) throw new Error('Sign in required')
    await deleteAccountData(token)
    await persistSession(null)
    try {
      await disconnect()
    } catch {
      // Safe local cleanup
    }
  }, [disconnect, persistSession, token])

  return (
    <VyronaAuthContext.Provider
      value={{
        token,
        user,
        isRestoring,
        isSigningIn,
        authError,
        signInWithSiws,
        signOut,
        updateProfile,
        deleteMyAccount,
        clearError: () => setAuthError(null),
      }}
    >
      {children}
    </VyronaAuthContext.Provider>
  )
}

export function useVyronaAuth(): VyronaAuthContextValue {
  const ctx = useContext(VyronaAuthContext)
  if (!ctx) {
    throw new Error('useVyronaAuth must be used inside VyronaAuthProvider')
  }
  return ctx
}
