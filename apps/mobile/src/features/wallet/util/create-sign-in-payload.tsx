import { Account, type SignInPayload, type SolanaClusterId } from '@wallet-ui/react-native-kit'

import { ENV } from '@/config/env'
import { WalletSignInSession } from '@/features/wallet/util/create-sign-in-session'

export const APP_DOMAIN = ENV.appDomain
export const APP_URI = ENV.appIdentityUri
export const EXPIRES_AT_SECONDS = 120

export function createSignInPayload({
  account,
  cluster,
  session,
  statement,
}: {
  account: Account
  cluster: SolanaClusterId
  session: WalletSignInSession
  statement: string
}): SignInPayload {
  const issuedAt = session.issuedAt.toISOString()

  return {
    address: account.address.toString(),
    chainId: cluster,
    domain: APP_DOMAIN,
    expirationTime: new Date(session.issuedAt.getTime() + EXPIRES_AT_SECONDS * 1000).toISOString(),
    issuedAt,
    nonce: session.nonce,
    notBefore: issuedAt,
    requestId: session.requestId,
    statement,
    uri: APP_URI,
    version: '1',
  }
}
