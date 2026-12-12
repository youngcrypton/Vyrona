import { Hono } from 'hono';
import {
  buildPollState,
  canPostInRoom,
  isRoomReadableByActor,
  normalizePermissions,
  validatePollInput,
} from '../lib/communityRules';
import { broadcastRealtime, createSupabaseAdmin } from '../lib/supabase';
import { requireAuth } from '../middleware/auth';
import type { AppVariables, Env } from '../types';

export const pollRoutes = new Hono<{ Bindings: Env; Variables: AppVariables }>();

pollRoutes.post('/api/rooms/:roomId/polls', requireAuth, async (c) => {
  const roomId = c.req.param('roomId');
  const auth = c.get('auth')!;

  try {
    const body = (await c.req.json()) as {
      question?: string;
      kind?: 'poll' | 'quiz';
      options?: string[];
      correctOptionIndex?: number | null;
      explanation?: string | null;
      isAnonymous?: boolean;
      topicId?: string | null;
    };

    const validated = validatePollInput(body);
    if (!validated.ok) {
      return c.json({ error: { code: 'INVALID_POLL', message: validated.message } }, 400);
    }

    const supabase = createSupabaseAdmin(c.env);
    const [{ data: room }, { data: dbUser }, { data: member }] = await Promise.all([
      supabase.from('rooms').select('*').eq('id', roomId).maybeSingle(),
      supabase
        .from('users')
        .select('wallet_address, skr_domain, has_sgt, display_name')
        .eq('wallet_address', auth.walletAddress)
        .maybeSingle(),
      supabase
        .from('room_members')
        .select('*')
        .eq('room_id', roomId)
        .eq('wallet_address', auth.walletAddress)
        .maybeSingle(),
    ]);

    if (!room) {
      return c.json({ error: { code: 'NOT_FOUND', message: 'Room not found.' } }, 404);
    }

    const postCheck = canPostInRoom({
      roomKind: room.kind as 'channel' | 'group' | 'dm',
      visibility: ((room.visibility as string | null) === 'private' ? 'private' : 'public'),
      announcementsOnly: Boolean(room.announcements_only),
      isSgtGated: Boolean(room.is_sgt_gated),
      actorHasSgt: Boolean(dbUser?.has_sgt),
      actorWallet: auth.walletAddress,
      roomCreatedBy: (room.created_by as string | null) ?? null,
      member: member
        ? {
            role: member.role as string,
            permissions: member.permissions,
            mutedUntil: (member.muted_until as string | null) ?? null,
            isBanned: Boolean(member.is_banned),
          }
        : null,
    });

    if (!postCheck.ok) {
      return c.json({ error: { code: postCheck.code, message: postCheck.message } }, postCheck.status);
    }

    const isAdmin =
      room.created_by === auth.walletAddress ||
      member?.role === 'owner' ||
      member?.role === 'mod';

    if (!isAdmin && member) {
      const perms = normalizePermissions(member.permissions, member.role as string);
      if (!perms.canCreatePolls) {
        return c.json(
          { error: { code: 'PERMISSION_DENIED', message: 'Creating polls is restricted in this room.' } },
          403,
        );
      }
    }

    const msgInsert: Record<string, unknown> = {
      room_id: roomId,
      sender_wallet: auth.walletAddress,
      kind: 'poll',
      body: validated.question,
      metadata: {},
      encryption_version: null,
    };
    if (body.topicId) {
      msgInsert.topic_id = body.topicId;
    }

    const { data: insertedMsg, error: msgErr } = await supabase
      .from('messages')
      .insert(msgInsert)
      .select('*')
      .single();

    if (msgErr || !insertedMsg) {
      return c.json(
        { error: { code: 'DB_ERROR', message: msgErr?.message ?? 'Could not create poll message' } },
        500,
      );
    }

    const { data: insertedPoll, error: pollErr } = await supabase
      .from('polls')
      .insert({
        room_id: roomId,
        message_id: insertedMsg.id,
        creator_wallet: auth.walletAddress,
        question: validated.question,
        kind: validated.kind,
        options: validated.options,
        correct_option_index: validated.correctOptionIndex,
        explanation: validated.explanation,
        is_anonymous: validated.isAnonymous,
      })
      .select('*')
      .single();

    if (pollErr || !insertedPoll) {
      await supabase.from('messages').delete().eq('id', insertedMsg.id);
      return c.json(
        { error: { code: 'DB_ERROR', message: pollErr?.message ?? 'Could not create poll' } },
        500,
      );
    }

    const pollState = buildPollState({
      poll: {
        id: insertedPoll.id as string,
        room_id: insertedPoll.room_id as string,
        message_id: insertedPoll.message_id as string | null,
        creator_wallet: insertedPoll.creator_wallet as string,
        question: insertedPoll.question as string,
        kind: insertedPoll.kind as 'poll' | 'quiz',
        options: (insertedPoll.options as string[]) ?? [],
        correct_option_index: (insertedPoll.correct_option_index as number | null) ?? null,
        explanation: (insertedPoll.explanation as string | null) ?? null,
        is_anonymous: Boolean(insertedPoll.is_anonymous),
        closes_at: (insertedPoll.closes_at as string | null) ?? null,
        created_at: insertedPoll.created_at as string,
      },
      votes: [],
      viewerWallet: auth.walletAddress,
    });

    await supabase
      .from('messages')
      .update({ metadata: { pollId: insertedPoll.id, poll: pollState } })
      .eq('id', insertedMsg.id);

    await supabase
      .from('rooms')
      .update({ updated_at: new Date().toISOString() })
      .eq('id', roomId);

    const messageDto = {
      id: insertedMsg.id,
      roomId: insertedMsg.room_id,
      senderWallet: insertedMsg.sender_wallet,
      senderSkrDomain: (dbUser?.skr_domain as string | null) ?? null,
      senderHasSgt: Boolean(dbUser?.has_sgt),
      senderDisplayName: (dbUser?.display_name as string | null) ?? null,
      replyToId: null,
      topicId: (insertedMsg.topic_id as string | null) ?? null,
      kind: 'poll',
      body: insertedMsg.body,
      metadata: { pollId: insertedPoll.id, poll: pollState },
      reactions: {},
      isPinned: false,
      editedAt: null,
      forwardedFrom: null,
      encryptionVersion: null,
      createdAt: insertedMsg.created_at,
    };

    await broadcastRealtime(c.env, `room:${roomId}`, 'message:new', { message: messageDto });

    return c.json({ poll: pollState, message: messageDto }, 201);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to create poll';
    return c.json({ error: { code: 'INTERNAL_ERROR', message } }, 500);
  }
});

pollRoutes.post('/api/polls/:pollId/vote', requireAuth, async (c) => {
  const pollId = c.req.param('pollId');
  const auth = c.get('auth')!;

  try {
    const body = (await c.req.json()) as { optionIndex?: number };
    const optionIndex = body.optionIndex;
    if (typeof optionIndex !== 'number' || !Number.isInteger(optionIndex) || optionIndex < 0) {
      return c.json(
        { error: { code: 'INVALID_OPTION', message: 'Valid optionIndex is required.' } },
        400,
      );
    }

    const supabase = createSupabaseAdmin(c.env);
    const { data: poll } = await supabase.from('polls').select('*').eq('id', pollId).maybeSingle();
    if (!poll) {
      return c.json({ error: { code: 'NOT_FOUND', message: 'Poll not found.' } }, 404);
    }

    const options = Array.isArray(poll.options) ? (poll.options as string[]) : [];
    if (optionIndex >= options.length) {
      return c.json(
        { error: { code: 'INVALID_OPTION', message: 'Selected option is out of range.' } },
        400,
      );
    }

    if (poll.closes_at && Date.parse(poll.closes_at as string) <= Date.now()) {
      return c.json({ error: { code: 'POLL_CLOSED', message: 'This poll is closed.' } }, 400);
    }

    const [{ data: room }, { data: member }] = await Promise.all([
      supabase.from('rooms').select('*').eq('id', poll.room_id).maybeSingle(),
      supabase
        .from('room_members')
        .select('role, is_banned')
        .eq('room_id', poll.room_id)
        .eq('wallet_address', auth.walletAddress)
        .maybeSingle(),
    ]);

    if (!room) {
      return c.json({ error: { code: 'NOT_FOUND', message: 'Room not found.' } }, 404);
    }

    const readable = isRoomReadableByActor({
      roomKind: room.kind as 'channel' | 'group' | 'dm',
      visibility: (room.visibility as string | null) === 'private' ? 'private' : 'public',
      isMember: Boolean(member),
      isBanned: Boolean(member?.is_banned),
    });

    if (!readable) {
      return c.json({ error: { code: 'FORBIDDEN', message: 'Cannot vote in this room.' } }, 403);
    }

    const { error: voteErr } = await supabase.from('poll_votes').upsert(
      {
        poll_id: pollId,
        voter_wallet: auth.walletAddress,
        option_index: optionIndex,
      },
      { onConflict: 'poll_id,voter_wallet' },
    );

    if (voteErr) {
      return c.json({ error: { code: 'DB_ERROR', message: voteErr.message } }, 500);
    }

    const { data: allVotes } = await supabase
      .from('poll_votes')
      .select('voter_wallet, option_index')
      .eq('poll_id', pollId);

    const pollState = buildPollState({
      poll: {
        id: poll.id as string,
        room_id: poll.room_id as string,
        message_id: poll.message_id as string | null,
        creator_wallet: poll.creator_wallet as string,
        question: poll.question as string,
        kind: poll.kind as 'poll' | 'quiz',
        options,
        correct_option_index: (poll.correct_option_index as number | null) ?? null,
        explanation: (poll.explanation as string | null) ?? null,
        is_anonymous: Boolean(poll.is_anonymous),
        closes_at: (poll.closes_at as string | null) ?? null,
        created_at: poll.created_at as string,
      },
      votes: (allVotes ?? []) as Array<{ voter_wallet: string; option_index: number }>,
      viewerWallet: auth.walletAddress,
    });

    await broadcastRealtime(c.env, `room:${poll.room_id}`, 'poll:update', {
      roomId: poll.room_id,
      pollId: poll.id,
      messageId: poll.message_id,
      totalVotes: pollState.totalVotes,
    });

    return c.json({ poll: pollState });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to cast vote';
    return c.json({ error: { code: 'INTERNAL_ERROR', message } }, 500);
  }
});
