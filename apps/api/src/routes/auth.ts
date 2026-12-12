import { Hono } from 'hono';
import { signVyronaJwt } from '../lib/jwt';
import { lookupMainnetSeekerIdentity, pickUnclaimedSgtMint } from '../lib/seeker';
import {
  buildSiwsChallenge,
  verifySiwsSignaturePayload,
  type SerializedSiwsVerifyRequest,
} from '../lib/siws';
import { resolveEffectiveLastSeen } from '../lib/messagingPowerups';
import { createSupabaseAdmin } from '../lib/supabase';
import { optionalAuth, requireAuth } from '../middleware/auth';
import { deleteAllUserMediaObjects } from './media';
import {
  formatUserProfile,
  isValidSolanaAddress,
  normalizeDisplayNameKey,
  validateAvatarInput,
  type AppVariables,
  type Env,
  type UserRow,
} from '../types';

function escapeIlikePattern(raw: string): string {
  return raw.replace(/[%_\\]/g, '\\$&');
}

export const authRoutes = new Hono<{ Bindings: Env; Variables: AppVariables }>();

authRoutes.post('/api/auth/siws/nonce', async (c) => {
  try {
    const domain = c.env.SIWS_DOMAIN || 'vyrona-web.pages.dev';
    const challenge = buildSiwsChallenge(domain);
    const supabase = createSupabaseAdmin(c.env);

    const { error } = await supabase.from('siws_nonces').insert({
      nonce: challenge.nonce,
      domain: challenge.domain,
      statement: challenge.statement,
      issued_at: challenge.issuedAt,
      expires_at: challenge.expirationTime,
    });

    if (error) {
      return c.json(
        { error: { code: 'DB_ERROR', message: `Failed to create SIWS nonce: ${error.message}` } },
        500,
      );
    }

    return c.json(challenge);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to generate SIWS challenge';
    return c.json({ error: { code: 'INTERNAL_ERROR', message } }, 500);
  }
});

authRoutes.post('/api/auth/siws/verify', async (c) => {
  try {
    const body = (await c.req.json()) as SerializedSiwsVerifyRequest;
    const nonce = body?.input?.nonce;
    if (!nonce || typeof nonce !== 'string') {
      return c.json(
        { error: { code: 'INVALID_REQUEST', message: 'SIWS input.nonce is required.' } },
        400,
      );
    }

    const supabase = createSupabaseAdmin(c.env);
    const nowIso = new Date().toISOString();

    // Atomic single-use nonce consumption (prevents replay attacks)
    const { data: consumedNonce, error: nonceErr } = await supabase
      .from('siws_nonces')
      .update({ consumed_at: nowIso })
      .eq('nonce', nonce)
      .is('consumed_at', null)
      .gt('expires_at', nowIso)
      .select('nonce, domain')
      .maybeSingle();

    if (nonceErr) {
      return c.json(
        { error: { code: 'DB_ERROR', message: `Nonce check failed: ${nonceErr.message}` } },
        500,
      );
    }

    if (!consumedNonce) {
      return c.json(
        {
          error: {
            code: 'NONCE_INVALID_OR_REPLAYED',
            message: 'SIWS challenge nonce is invalid, expired, or already used.',
          },
        },
        401,
      );
    }

    const verification = verifySiwsSignaturePayload({
      expectedDomain: consumedNonce.domain,
      expectedNonce: consumedNonce.nonce,
      request: body,
    });

    if (!verification.ok) {
      return c.json(
        { error: { code: 'INVALID_SIWS_SIGNATURE', message: verification.reason } },
        401,
      );
    }

    const walletAddress = verification.walletAddress;

    // Server-side Solana Mainnet lookup for .skr domain & Token-2022 SGT (never trust client hasSGT)
    const seeker = await lookupMainnetSeekerIdentity(c.env, walletAddress);

    let verifiedSgtMint: string | null = null;
    if (seeker.sgtMints.length > 0) {
      const { data: existingClaims } = await supabase
        .from('users')
        .select('wallet_address, sgt_mint')
        .in('sgt_mint', seeker.sgtMints)
        .neq('wallet_address', walletAddress);

      const claimedByOthers = new Set(
        (existingClaims ?? [])
          .map((row) => row.sgt_mint as string | null)
          .filter((m): m is string => Boolean(m)),
      );

      verifiedSgtMint = pickUnclaimedSgtMint(seeker.sgtMints, claimedByOthers);
    }

    const hasSgt = verifiedSgtMint !== null;
    const upsertPayload: Record<string, unknown> = {
      wallet_address: walletAddress,
      skr_domain: seeker.skrDomain,
      has_sgt: hasSgt,
      sgt_mint: verifiedSgtMint,
      sgt_verified_at: hasSgt ? nowIso : null,
      updated_at: nowIso,
    };

    const { data: userRow, error: upsertErr } = await supabase
      .from('users')
      .upsert(upsertPayload, { onConflict: 'wallet_address' })
      .select('*')
      .single();

    if (upsertErr || !userRow) {
      return c.json(
        {
          error: {
            code: 'DB_ERROR',
            message: `Failed to persist verified user: ${upsertErr?.message ?? 'unknown'}`,
          },
        },
        500,
      );
    }

    const token = await signVyronaJwt(
      { walletAddress, hasSgt },
      c.env.SUPABASE_JWT_SECRET,
    );

    return c.json({
      token,
      user: formatUserProfile(userRow as UserRow),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'SIWS verification failed';
    return c.json({ error: { code: 'INTERNAL_ERROR', message } }, 500);
  }
});

authRoutes.get('/api/identity/:wallet', optionalAuth, async (c) => {
  const wallet = c.req.param('wallet');
  const auth = c.get('auth');
  if (!isValidSolanaAddress(wallet)) {
    return c.json(
      { error: { code: 'INVALID_WALLET', message: 'Invalid Solana base58 address.' } },
      400,
    );
  }

  try {
    const supabase = createSupabaseAdmin(c.env);
    const [{ data: userRow }, { data: calls }, viewerRes, sharedRes] = await Promise.all([
      supabase
        .from('users')
        .select('*')
        .eq('wallet_address', wallet)
        .maybeSingle(),
      supabase
        .from('alpha_calls')
        .select('id, message_id, room_id, symbol, direction, thesis, entry_price_usd, current_price_usd, current_roi_pct, asset_type, token_address, coingecko_id, created_at')
        .eq('caller_wallet', wallet)
        .order('created_at', { ascending: false })
        .limit(20),
      auth
        ? supabase
            .from('users')
            .select('last_seen_enabled')
            .eq('wallet_address', auth.walletAddress)
            .maybeSingle()
        : Promise.resolve({ data: null }),
      auth
        ? Promise.all([
            supabase.from('room_members').select('room_id').eq('wallet_address', auth.walletAddress),
            supabase.from('room_members').select('room_id').eq('wallet_address', wallet),
          ])
        : Promise.resolve(null),
    ]);

    const roiValues = (calls ?? [])
      .map((row) => (row.current_roi_pct !== null ? Number(row.current_roi_pct) : null))
      .filter((v): v is number => v !== null && Number.isFinite(v));

    const avgRoiPct =
      roiValues.length > 0
        ? Number((roiValues.reduce((acc, v) => acc + v, 0) / roiValues.length).toFixed(2))
        : null;

    let sharedRoomsCount = 0;
    if (sharedRes) {
      const [mine, theirs] = sharedRes;
      const myIds = new Set((mine.data ?? []).map((r) => r.room_id as string));
      for (const r of theirs.data ?? []) {
        if (myIds.has(r.room_id as string)) sharedRoomsCount += 1;
      }
    }

    const row = userRow as UserRow | null;
    const effectiveLastSeen = resolveEffectiveLastSeen({
      viewerLastSeenEnabled: (viewerRes?.data?.last_seen_enabled as boolean | null | undefined) ?? true,
      peerLastSeenEnabled: row?.last_seen_enabled ?? true,
      peerLastSeenAt: row?.last_seen_at ?? null,
    });

    return c.json({
      walletAddress: wallet,
      skrDomain: row?.skr_domain ?? null,
      hasSgt: Boolean(row?.has_sgt),
      displayName: row?.display_name ?? null,
      bio: row?.bio ?? null,
      avatarUrl: row?.avatar_url ?? null,
      lastSeenAt: effectiveLastSeen,
      callsCount: (calls ?? []).length,
      avgRoiPct,
      sharedRoomsCount,
      alphaCalls: (calls ?? []).slice(0, 5).map((call) => ({
        id: call.id,
        roomId: call.room_id,
        symbol: call.symbol,
        direction: call.direction,
        thesis: call.thesis,
        entryPriceUsd: Number(call.entry_price_usd),
        currentPriceUsd: call.current_price_usd !== null ? Number(call.current_price_usd) : Number(call.entry_price_usd),
        currentRoiPct: call.current_roi_pct !== null ? Number(call.current_roi_pct) : 0,
        assetType: call.asset_type,
        tokenAddress: call.token_address,
        coingeckoId: call.coingecko_id,
        createdAt: call.created_at,
      })),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Identity lookup failed';
    return c.json({ error: { code: 'INTERNAL_ERROR', message } }, 500);
  }
});

authRoutes.patch('/api/account/profile', requireAuth, async (c) => {
  const auth = c.get('auth')!;
  try {
    const body = (await c.req.json()) as {
      displayName?: string | null;
      bio?: string | null;
      avatarUrl?: string | null;
      pnlOptIn?: boolean;
      readReceiptsEnabled?: boolean;
      lastSeenEnabled?: boolean;
      fcmToken?: string | null;
    };

    const updates: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };
    if (body.displayName !== undefined) {
      const clean =
        body.displayName === null
          ? null
          : String(body.displayName).trim().replace(/\s+/g, ' ').slice(0, 40);
      updates.display_name = clean && clean.length > 0 ? clean : null;
    }
    if (body.bio !== undefined) {
      const clean = body.bio === null ? null : String(body.bio).trim().slice(0, 160);
      updates.bio = clean && clean.length > 0 ? clean : null;
    }
    if (body.avatarUrl !== undefined) {
      const checked = validateAvatarInput(body.avatarUrl);
      if (!checked.ok) {
        return c.json({ error: { code: 'INVALID_AVATAR', message: checked.message } }, 400);
      }
      updates.avatar_url = checked.value;
    }
    if (typeof body.pnlOptIn === 'boolean') {
      updates.pnl_opt_in = body.pnlOptIn;
    }
    if (typeof body.readReceiptsEnabled === 'boolean') {
      updates.read_receipts_enabled = body.readReceiptsEnabled;
    }
    if (typeof body.lastSeenEnabled === 'boolean') {
      updates.last_seen_enabled = body.lastSeenEnabled;
    }
    if (body.fcmToken !== undefined) {
      updates.fcm_token = body.fcmToken === null ? null : String(body.fcmToken).trim().slice(0, 300);
    }

    const supabase = createSupabaseAdmin(c.env);

    // Enforce case-insensitive unique display names across all users
    if (typeof updates.display_name === 'string' && updates.display_name.length > 0) {
      const desiredKey = normalizeDisplayNameKey(updates.display_name);
      if (desiredKey) {
        const { data: existingNames } = await supabase
          .from('users')
          .select('wallet_address, display_name')
          .neq('wallet_address', auth.walletAddress)
          .ilike('display_name', escapeIlikePattern(updates.display_name))
          .limit(10);

        const collision = (existingNames ?? []).some(
          (row) => normalizeDisplayNameKey(row.display_name as string | null) === desiredKey,
        );
        if (collision) {
          return c.json(
            {
              error: {
                code: 'DISPLAY_NAME_TAKEN',
                message: 'That display name is already taken. Please choose another.',
              },
            },
            409,
          );
        }
      }
    }

    const { data: userRow, error } = await supabase
      .from('users')
      .update(updates)
      .eq('wallet_address', auth.walletAddress)
      .select('*')
      .single();

    if (error?.code === '23505') {
      return c.json(
        {
          error: {
            code: 'DISPLAY_NAME_TAKEN',
            message: 'That display name is already taken. Please choose another.',
          },
        },
        409,
      );
    }

    if (error || !userRow) {
      return c.json(
        { error: { code: 'DB_ERROR', message: error?.message ?? 'User not found' } },
        error?.code === 'PGRST204' ? 500 : 404,
      );
    }

    return c.json({ user: formatUserProfile(userRow as UserRow) });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Profile update failed';
    return c.json({ error: { code: 'INTERNAL_ERROR', message } }, 500);
  }
});

// Search users by display name, .skr domain, or exact Solana wallet address (for starting DMs)
authRoutes.get('/api/users/search', requireAuth, async (c) => {
  const auth = c.get('auth')!;
  const q = (c.req.query('q') ?? '').trim();
  if (q.length < 2 || q.length > 64) {
    return c.json({ users: [] });
  }

  try {
    const supabase = createSupabaseAdmin(c.env);
    const pattern = `%${escapeIlikePattern(q)}%`;

    const [blocksRes, byNameRes, bySkrRes, byWalletRes] = await Promise.all([
      supabase
        .from('moderation_reports_blocks')
        .select('reporter_wallet, target_wallet')
        .eq('action_type', 'block')
        .or(`reporter_wallet.eq.${auth.walletAddress},target_wallet.eq.${auth.walletAddress}`),
      supabase
        .from('users')
        .select('wallet_address, display_name, skr_domain, avatar_url, has_sgt')
        .ilike('display_name', pattern)
        .limit(15),
      supabase
        .from('users')
        .select('wallet_address, display_name, skr_domain, avatar_url, has_sgt')
        .ilike('skr_domain', pattern)
        .limit(15),
      isValidSolanaAddress(q)
        ? supabase
            .from('users')
            .select('wallet_address, display_name, skr_domain, avatar_url, has_sgt')
            .eq('wallet_address', q)
            .limit(1)
        : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
    ]);

    const blockedWallets = new Set<string>([auth.walletAddress]);
    for (const row of blocksRes.data ?? []) {
      const rep = row.reporter_wallet as string | null;
      const tgt = row.target_wallet as string | null;
      if (rep && rep !== auth.walletAddress) blockedWallets.add(rep);
      if (tgt && tgt !== auth.walletAddress) blockedWallets.add(tgt);
    }

    const deduped = new Map<
      string,
      {
        walletAddress: string;
        displayName: string | null;
        skrDomain: string | null;
        avatarUrl: string | null;
        hasSgt: boolean;
      }
    >();

    const allRows = [
      ...(byWalletRes.data ?? []),
      ...(byNameRes.data ?? []),
      ...(bySkrRes.data ?? []),
    ];

    for (const r of allRows) {
      const wallet = r.wallet_address as string | undefined;
      if (!wallet || blockedWallets.has(wallet) || deduped.has(wallet)) continue;
      deduped.set(wallet, {
        walletAddress: wallet,
        displayName: (r.display_name as string | null) ?? null,
        skrDomain: (r.skr_domain as string | null) ?? null,
        avatarUrl: (r.avatar_url as string | null) ?? null,
        hasSgt: Boolean(r.has_sgt),
      });
    }

    const qLower = q.toLowerCase();
    const sorted = Array.from(deduped.values())
      .sort((a, b) => {
        const score = (u: typeof a) => {
          if (u.walletAddress === q) return 0;
          const dn = u.displayName?.toLowerCase() ?? '';
          const sk = u.skrDomain?.toLowerCase() ?? '';
          if (dn === qLower || sk === qLower) return 1;
          if (dn.startsWith(qLower) || sk.startsWith(qLower)) return 2;
          return 3;
        };
        return score(a) - score(b);
      })
      .slice(0, 10);

    return c.json({ users: sorted });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'User search failed';
    return c.json({ error: { code: 'INTERNAL_ERROR', message } }, 500);
  }
});

authRoutes.post('/api/account/heartbeat', requireAuth, async (c) => {
  const auth = c.get('auth')!;
  const nowIso = new Date().toISOString();
  try {
    const supabase = createSupabaseAdmin(c.env);
    const { error } = await supabase
      .from('users')
      .update({ last_seen_at: nowIso })
      .eq('wallet_address', auth.walletAddress);

    if (error) {
      // Gracefully tolerate pre-0003 schema before migration runs
      const msg = error.message ?? '';
      if (error.code === '42703' || error.code === 'PGRST204' || msg.includes('last_seen_at')) {
        return c.json({ ok: true, lastSeenAt: nowIso, migrated: false });
      }
      return c.json({ error: { code: 'DB_ERROR', message: msg } }, 500);
    }

    return c.json({ ok: true, lastSeenAt: nowIso, migrated: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Heartbeat update failed';
    return c.json({ error: { code: 'INTERNAL_ERROR', message } }, 500);
  }
});

authRoutes.delete('/api/account', requireAuth, async (c) => {
  const auth = c.get('auth')!;
  try {
    const body = (await c.req.json().catch(() => ({}))) as { confirm?: string };
    if (body.confirm !== 'DELETE_MY_DATA') {
      return c.json(
        {
          error: {
            code: 'CONFIRMATION_REQUIRED',
            message: 'Send { "confirm": "DELETE_MY_DATA" } to permanently delete your off-chain data.',
          },
        },
        400,
      );
    }

    const supabase = createSupabaseAdmin(c.env);
    const nowIso = new Date().toISOString();

    // Remove every private voice note & file uploaded by this wallet before deleting records
    await deleteAllUserMediaObjects(c.env, auth.walletAddress).catch(() => 0);

    // Scrub authored off-chain message content before deleting user row
    await supabase
      .from('messages')
      .update({
        body: '[Message deleted by user]',
        metadata: {},
        deleted_at: nowIso,
      })
      .eq('sender_wallet', auth.walletAddress);

    // Delete alerts, moderation rows, memberships, and user profile (ON DELETE CASCADE cleans dependents)
    await Promise.all([
      supabase.from('price_alerts').delete().eq('wallet_address', auth.walletAddress),
      supabase.from('moderation_reports_blocks').delete().eq('reporter_wallet', auth.walletAddress),
      supabase.from('room_members').delete().eq('wallet_address', auth.walletAddress),
    ]);

    const { error: deleteErr } = await supabase
      .from('users')
      .delete()
      .eq('wallet_address', auth.walletAddress);

    if (deleteErr) {
      return c.json(
        { error: { code: 'DB_ERROR', message: `Account deletion failed: ${deleteErr.message}` } },
        500,
      );
    }

    return c.json({
      deleted: true,
      walletAddress: auth.walletAddress,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Account deletion failed';
    return c.json({ error: { code: 'INTERNAL_ERROR', message } }, 500);
  }
});
