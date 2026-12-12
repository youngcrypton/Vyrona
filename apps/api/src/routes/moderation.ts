import { Hono } from 'hono';
import { createSupabaseAdmin } from '../lib/supabase';
import { requireAuth } from '../middleware/auth';
import { isValidSolanaAddress, type AppVariables, type Env } from '../types';

export const moderationRoutes = new Hono<{ Bindings: Env; Variables: AppVariables }>();

moderationRoutes.get('/api/moderation/blocks', requireAuth, async (c) => {
  const auth = c.get('auth')!;
  try {
    const supabase = createSupabaseAdmin(c.env);
    const { data, error } = await supabase
      .from('moderation_reports_blocks')
      .select('target_wallet, created_at')
      .eq('reporter_wallet', auth.walletAddress)
      .eq('action_type', 'block')
      .order('created_at', { ascending: false });

    if (error) {
      return c.json({ error: { code: 'DB_ERROR', message: error.message } }, 500);
    }

    return c.json({
      blockedWallets: (data ?? [])
        .map((row) => ({
          walletAddress: row.target_wallet as string,
          blockedAt: row.created_at as string,
        }))
        .filter((item) => Boolean(item.walletAddress)),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to fetch block list';
    return c.json({ error: { code: 'INTERNAL_ERROR', message } }, 500);
  }
});

moderationRoutes.post('/api/moderation/report', requireAuth, async (c) => {
  const auth = c.get('auth')!;
  try {
    const body = (await c.req.json()) as {
      targetWallet?: string;
      targetMessageId?: string;
      reason?: string;
    };

    const reason = body.reason?.trim() ?? '';
    if (!reason || reason.length > 500) {
      return c.json(
        { error: { code: 'INVALID_REASON', message: 'Report reason must be 1–500 characters.' } },
        400,
      );
    }

    if (!body.targetWallet && !body.targetMessageId) {
      return c.json(
        { error: { code: 'INVALID_TARGET', message: 'targetWallet or targetMessageId is required.' } },
        400,
      );
    }

    const supabase = createSupabaseAdmin(c.env);
    const { data, error } = await supabase
      .from('moderation_reports_blocks')
      .insert({
        reporter_wallet: auth.walletAddress,
        target_wallet: body.targetWallet || null,
        target_message_id: body.targetMessageId || null,
        action_type: 'report',
        reason,
      })
      .select('id')
      .single();

    if (error || !data) {
      return c.json({ error: { code: 'DB_ERROR', message: error?.message ?? 'Report failed' } }, 500);
    }

    return c.json({ reported: true, id: data.id }, 201);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to submit report';
    return c.json({ error: { code: 'INTERNAL_ERROR', message } }, 500);
  }
});

moderationRoutes.post('/api/moderation/block', requireAuth, async (c) => {
  const auth = c.get('auth')!;
  try {
    const body = (await c.req.json()) as { targetWallet?: string };
    const targetWallet = body.targetWallet?.trim() ?? '';

    if (!isValidSolanaAddress(targetWallet)) {
      return c.json(
        { error: { code: 'INVALID_WALLET', message: 'Valid Solana base58 targetWallet is required.' } },
        400,
      );
    }
    if (targetWallet === auth.walletAddress) {
      return c.json(
        { error: { code: 'INVALID_TARGET', message: 'Cannot block your own wallet.' } },
        400,
      );
    }

    const supabase = createSupabaseAdmin(c.env);
    const { data: existing } = await supabase
      .from('moderation_reports_blocks')
      .select('id')
      .eq('reporter_wallet', auth.walletAddress)
      .eq('target_wallet', targetWallet)
      .eq('action_type', 'block')
      .maybeSingle();

    if (!existing) {
      const { error } = await supabase.from('moderation_reports_blocks').insert({
        reporter_wallet: auth.walletAddress,
        target_wallet: targetWallet,
        action_type: 'block',
        reason: 'User blocked via Vyrona mobile app',
      });
      if (error) {
        return c.json({ error: { code: 'DB_ERROR', message: error.message } }, 500);
      }
    }

    return c.json({ blocked: true, targetWallet });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to block user';
    return c.json({ error: { code: 'INTERNAL_ERROR', message } }, 500);
  }
});

moderationRoutes.delete('/api/moderation/block/:targetWallet', requireAuth, async (c) => {
  const auth = c.get('auth')!;
  const targetWallet = c.req.param('targetWallet');

  try {
    const supabase = createSupabaseAdmin(c.env);
    const { error } = await supabase
      .from('moderation_reports_blocks')
      .delete()
      .eq('reporter_wallet', auth.walletAddress)
      .eq('target_wallet', targetWallet)
      .eq('action_type', 'block');

    if (error) {
      return c.json({ error: { code: 'DB_ERROR', message: error.message } }, 500);
    }

    return c.json({ blocked: false, targetWallet });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to unblock user';
    return c.json({ error: { code: 'INTERNAL_ERROR', message } }, 500);
  }
});
