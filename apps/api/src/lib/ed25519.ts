import { address as toSolanaAddress, getAddressEncoder, getBase58Encoder } from '@solana/kit';

/**
 * MWA signMessages returns `message || 64-byte signature` concatenated,
 * whereas some signers return a detached 64-byte signature.
 */
export function extractDetachedEd25519Signature(signedPayload: Uint8Array): Uint8Array {
  if (signedPayload.length === 64) {
    return signedPayload;
  }
  if (signedPayload.length > 64) {
    return signedPayload.slice(signedPayload.length - 64);
  }
  throw new Error('Signed payload is shorter than 64 bytes.');
}

export async function verifySolanaEd25519Signature(params: {
  walletAddress: string;
  messageUtf8: string;
  signatureBase58: string;
}): Promise<boolean> {
  try {
    const pubKeyBytes = new Uint8Array(
      getAddressEncoder().encode(toSolanaAddress(params.walletAddress)),
    );
    const sigBytes = new Uint8Array(getBase58Encoder().encode(params.signatureBase58));
    if (pubKeyBytes.length !== 32 || sigBytes.length !== 64) {
      return false;
    }

    const cryptoKey = await crypto.subtle.importKey(
      'raw',
      pubKeyBytes,
      { name: 'Ed25519' },
      false,
      ['verify'],
    );

    const msgBytes = new TextEncoder().encode(params.messageUtf8);
    return await crypto.subtle.verify('Ed25519', cryptoKey, sigBytes, msgBytes);
  } catch {
    return false;
  }
}

export function computeAlphaCallRoiPct(params: {
  direction: 'bullish' | 'bearish' | 'watch';
  entryPriceUsd: number;
  currentPriceUsd: number;
}): number | null {
  if (!Number.isFinite(params.entryPriceUsd) || params.entryPriceUsd <= 0) return null;
  if (!Number.isFinite(params.currentPriceUsd) || params.currentPriceUsd < 0) return null;
  const rawPct = ((params.currentPriceUsd - params.entryPriceUsd) / params.entryPriceUsd) * 100;
  const directed = params.direction === 'bearish' ? -rawPct : rawPct;
  return Number(directed.toFixed(2));
}
