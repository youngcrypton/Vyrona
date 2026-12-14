import { address as toSolanaAddress, getAddressEncoder } from '@solana/kit';
import { verifySignIn } from '@solana/wallet-standard-util';
import type { SolanaSignInInput, SolanaSignInOutput } from '@solana/wallet-standard-features';

export interface SiwsChallenge {
  nonce: string;
  domain: string;
  statement: string;
  uri: string;
  issuedAt: string;
  expirationTime: string;
  chainId: 'solana:mainnet' | 'solana:devnet';
  version: '1';
}

export interface SerializedSiwsVerifyRequest {
  input: SolanaSignInInput;
  output: {
    account: {
      address: string;
      publicKey?: number[];
    };
    signedMessage: number[];
    signature: number[];
  };
}

export function generateNonceHex(byteLength = 16): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function buildSiwsChallenge(domain: string, nowMs = Date.now()): SiwsChallenge {
  const issuedAt = new Date(nowMs).toISOString();
  const expirationTime = new Date(nowMs + 5 * 60 * 1000).toISOString();
  return {
    nonce: generateNonceHex(16),
    domain,
    statement: 'Sign in to Vyrona — Seeker Crypto Intelligence Messenger.',
    uri: `https://${domain}`,
    issuedAt,
    expirationTime,
    chainId: 'solana:mainnet',
    version: '1',
  };
}

export function verifySiwsSignaturePayload(params: {
  expectedDomain: string;
  expectedNonce: string;
  request: SerializedSiwsVerifyRequest;
  nowMs?: number;
}): { ok: true; walletAddress: string } | { ok: false; reason: string } {
  const { expectedDomain, expectedNonce, request, nowMs = Date.now() } = params;
  const { input, output } = request;

  if (!input || !output || !output.account?.address) {
    return { ok: false, reason: 'Missing SIWS input or output account address.' };
  }

  if (input.domain !== expectedDomain) {
    return { ok: false, reason: `SIWS domain mismatch (expected ${expectedDomain}).` };
  }

  if (input.nonce !== expectedNonce) {
    return { ok: false, reason: 'SIWS nonce mismatch.' };
  }

  if (input.expirationTime) {
    const expMs = Date.parse(input.expirationTime);
    if (!Number.isFinite(expMs) || expMs <= nowMs) {
      return { ok: false, reason: 'SIWS challenge has expired.' };
    }
  }

  if (input.address && input.address !== output.account.address) {
    return { ok: false, reason: 'Signed account address does not match input address.' };
  }

  let publicKeyBytes: Uint8Array;
  try {
    const addr = toSolanaAddress(output.account.address);
    const derived = new Uint8Array(getAddressEncoder().encode(addr));
    if (output.account.publicKey && output.account.publicKey.length === 32) {
      publicKeyBytes = new Uint8Array(output.account.publicKey);
      for (let i = 0; i < 32; i++) {
        if (publicKeyBytes[i] !== derived[i]) {
          return { ok: false, reason: 'Provided publicKey bytes do not match wallet address.' };
        }
      }
    } else {
      publicKeyBytes = derived;
    }
  } catch {
    return { ok: false, reason: 'Invalid Solana base58 wallet address.' };
  }

  const signedMessage = new Uint8Array(output.signedMessage ?? []);
  const signature = new Uint8Array(output.signature ?? []);
  if (signedMessage.length === 0 || signature.length !== 64) {
    return { ok: false, reason: 'Invalid signedMessage or Ed25519 signature length.' };
  }

  const standardOutput: SolanaSignInOutput = {
    account: {
      address: output.account.address,
      publicKey: publicKeyBytes,
      chains: ['solana:devnet', 'solana:mainnet'],
      features: ['solana:signIn'],
    },
    signedMessage,
    signature,
  };

  const valid = verifySignIn(input, standardOutput);
  if (!valid) {
    return { ok: false, reason: 'Cryptographic SIWS signature verification failed.' };
  }

  return { ok: true, walletAddress: output.account.address };
}
