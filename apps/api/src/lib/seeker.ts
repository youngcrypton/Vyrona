import { address as toSolanaAddress, createSolanaRpc } from '@solana/kit';
import { getPrimarySkrDomain } from '@solana-mobile/skr-domain';
import { getSeekerGenesisTokens } from '@solana-mobile/skr-genesis-token';
import type { Env } from '../types';

export interface SeekerIdentityCheck {
  skrDomain: string | null;
  sgtMints: string[];
}

export function pickUnclaimedSgtMint(
  candidateMints: string[],
  claimedByOtherWallets: ReadonlySet<string>,
): string | null {
  for (const mint of candidateMints) {
    if (!claimedByOtherWallets.has(mint)) {
      return mint;
    }
  }
  return null;
}

export async function lookupMainnetSeekerIdentity(
  env: Env,
  walletAddress: string,
): Promise<SeekerIdentityCheck> {
  const rpcUrl = env.SOLANA_MAINNET_RPC_URL || 'https://api.mainnet-beta.solana.com';
  const rpc = createSolanaRpc(rpcUrl);
  const owner = toSolanaAddress(walletAddress);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);

  try {
    const [skrResult, sgtResult] = await Promise.allSettled([
      getPrimarySkrDomain(rpc, owner, { abortSignal: controller.signal }),
      getSeekerGenesisTokens(rpc, owner, { abortSignal: controller.signal }),
    ]);

    const skrDomain = skrResult.status === 'fulfilled' ? skrResult.value : null;
    const sgtMints =
      sgtResult.status === 'fulfilled' ? sgtResult.value.map((t) => t.mint.toString()) : [];

    return { skrDomain, sgtMints };
  } finally {
    clearTimeout(timeout);
  }
}
