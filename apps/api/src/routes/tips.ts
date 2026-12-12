import { Hono } from 'hono';
import { broadcastRealtime, createSupabaseAdmin } from '../lib/supabase';
import { requireAuth } from '../middleware/auth';
import { isValidSolanaAddress, type AppVariables, type Env } from '../types';

export const tipRoutes = new Hono<{ Bindings: Env; Variables: AppVariables }>();

async function verifyDevnetTipTransaction(
  rpcUrl: string,
  txSignature: string,
): Promise<{ confirmed: boolean; err: unknown }> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(rpcUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'getSignatureStatuses',
          params: [[txSignature], { searchTransactionHistory: true }],
        }),
      });
      if (res.ok) {
        const json = (await res.json()) as {
          result?: { value?: Array<{ err: unknown; confirmationStatus?: string } | null> };
        };
        const status = json.result?.value?.[0];
        if (status) {
          return { confirmed: status.err === null, err: status.err };
        }
      }
    } catch {
      // retry transient RPC glitch
    }
    await new Promise((r) => setTimeout(r, 1200));
  }
  return { confirmed: false, err: 'NOT_FOUND_YET' };
}

tipRoutes.post('/api/tips/confirm', requireAuth, async (c) => {
  const auth = c.get('auth')!;
  try {
    const body = (await c.req.json()) as {
      roomId?: string;
      recipientWallet?: string;
      amountLamports?: string;
      txSignature?: string;
      note?: string;
    };

    const roomId = body.roomId?.trim() ?? '';
    const recipientWallet = body.recipientWallet?.trim() ?? '';
    const amountLamportsStr = String(body.amountLamports ?? '').trim();
    const txSignature = body.txSignature?.trim() ?? '';

    if (!roomId || !isValidSolanaAddress(recipientWallet)) {
      return c.json(
        { error: { code: 'INVALID_REQUEST', message: 'Valid roomId and recipientWallet required.' } },
        400,
      );
    }

    const lamports = Number(amountLamportsStr);
    if (!Number.isFinite(lamports) || lamports <= 0) {
      return c.json(
        { error: { code: 'INVALID_AMOUNT', message: 'Positive amountLamports required.' } },
        400,
      );
    }
    if (txSignature.length < 32) {
      return c.json(
        { error: { code: 'INVALID_SIGNATURE', message: 'Valid Solana Devnet txSignature required.' } },
        400,
      );
    }

    const rpcUrl = c.env.SOLANA_DEVNET_RPC_URL || 'https://api.devnet.solana.com';
    const check = await verifyDevnetTipTransaction(rpcUrl, txSignature);
    if (!check.confirmed && check.err !== 'NOT_FOUND_YET') {
      return c.json(
        { error: { code: 'TX_FAILED', message: 'Devnet tip transaction failed on-chain.' } },
        400,
      );
    }

    const supabase = createSupabaseAdmin(c.env);
    const [{ data: room }, { data: senderUser }, { data: recipientUser }] = await Promise.all([
      supabase.from('rooms').select('id, is_sgt_gated').eq('id', roomId).maybeSingle(),
      supabase
        .from('users')
        .select('wallet_address, skr_domain, has_sgt, display_name')
        .eq('wallet_address', auth.walletAddress)
        .maybeSingle(),
      supabase
        .from('users')
        .select('wallet_address, skr_domain, display_name')
        .eq('wallet_address', recipientWallet)
        .maybeSingle(),
    ]);

    if (!room) {
      return c.json({ error: { code: 'NOT_FOUND', message: 'Room not found.' } }, 404);
    }

    const amountSol = Number((lamports / 1_000_000_000).toFixed(4));
    const recipientLabel =
      (recipientUser?.skr_domain as string | null) ??
      (recipientUser?.display_name as string | null) ??
      `${recipientWallet.slice(0, 4)}…${recipientWallet.slice(-4)}`;
    const note = body.note?.trim().slice(0, 140) || null;
    const tipText = note
      ? `Tipped ${amountSol} Devnet SOL to ${recipientLabel} — "${note}"`
      : `Tipped ${amountSol} Devnet SOL to ${recipientLabel}`;

    const tipMetadata = {
      tip: {
        senderWallet: auth.walletAddress,
        recipientWallet,
        recipientLabel,
        amountLamports: amountLamportsStr,
        amountSol,
        txSignature,
        confirmedOnChain: check.confirmed,
        cluster: 'solana:devnet',
        note,
      },
    };

    const { data: inserted, error: insErr } = await supabase
      .from('messages')
      .insert({
        room_id: roomId,
        sender_wallet: auth.walletAddress,
        kind: 'tip',
        body: tipText,
        metadata: tipMetadata,
        encryption_version: null,
      })
      .select('*')
      .single();

    if (insErr || !inserted) {
      return c.json({ error: { code: 'DB_ERROR', message: insErr?.message ?? 'Failed to post tip' } }, 500);
    }

    const messageDto = {
      id: inserted.id,
      roomId: inserted.room_id,
      senderWallet: inserted.sender_wallet,
      senderSkrDomain: (senderUser?.skr_domain as string | null) ?? null,
      senderHasSgt: Boolean(senderUser?.has_sgt),
      senderDisplayName: (senderUser?.display_name as string | null) ?? null,
      replyToId: null,
      kind: 'tip' as const,
      body: tipText,
      metadata: tipMetadata,
      reactions: {},
      isPinned: false,
      encryptionVersion: null,
      createdAt: inserted.created_at,
    };

    await broadcastRealtime(c.env, `room:${roomId}`, 'message:new', { message: messageDto });

    return c.json(
      {
        verified: check.confirmed,
        txSignature,
        message: messageDto,
      },
      201,
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to confirm Devnet tip';
    return c.json({ error: { code: 'INTERNAL_ERROR', message } }, 500);
  }
});
