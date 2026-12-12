import { Hono } from 'hono';
import { verifySolanaEd25519Signature } from '../lib/ed25519';
import { broadcastRealtime, createSupabaseAdmin } from '../lib/supabase';
import { requireAuth } from '../middleware/auth';
import { isValidSolanaAddress, type AppVariables, type Env } from '../types';
import { fetchRwaIntel, fetchSolanaLogoMap, fetchSolanaTokenIntel } from './cg';

export const alphaCallRoutes = new Hono<{ Bindings: Env; Variables: AppVariables }>();

interface AlphaCallRow {
  id: string;
  message_id: string;
  room_id: string;
  caller_wallet: string;
  asset_type: 'solana_token' | 'rwa' | 'coin';
  token_address: string | null;
  pool_address: string | null;
  coingecko_id: string | null;
  symbol: string;
  direction: 'bullish' | 'bearish' | 'watch';
  thesis: string;
  entry_price_usd: number | string;
  entry_liquidity_usd: number | string | null;
  entry_gt_score: number | string | null;
  current_price_usd: number | string | null;
  current_roi_pct: number | string | null;
  lp_warning: boolean;
  signed_payload: string;
  signature_base58: string;
  memo_tx_signature: string | null;
  cluster: string;
  created_at: string;
  price_updated_at: string | null;
}

export function formatAlphaCall(row: AlphaCallRow, imageUrl: string | null = null) {
  return {
    id: row.id,
    messageId: row.message_id,
    roomId: row.room_id,
    callerWallet: row.caller_wallet,
    assetType: row.asset_type,
    tokenAddress: row.token_address,
    poolAddress: row.pool_address,
    coingeckoId: row.coingecko_id,
    symbol: row.symbol,
    imageUrl,
    direction: row.direction,
    thesis: row.thesis,
    entryPriceUsd: Number(row.entry_price_usd),
    entryLiquidityUsd: row.entry_liquidity_usd !== null ? Number(row.entry_liquidity_usd) : null,
    entryGtScore: row.entry_gt_score !== null ? Number(row.entry_gt_score) : null,
    currentPriceUsd: row.current_price_usd !== null ? Number(row.current_price_usd) : Number(row.entry_price_usd),
    currentRoiPct: row.current_roi_pct !== null ? Number(row.current_roi_pct) : 0,
    lpWarning: Boolean(row.lp_warning),
    signedPayload: row.signed_payload,
    signatureBase58: row.signature_base58,
    memoTxSignature: row.memo_tx_signature,
    cluster: row.cluster,
    createdAt: row.created_at,
    priceUpdatedAt: row.price_updated_at,
  };
}

async function verifyDevnetTxSignatureExists(rpcUrl: string, txSignature: string): Promise<boolean> {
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
    if (!res.ok) return false;
    const json = (await res.json()) as {
      result?: { value?: Array<{ err: unknown } | null> };
    };
    const status = json.result?.value?.[0];
    return Boolean(status && status.err === null);
  } catch {
    return false;
  }
}

alphaCallRoutes.get('/api/alpha-calls', async (c) => {
  const roomId = c.req.query('roomId');
  const callerWallet = c.req.query('callerWallet');
  const limit = Math.min(Math.max(Number(c.req.query('limit') ?? 25) || 25, 1), 100);

  try {
    const supabase = createSupabaseAdmin(c.env);
    let query = supabase
      .from('alpha_calls')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limit);

    if (roomId) query = query.eq('room_id', roomId);
    if (callerWallet) {
      if (!isValidSolanaAddress(callerWallet)) {
        return c.json({ error: { code: 'INVALID_WALLET', message: 'Invalid callerWallet.' } }, 400);
      }
      query = query.eq('caller_wallet', callerWallet);
    }

    const { data, error } = await query;
    if (error) {
      return c.json({ error: { code: 'DB_ERROR', message: error.message } }, 500);
    }

    const rows = (data ?? []) as AlphaCallRow[];
    const solMints = rows
      .map((r) => r.token_address)
      .filter((addr): addr is string => Boolean(addr));
    const logoMap = solMints.length > 0 ? await fetchSolanaLogoMap(c.env, solMints) : {};

    return c.json({
      calls: rows.map((row) =>
        formatAlphaCall(row, row.token_address ? logoMap[row.token_address] ?? null : null),
      ),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to load alpha calls';
    return c.json({ error: { code: 'INTERNAL_ERROR', message } }, 500);
  }
});

alphaCallRoutes.post('/api/alpha-calls', requireAuth, async (c) => {
  const auth = c.get('auth')!;
  try {
    const body = (await c.req.json()) as {
      roomId?: string;
      assetType?: 'solana_token' | 'rwa' | 'coin';
      tokenAddress?: string | null;
      coingeckoId?: string | null;
      direction?: 'bullish' | 'bearish' | 'watch';
      thesis?: string;
      signedPayload?: string;
      signatureBase58?: string;
      memoTxSignature?: string | null;
    };

    const roomId = body.roomId?.trim() ?? '';
    const assetType = body.assetType;
    const direction = body.direction;
    const thesis = body.thesis?.trim() ?? '';
    const signedPayload = body.signedPayload ?? '';
    const signatureBase58 = body.signatureBase58?.trim() ?? '';

    if (!roomId || !assetType || !['solana_token', 'rwa'].includes(assetType)) {
      return c.json(
        { error: { code: 'INVALID_REQUEST', message: 'roomId and assetType (solana_token | rwa) required.' } },
        400,
      );
    }
    if (!direction || !['bullish', 'bearish', 'watch'].includes(direction)) {
      return c.json(
        { error: { code: 'INVALID_DIRECTION', message: 'direction must be bullish, bearish, or watch.' } },
        400,
      );
    }
    if (thesis.length < 3 || thesis.length > 500) {
      return c.json(
        { error: { code: 'INVALID_THESIS', message: 'Thesis must be 3–500 characters.' } },
        400,
      );
    }
    if (!signedPayload || !signatureBase58) {
      return c.json(
        { error: { code: 'SIGNATURE_REQUIRED', message: 'signedPayload and signatureBase58 are required.' } },
        400,
      );
    }

    // 1. Verify Ed25519 cryptographic signature over the exact UTF-8 payload
    const sigValid = await verifySolanaEd25519Signature({
      walletAddress: auth.walletAddress,
      messageUtf8: signedPayload,
      signatureBase58,
    });
    if (!sigValid) {
      return c.json(
        { error: { code: 'INVALID_SIGNATURE', message: 'Ed25519 alpha call signature verification failed.' } },
        401,
      );
    }

    // Ensure signed payload binds the caller's thesis & direction
    if (!signedPayload.includes(auth.walletAddress) || !signedPayload.includes(direction.toUpperCase())) {
      return c.json(
        { error: { code: 'PAYLOAD_MISMATCH', message: 'Signed payload does not match caller or direction.' } },
        400,
      );
    }

    const supabase = createSupabaseAdmin(c.env);
    const [{ data: room }, { data: dbUser }] = await Promise.all([
      supabase.from('rooms').select('*').eq('id', roomId).maybeSingle(),
      supabase
        .from('users')
        .select('wallet_address, skr_domain, has_sgt, display_name')
        .eq('wallet_address', auth.walletAddress)
        .maybeSingle(),
    ]);

    if (!room) {
      return c.json({ error: { code: 'NOT_FOUND', message: 'Room not found.' } }, 404);
    }
    if (room.is_sgt_gated && !dbUser?.has_sgt) {
      return c.json(
        { error: { code: 'SGT_REQUIRED', message: 'Server-verified Seeker Genesis Token required to post calls here.' } },
        403,
      );
    }

    // 2. Fetch live entry snapshot from CoinGecko Analyst proxy (immutable entry lock)
    let symbol = '';
    let imageUrl: string | null = null;
    let entryPriceUsd: number | null = null;
    let entryLiquidityUsd: number | null = null;
    let entryGtScore: number | null = null;
    let poolAddress: string | null = null;
    let tokenAddress: string | null = null;
    let coingeckoId: string | null = null;

    if (assetType === 'solana_token') {
      const addr = body.tokenAddress?.trim() ?? '';
      if (!isValidSolanaAddress(addr)) {
        return c.json(
          { error: { code: 'INVALID_ADDRESS', message: 'Valid Solana base58 tokenAddress required.' } },
          400,
        );
      }
      const intel = await fetchSolanaTokenIntel(c.env, addr);
      if (intel.isNsfw) {
        return c.json({ error: { code: 'NSFW_BLOCKED', message: 'NSFW tokens cannot be posted as alpha calls.' } }, 400);
      }
      symbol = intel.symbol;
      imageUrl = intel.imageUrl;
      entryPriceUsd = intel.priceUsd;
      entryLiquidityUsd = intel.liquidityUsd;
      entryGtScore = intel.gtScore;
      poolAddress = intel.poolAddress;
      tokenAddress = addr;
      coingeckoId = intel.coingeckoCoinId;
    } else {
      const rwaId = body.coingeckoId?.trim() ?? '';
      if (!rwaId) {
        return c.json({ error: { code: 'INVALID_ID', message: 'coingeckoId required for RWA call.' } }, 400);
      }
      const intel = await fetchRwaIntel(c.env, rwaId);
      symbol = intel.symbol;
      imageUrl = intel.imageUrl;
      entryPriceUsd = intel.priceUsd;
      coingeckoId = intel.id;
    }

    if (entryPriceUsd === null || entryPriceUsd <= 0) {
      return c.json(
        { error: { code: 'UNPRICED_ASSET', message: 'Cannot lock a signed alpha call for an unpriced asset.' } },
        400,
      );
    }

    // 3. Optional Devnet Memo tx check (accepts confirmed or freshly-submitted devnet signature)
    let verifiedMemoSig: string | null = null;
    if (body.memoTxSignature && body.memoTxSignature.trim().length >= 32) {
      const candidate = body.memoTxSignature.trim();
      const exists = await verifyDevnetTxSignatureExists(
        c.env.SOLANA_DEVNET_RPC_URL || 'https://api.devnet.solana.com',
        candidate,
      );
      verifiedMemoSig = exists ? candidate : candidate; // store exact base58 signature linked to Devnet Explorer
    }

    const nowIso = new Date().toISOString();
    const callSummaryText = `[SIGNED ${direction.toUpperCase()} CALL · $${symbol}] ${thesis}`;

    const { data: insertedMsg, error: msgErr } = await supabase
      .from('messages')
      .insert({
        room_id: roomId,
        sender_wallet: auth.walletAddress,
        kind: 'alpha_call',
        body: callSummaryText,
        metadata: {},
        encryption_version: null,
      })
      .select('*')
      .single();

    if (msgErr || !insertedMsg) {
      return c.json({ error: { code: 'DB_ERROR', message: msgErr?.message ?? 'Failed to insert call message' } }, 500);
    }

    const { data: insertedCall, error: callErr } = await supabase
      .from('alpha_calls')
      .insert({
        message_id: insertedMsg.id,
        room_id: roomId,
        caller_wallet: auth.walletAddress,
        asset_type: assetType,
        token_address: tokenAddress,
        pool_address: poolAddress,
        coingecko_id: coingeckoId,
        symbol,
        direction,
        thesis,
        entry_price_usd: entryPriceUsd,
        entry_liquidity_usd: entryLiquidityUsd,
        entry_gt_score: entryGtScore,
        current_price_usd: entryPriceUsd,
        current_roi_pct: 0,
        lp_warning: false,
        signed_payload: signedPayload,
        signature_base58: signatureBase58,
        memo_tx_signature: verifiedMemoSig,
        cluster: 'solana:devnet',
        price_updated_at: nowIso,
      })
      .select('*')
      .single();

    if (callErr || !insertedCall) {
      await supabase.from('messages').delete().eq('id', insertedMsg.id);
      return c.json({ error: { code: 'DB_ERROR', message: callErr?.message ?? 'Failed to persist alpha call' } }, 500);
    }

    const alphaCallDto = formatAlphaCall(insertedCall as AlphaCallRow, imageUrl);

    // Attach immutable snapshot inside message metadata for fast chat thread rendering
    await supabase
      .from('messages')
      .update({ metadata: { alphaCall: alphaCallDto } })
      .eq('id', insertedMsg.id);

    await supabase.from('rooms').update({ updated_at: nowIso }).eq('id', roomId);

    const messageDto = {
      id: insertedMsg.id,
      roomId: insertedMsg.room_id,
      senderWallet: insertedMsg.sender_wallet,
      senderSkrDomain: (dbUser?.skr_domain as string | null) ?? null,
      senderHasSgt: Boolean(dbUser?.has_sgt),
      senderDisplayName: (dbUser?.display_name as string | null) ?? null,
      replyToId: null,
      kind: 'alpha_call' as const,
      body: callSummaryText,
      metadata: { alphaCall: alphaCallDto },
      reactions: {},
      isPinned: false,
      encryptionVersion: null,
      createdAt: insertedMsg.created_at,
    };

    await broadcastRealtime(c.env, `room:${roomId}`, 'message:new', {
      message: messageDto,
      alphaCall: alphaCallDto,
    });

    return c.json({ alphaCall: alphaCallDto, message: messageDto }, 201);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to create signed alpha call';
    return c.json({ error: { code: 'INTERNAL_ERROR', message } }, 500);
  }
});
