import { Hono } from 'hono';
import {
  ADMIN_MEMBER_PERMISSIONS,
  buildPollState,
  canModerateTarget,
  canPostInRoom,
  DEFAULT_MEMBER_PERMISSIONS,
  extractHttpsLinks,
  generateInviteCode,
  isRoomReadableByActor,
  normalizePermissions,
  type MemberPermissions,
} from '../lib/communityRules';
import {
  buildForwardedFromMetadata,
  canDeleteMessage,
  canEditMessage,
  isMessageDispatched,
  resolveEffectiveLastSeen,
  resolveEffectiveReadReceipt,
  validateScheduledFor,
} from '../lib/messagingPowerups';
import { broadcastRealtime, createSupabaseAdmin } from '../lib/supabase';
import { optionalAuth, requireAuth } from '../middleware/auth';
import {
  canUserEditRoom,
  isValidSolanaAddress,
  normalizeRoomTitle,
  validateAvatarInput,
  type AppVariables,
  type Env,
} from '../types';
import { dispatchRoomSlashCommand, formatBotPublic } from './bots';
import { buildUnfurledTokenCard } from './cg';
import {
  createSignedReadUrlMap,
  verifyUploadedAttachment,
  type StoredAttachmentMeta,
} from './media';

function isSchemaNotMigratedError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  const code = err.code ?? '';
  const msg = err.message ?? '';
  return (
    code === '42703' ||
    code === '42P01' ||
    code === 'PGRST204' ||
    code === 'PGRST205' ||
    msg.includes('does not exist') ||
    msg.includes('Could not find')
  );
}

const SOLANA_ADDRESS_INLINE_REGEX = /\b([1-9A-HJ-NP-Za-km-z]{32,44})\b/g;
const IGNORED_UNFURL_ADDRESSES = new Set([
  '11111111111111111111111111111111',
  'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
  'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb',
]);

function extractFirstSolanaAddress(text: string): string | null {
  const matches = text.match(SOLANA_ADDRESS_INLINE_REGEX);
  if (!matches) return null;
  for (const candidate of matches) {
    if (!IGNORED_UNFURL_ADDRESSES.has(candidate) && isValidSolanaAddress(candidate)) {
      return candidate;
    }
  }
  return null;
}

export const roomRoutes = new Hono<{ Bindings: Env; Variables: AppVariables }>();

interface RoomRow {
  id: string;
  slug: string | null;
  kind: 'channel' | 'group' | 'dm';
  title: string;
  description: string | null;
  avatar_url?: string | null;
  visibility?: 'public' | 'private';
  invite_code?: string | null;
  announcements_only?: boolean;
  is_sgt_gated: boolean;
  is_seeded: boolean;
  created_by: string | null;
  pinned_message_id: string | null;
  created_at: string;
}

const SEEDED_CHANNEL_DEFAULT_AVATARS: Record<string, string> = {
  'seeker-verified-alpha':
    'https://coin-images.coingecko.com/coins/images/70974/large/seeker-logo.jpg?1764922774',
  'solana-pulse':
    'https://coin-images.coingecko.com/coins/images/21629/large/solana.jpg?1696520989',
  'rwa-xstocks':
    'https://coin-images.coingecko.com/coins/images/102173743/large/nvidia-tokenized-bStocks-nvdab.png?1781196662',
};

function formatRoom(
  row: RoomRow,
  lastMsg?: { body: string; created_at: string; kind: string } | null,
  canEdit = false,
  dmMeta?: {
    peerWallet?: string | null;
    peerLastSeenAt?: string | null;
    peerTitle?: string | null;
    peerAvatarUrl?: string | null;
  },
  memberMeta?: { role?: string | null; permissions?: MemberPermissions | null; isMember?: boolean },
) {
  const title =
    row.kind === 'dm'
      ? (dmMeta?.peerTitle ?? row.title)
      : normalizeRoomTitle(row.title) || row.title;
  const defaultSeededAvatar = row.slug ? (SEEDED_CHANNEL_DEFAULT_AVATARS[row.slug] ?? null) : null;
  return {
    id: row.id,
    slug: row.slug,
    kind: row.kind,
    title,
    description: row.description,
    avatarUrl:
      row.kind === 'dm'
        ? (dmMeta?.peerAvatarUrl ?? row.avatar_url ?? null)
        : (row.avatar_url ?? defaultSeededAvatar),
    visibility: (row.visibility === 'private' ? 'private' : 'public') as 'public' | 'private',
    inviteCode: row.invite_code ?? null,
    announcementsOnly: Boolean(row.announcements_only),
    isSgtGated: row.is_sgt_gated,
    isSeeded: row.is_seeded,
    createdBy: row.created_by,
    pinnedMessageId: row.pinned_message_id,
    createdAt: row.created_at,
    canEdit,
    myRole: memberMeta?.role ?? null,
    myPermissions: memberMeta?.permissions ?? null,
    isMember: memberMeta?.isMember ?? false,
    lastMessageBody: lastMsg?.body ?? row.description ?? null,
    lastMessageAt: lastMsg?.created_at ?? row.created_at,
    lastMessageKind: lastMsg?.kind ?? null,
    peerWallet: dmMeta?.peerWallet ?? null,
    peerLastSeenAt: dmMeta?.peerLastSeenAt ?? null,
  };
}

roomRoutes.get('/api/rooms', optionalAuth, async (c) => {
  const auth = c.get('auth');
  try {
    const supabase = createSupabaseAdmin(c.env);

    const { data: channels, error: chErr } = await supabase
      .from('rooms')
      .select('*')
      .eq('kind', 'channel')
      .order('is_seeded', { ascending: false })
      .order('created_at', { ascending: true });

    if (chErr) {
      return c.json({ error: { code: 'DB_ERROR', message: chErr.message } }, 500);
    }

    let memberRooms: RoomRow[] = [];
    const roleByRoom = new Map<string, string>();
    const permsByRoom = new Map<string, MemberPermissions>();
    const bannedRoomIds = new Set<string>();
    const memberRoomIds = new Set<string>();

    if (auth) {
      let memberships: Array<Record<string, unknown>> = [];
      const firstMem = await supabase
        .from('room_members')
        .select('room_id, role, permissions, is_banned')
        .eq('wallet_address', auth.walletAddress);
      if (firstMem.error && isSchemaNotMigratedError(firstMem.error)) {
        const fbMem = await supabase
          .from('room_members')
          .select('room_id, role')
          .eq('wallet_address', auth.walletAddress);
        memberships = (fbMem.data ?? []) as Array<Record<string, unknown>>;
      } else {
        memberships = (firstMem.data ?? []) as Array<Record<string, unknown>>;
      }

      for (const m of memberships) {
        const rid = m.room_id as string;
        if (m.is_banned) {
          bannedRoomIds.add(rid);
          continue;
        }
        memberRoomIds.add(rid);
        const role = m.role as string;
        roleByRoom.set(rid, role);
        permsByRoom.set(rid, normalizePermissions(m.permissions, role));
      }

      const ids = Array.from(memberRoomIds);
      if (ids.length > 0) {
        const { data: privRooms } = await supabase
          .from('rooms')
          .select('*')
          .in('id', ids)
          .order('updated_at', { ascending: false });
        memberRooms = (privRooms ?? []) as RoomRow[];
      }
    }

    const roomMap = new Map<string, RoomRow>();
    for (const ch of (channels ?? []) as RoomRow[]) {
      if (bannedRoomIds.has(ch.id)) continue;
      if (ch.visibility === 'private' && !memberRoomIds.has(ch.id)) continue;
      roomMap.set(ch.id, ch);
    }
    for (const r of memberRooms) {
      if (!bannedRoomIds.has(r.id) && !roomMap.has(r.id)) {
        roomMap.set(r.id, r);
      }
    }

    const allRooms = Array.from(roomMap.values());
    const allRoomIds = allRooms.map((r) => r.id);
    const latestByRoom = new Map<string, { body: string; created_at: string; kind: string }>();

    if (allRoomIds.length > 0) {
      let recentMsgs: Array<Record<string, unknown>> | null = null;
      const firstTry = await supabase
        .from('messages')
        .select('room_id, body, created_at, kind, scheduled_for, dispatched_at')
        .in('room_id', allRoomIds)
        .is('deleted_at', null)
        .order('created_at', { ascending: false })
        .limit(160);

      if (firstTry.error && isSchemaNotMigratedError(firstTry.error)) {
        const fallback = await supabase
          .from('messages')
          .select('room_id, body, created_at, kind')
          .in('room_id', allRoomIds)
          .is('deleted_at', null)
          .order('created_at', { ascending: false })
          .limit(120);
        recentMsgs = (fallback.data ?? []) as Array<Record<string, unknown>>;
      } else {
        recentMsgs = (firstTry.data ?? []) as Array<Record<string, unknown>>;
      }

      for (const m of recentMsgs ?? []) {
        if (
          !isMessageDispatched({
            scheduled_for: m.scheduled_for as string | null | undefined,
            dispatched_at: m.dispatched_at as string | null | undefined,
          })
        ) {
          continue;
        }
        const rid = m.room_id as string;
        if (!latestByRoom.has(rid)) {
          latestByRoom.set(rid, {
            body: m.body as string,
            created_at: m.created_at as string,
            kind: m.kind as string,
          });
        }
      }
    }

    // Resolve DM peer wallet, display name, avatar & effective last_seen_at
    const dmMetaByRoom = new Map<
      string,
      {
        peerWallet: string | null;
        peerLastSeenAt: string | null;
        peerTitle: string | null;
        peerAvatarUrl: string | null;
      }
    >();
    const dmRoomIds = allRooms.filter((r) => r.kind === 'dm').map((r) => r.id);
    if (auth && dmRoomIds.length > 0) {
      const { data: dmMembers } = await supabase
        .from('room_members')
        .select('room_id, wallet_address')
        .in('room_id', dmRoomIds);

      const peerByRoom = new Map<string, string>();
      const peerWallets = new Set<string>([auth.walletAddress]);
      for (const row of dmMembers ?? []) {
        const w = row.wallet_address as string;
        const rid = row.room_id as string;
        if (w !== auth.walletAddress) {
          peerByRoom.set(rid, w);
          peerWallets.add(w);
        }
      }

      const presenceRes = await supabase
        .from('users')
        .select('wallet_address, display_name, skr_domain, avatar_url, last_seen_enabled, last_seen_at')
        .in('wallet_address', Array.from(peerWallets));

      const peerRows =
        presenceRes.error && isSchemaNotMigratedError(presenceRes.error)
          ? (
              await supabase
                .from('users')
                .select('wallet_address, display_name, skr_domain, avatar_url')
                .in('wallet_address', Array.from(peerWallets))
            ).data ?? []
          : presenceRes.data ?? [];

      const presenceMap = new Map<
        string,
        {
          lastSeenEnabled: boolean;
          lastSeenAt: string | null;
          displayName: string | null;
          skrDomain: string | null;
          avatarUrl: string | null;
        }
      >();
      for (const p of peerRows as Array<Record<string, unknown>>) {
        presenceMap.set(p.wallet_address as string, {
          lastSeenEnabled: (p.last_seen_enabled as boolean | null | undefined) ?? true,
          lastSeenAt: (p.last_seen_at as string | null | undefined) ?? null,
          displayName: (p.display_name as string | null | undefined) ?? null,
          skrDomain: (p.skr_domain as string | null | undefined) ?? null,
          avatarUrl: (p.avatar_url as string | null | undefined) ?? null,
        });
      }

      const viewerPresence = presenceMap.get(auth.walletAddress);
      for (const rid of dmRoomIds) {
        const peerWallet = peerByRoom.get(rid) ?? null;
        const peerInfo = peerWallet ? presenceMap.get(peerWallet) : undefined;
        const peerLastSeenAt = resolveEffectiveLastSeen({
          viewerLastSeenEnabled: viewerPresence?.lastSeenEnabled ?? true,
          peerLastSeenEnabled: peerInfo?.lastSeenEnabled ?? true,
          peerLastSeenAt: peerInfo?.lastSeenAt ?? null,
        });
        const peerTitle = peerWallet
          ? peerInfo?.displayName?.trim() ||
            peerInfo?.skrDomain?.trim() ||
            `${peerWallet.slice(0, 4)}…${peerWallet.slice(-4)}`
          : null;
        dmMetaByRoom.set(rid, {
          peerWallet,
          peerLastSeenAt,
          peerTitle,
          peerAvatarUrl: peerInfo?.avatarUrl ?? null,
        });
      }
    }

    return c.json({
      rooms: allRooms.map((r) =>
        formatRoom(
          r,
          latestByRoom.get(r.id),
          canUserEditRoom({
            roomKind: r.kind,
            createdBy: r.created_by,
            walletAddress: auth?.walletAddress,
            memberRole: roleByRoom.get(r.id),
          }),
          dmMetaByRoom.get(r.id),
          {
            role: roleByRoom.get(r.id) ?? null,
            permissions: permsByRoom.get(r.id) ?? null,
            isMember: memberRoomIds.has(r.id),
          },
        ),
      ),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to load rooms';
    return c.json({ error: { code: 'INTERNAL_ERROR', message } }, 500);
  }
});

// Public Community Discovery Directory (registered before /:roomId routes)
roomRoutes.get('/api/rooms/discover', optionalAuth, async (c) => {
  const auth = c.get('auth');
  const q = (c.req.query('q') ?? '').trim().toLowerCase();
  const kind = (c.req.query('kind') ?? 'all').toLowerCase();

  try {
    const supabase = createSupabaseAdmin(c.env);
    let roomQuery = supabase
      .from('rooms')
      .select('*')
      .in('kind', kind === 'channel' ? ['channel'] : kind === 'group' ? ['group'] : ['channel', 'group'])
      .order('is_seeded', { ascending: false })
      .order('updated_at', { ascending: false })
      .limit(60);

    const { data: rawRooms, error: rErr } = await roomQuery;
    if (rErr) {
      return c.json({ error: { code: 'DB_ERROR', message: rErr.message } }, 500);
    }

    const publicRooms = ((rawRooms ?? []) as RoomRow[]).filter((r) => {
      if (r.visibility === 'private') return false;
      if (q) {
        const hay = `${r.title} ${r.description ?? ''} ${r.slug ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const ids = publicRooms.map((r) => r.id);
    const memberCounts = new Map<string, number>();
    const joinedSet = new Set<string>();
    const bannedSet = new Set<string>();

    if (ids.length > 0) {
      const memRes = await supabase
        .from('room_members')
        .select('room_id, wallet_address, is_banned')
        .in('room_id', ids);

      const rows =
        memRes.error && isSchemaNotMigratedError(memRes.error)
          ? (
              await supabase
                .from('room_members')
                .select('room_id, wallet_address')
                .in('room_id', ids)
            ).data ?? []
          : memRes.data ?? [];

      for (const row of rows as Array<Record<string, unknown>>) {
        const rid = row.room_id as string;
        const w = row.wallet_address as string;
        const banned = Boolean(row.is_banned);
        if (!banned) {
          memberCounts.set(rid, (memberCounts.get(rid) ?? 0) + 1);
        }
        if (auth && w === auth.walletAddress) {
          if (banned) bannedSet.add(rid);
          else joinedSet.add(rid);
        }
      }
    }

    return c.json({
      rooms: publicRooms
        .filter((r) => !bannedSet.has(r.id))
        .map((r) => ({
          ...formatRoom(r, null, false, undefined, { isMember: joinedSet.has(r.id) }),
          memberCount: memberCounts.get(r.id) ?? (r.is_seeded ? 1 : 0),
          isJoined: joinedSet.has(r.id),
        })),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Discovery query failed';
    return c.json({ error: { code: 'INTERNAL_ERROR', message } }, 500);
  }
});

// Join by invite code (registered before /:roomId routes)
roomRoutes.post('/api/rooms/join/:inviteCode', requireAuth, async (c) => {
  const inviteCode = c.req.param('inviteCode').trim();
  const auth = c.get('auth')!;
  if (!inviteCode || inviteCode.length < 4 || inviteCode.length > 64) {
    return c.json({ error: { code: 'INVALID_INVITE', message: 'Invalid invite code.' } }, 400);
  }

  try {
    const supabase = createSupabaseAdmin(c.env);
    const { data: room, error: rErr } = await supabase
      .from('rooms')
      .select('*')
      .eq('invite_code', inviteCode)
      .maybeSingle();

    if (rErr) {
      if (isSchemaNotMigratedError(rErr)) {
        return c.json(
          { error: { code: 'MIGRATION_REQUIRED', message: 'Invite links require migration 0004.' } },
          503,
        );
      }
      return c.json({ error: { code: 'DB_ERROR', message: rErr.message } }, 500);
    }

    if (!room || room.kind === 'dm') {
      return c.json({ error: { code: 'INVALID_INVITE', message: 'Invite link is invalid or revoked.' } }, 404);
    }

    const [{ data: existing }, { data: dbUser }] = await Promise.all([
      supabase
        .from('room_members')
        .select('*')
        .eq('room_id', room.id)
        .eq('wallet_address', auth.walletAddress)
        .maybeSingle(),
      supabase
        .from('users')
        .select('has_sgt')
        .eq('wallet_address', auth.walletAddress)
        .maybeSingle(),
    ]);

    if (existing?.is_banned) {
      return c.json({ error: { code: 'BANNED', message: 'You are banned from this room.' } }, 403);
    }

    if (room.is_sgt_gated && !dbUser?.has_sgt) {
      return c.json(
        {
          error: {
            code: 'SGT_REQUIRED',
            message: 'Server-verified Seeker Genesis Token required to join this room.',
          },
        },
        403,
      );
    }

    if (!existing) {
      const ins = await supabase.from('room_members').insert({
        room_id: room.id,
        wallet_address: auth.walletAddress,
        role: 'member',
        permissions: DEFAULT_MEMBER_PERMISSIONS,
      });
      if (ins.error && isSchemaNotMigratedError(ins.error)) {
        await supabase.from('room_members').insert({
          room_id: room.id,
          wallet_address: auth.walletAddress,
          role: 'member',
        });
      }
    }

    return c.json({
      joined: true,
      room: formatRoom(
        room as RoomRow,
        null,
        canUserEditRoom({
          roomKind: room.kind as 'channel' | 'group' | 'dm',
          createdBy: (room.created_by as string | null) ?? null,
          walletAddress: auth.walletAddress,
          memberRole: (existing?.role as string | null) ?? 'member',
        }),
        undefined,
        {
          role: (existing?.role as string | null) ?? 'member',
          permissions: normalizePermissions(existing?.permissions, (existing?.role as string | null) ?? 'member'),
          isMember: true,
        },
      ),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Could not join room';
    return c.json({ error: { code: 'INTERNAL_ERROR', message } }, 500);
  }
});

roomRoutes.post('/api/rooms', requireAuth, async (c) => {
  const auth = c.get('auth')!;
  try {
    const body = (await c.req.json()) as {
      kind?: 'channel' | 'group';
      title?: string;
      description?: string;
      avatarUrl?: string | null;
      isSgtGated?: boolean;
      visibility?: 'public' | 'private';
      announcementsOnly?: boolean;
    };

    const roomKind: 'channel' | 'group' = body.kind === 'channel' ? 'channel' : 'group';
    const visibility: 'public' | 'private' = body.visibility === 'private' ? 'private' : 'public';
    const announcementsOnly = Boolean(body.announcementsOnly);
    const title = normalizeRoomTitle(body.title ?? '');
    if (title.length < 2 || title.length > 60) {
      return c.json(
        { error: { code: 'INVALID_TITLE', message: 'Room title must be 2–60 characters.' } },
        400,
      );
    }

    const avatarChecked = validateAvatarInput(body.avatarUrl);
    if (!avatarChecked.ok) {
      return c.json({ error: { code: 'INVALID_AVATAR', message: avatarChecked.message } }, 400);
    }

    const supabase = createSupabaseAdmin(c.env);

    if (body.isSgtGated) {
      const { data: dbUser } = await supabase
        .from('users')
        .select('has_sgt')
        .eq('wallet_address', auth.walletAddress)
        .maybeSingle();

      if (!dbUser?.has_sgt) {
        return c.json(
          {
            error: {
              code: 'SGT_REQUIRED',
              message: 'Only server-verified Seeker Genesis Token holders can create SGT-gated rooms.',
            },
          },
          403,
        );
      }
    }

    const inviteCode = generateInviteCode();
    const baseInsert: Record<string, unknown> = {
      kind: roomKind,
      title,
      description: body.description?.trim().slice(0, 240) || null,
      is_sgt_gated: Boolean(body.isSgtGated),
      is_seeded: false,
      created_by: auth.walletAddress,
    };
    if (avatarChecked.value !== null) {
      baseInsert.avatar_url = avatarChecked.value;
    }

    let { data: room, error: roomErr } = await supabase
      .from('rooms')
      .insert({
        ...baseInsert,
        visibility,
        invite_code: inviteCode,
        announcements_only: announcementsOnly,
      })
      .select('*')
      .single();

    if (roomErr && isSchemaNotMigratedError(roomErr)) {
      const fb = await supabase.from('rooms').insert(baseInsert).select('*').single();
      room = fb.data;
      roomErr = fb.error;
    }

    if (roomErr || !room) {
      return c.json(
        { error: { code: 'DB_ERROR', message: roomErr?.message ?? 'Could not create room' } },
        500,
      );
    }

    const memIns = await supabase.from('room_members').insert({
      room_id: room.id,
      wallet_address: auth.walletAddress,
      role: 'owner',
      permissions: ADMIN_MEMBER_PERMISSIONS,
    });
    if (memIns.error && isSchemaNotMigratedError(memIns.error)) {
      await supabase.from('room_members').insert({
        room_id: room.id,
        wallet_address: auth.walletAddress,
        role: 'owner',
      });
    }

    // Auto-install built-in @vyronaintelbot in every newly created channel/group (best-effort)
    try {
      const { data: builtinBot } = await supabase
        .from('bots')
        .select('id')
        .eq('is_builtin', true)
        .eq('handle', 'vyronaintelbot')
        .maybeSingle();
      if (builtinBot?.id) {
        await supabase.from('room_bots').upsert(
          {
            room_id: room.id,
            bot_id: builtinBot.id,
            added_by: auth.walletAddress,
          },
          { onConflict: 'room_id,bot_id', ignoreDuplicates: true },
        );
      }
    } catch {
      // Non-fatal pre-0005
    }

    return c.json(
      {
        room: formatRoom(room as RoomRow, null, true, undefined, {
          role: 'owner',
          permissions: ADMIN_MEMBER_PERMISSIONS,
          isMember: true,
        }),
      },
      201,
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to create room';
    return c.json({ error: { code: 'INTERNAL_ERROR', message } }, 500);
  }
});

// Owner/Admin-only Channel & Group Settings update
roomRoutes.patch('/api/rooms/:roomId', requireAuth, async (c) => {
  const roomId = c.req.param('roomId');
  const auth = c.get('auth')!;

  try {
    const supabase = createSupabaseAdmin(c.env);
    const { data: room, error: roomErr } = await supabase
      .from('rooms')
      .select('*')
      .eq('id', roomId)
      .maybeSingle();

    if (roomErr || !room) {
      return c.json({ error: { code: 'NOT_FOUND', message: 'Room not found.' } }, 404);
    }

    if (room.kind === 'dm') {
      return c.json(
        { error: { code: 'DM_NOT_EDITABLE', message: 'Direct messages cannot be renamed.' } },
        400,
      );
    }

    const { data: membership } = await supabase
      .from('room_members')
      .select('role')
      .eq('room_id', roomId)
      .eq('wallet_address', auth.walletAddress)
      .maybeSingle();

    const allowed = canUserEditRoom({
      roomKind: room.kind as 'channel' | 'group' | 'dm',
      createdBy: (room.created_by as string | null) ?? null,
      walletAddress: auth.walletAddress,
      memberRole: (membership?.role as string | null) ?? null,
    });

    if (!allowed) {
      return c.json(
        {
          error: {
            code: 'FORBIDDEN',
            message: 'Only the channel owner or admin can edit these settings.',
          },
        },
        403,
      );
    }

    const body = (await c.req.json()) as {
      title?: string;
      description?: string | null;
      avatarUrl?: string | null;
      visibility?: 'public' | 'private';
      announcementsOnly?: boolean;
    };

    const updates: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };

    if (body.title !== undefined) {
      const cleanTitle = normalizeRoomTitle(String(body.title));
      if (cleanTitle.length < 2 || cleanTitle.length > 60) {
        return c.json(
          { error: { code: 'INVALID_TITLE', message: 'Name must be between 2 and 60 characters.' } },
          400,
        );
      }
      updates.title = cleanTitle;
    }

    if (body.description !== undefined) {
      const cleanDesc =
        body.description === null ? null : String(body.description).trim().slice(0, 240);
      updates.description = cleanDesc && cleanDesc.length > 0 ? cleanDesc : null;
    }

    if (body.avatarUrl !== undefined) {
      const checked = validateAvatarInput(body.avatarUrl);
      if (!checked.ok) {
        return c.json({ error: { code: 'INVALID_AVATAR', message: checked.message } }, 400);
      }
      updates.avatar_url = checked.value;
    }

    if (body.visibility === 'public' || body.visibility === 'private') {
      updates.visibility = body.visibility;
    }

    if (typeof body.announcementsOnly === 'boolean') {
      updates.announcements_only = body.announcementsOnly;
    }

    const { data: updated, error: updateErr } = await supabase
      .from('rooms')
      .update(updates)
      .eq('id', roomId)
      .select('*')
      .single();

    if (updateErr || !updated) {
      return c.json(
        { error: { code: 'DB_ERROR', message: updateErr?.message ?? 'Could not update channel settings' } },
        500,
      );
    }

    return c.json({ room: formatRoom(updated as RoomRow, null, true) });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Could not update channel settings';
    return c.json({ error: { code: 'INTERNAL_ERROR', message } }, 500);
  }
});

roomRoutes.post('/api/rooms/dm', requireAuth, async (c) => {
  const auth = c.get('auth')!;
  try {
    const body = (await c.req.json()) as { peerWallet?: string };
    const peerWallet = body.peerWallet?.trim() ?? '';

    if (!isValidSolanaAddress(peerWallet)) {
      return c.json(
        { error: { code: 'INVALID_WALLET', message: 'Valid Solana base58 peerWallet is required.' } },
        400,
      );
    }
    if (peerWallet === auth.walletAddress) {
      return c.json(
        { error: { code: 'INVALID_PEER', message: 'Cannot start a 1:1 DM with yourself.' } },
        400,
      );
    }

    const supabase = createSupabaseAdmin(c.env);

    // Check blocks in either direction
    const { data: blocks } = await supabase
      .from('moderation_reports_blocks')
      .select('id')
      .eq('action_type', 'block')
      .or(
        `and(reporter_wallet.eq.${auth.walletAddress},target_wallet.eq.${peerWallet}),and(reporter_wallet.eq.${peerWallet},target_wallet.eq.${auth.walletAddress})`,
      );

    if (blocks && blocks.length > 0) {
      return c.json(
        { error: { code: 'BLOCKED', message: 'Cannot open a DM because one of the accounts has blocked the other.' } },
        403,
      );
    }

    // Deterministic slug for 1:1 DM (preserves exact base58 case, sorted lexicographically)
    const [a, b] = [auth.walletAddress, peerWallet].sort();
    const dmSlug = `dm:${a}:${b}`;

    const { data: existing } = await supabase
      .from('rooms')
      .select('*')
      .eq('slug', dmSlug)
      .maybeSingle();

    if (existing) {
      return c.json({ room: formatRoom(existing as RoomRow) });
    }

    // Ensure peer exists in users table so room_members FK succeeds
    await supabase
      .from('users')
      .upsert({ wallet_address: peerWallet }, { onConflict: 'wallet_address', ignoreDuplicates: true });

    const shortPeer = `${peerWallet.slice(0, 4)}…${peerWallet.slice(-4)}`;
    const { data: room, error: createErr } = await supabase
      .from('rooms')
      .insert({
        slug: dmSlug,
        kind: 'dm',
        title: `DM · ${shortPeer}`,
        description: `Direct message between ${auth.walletAddress.slice(0, 4)}… and ${shortPeer}`,
        is_sgt_gated: false,
        is_seeded: false,
        created_by: auth.walletAddress,
      })
      .select('*')
      .single();

    if (createErr || !room) {
      return c.json(
        { error: { code: 'DB_ERROR', message: createErr?.message ?? 'Could not create DM' } },
        500,
      );
    }

    await supabase.from('room_members').insert([
      { room_id: room.id, wallet_address: auth.walletAddress, role: 'member' },
      { room_id: room.id, wallet_address: peerWallet, role: 'member' },
    ]);

    return c.json({ room: formatRoom(room as RoomRow) }, 201);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to open DM';
    return c.json({ error: { code: 'INTERNAL_ERROR', message } }, 500);
  }
});

roomRoutes.get('/api/rooms/:roomId/messages', optionalAuth, async (c) => {
  const roomId = c.req.param('roomId');
  const auth = c.get('auth');

  try {
    const supabase = createSupabaseAdmin(c.env);
    const { data: room, error: roomErr } = await supabase
      .from('rooms')
      .select('*')
      .eq('id', roomId)
      .maybeSingle();

    if (roomErr || !room) {
      return c.json({ error: { code: 'NOT_FOUND', message: 'Room not found.' } }, 404);
    }

    let memberRole: string | null = null;
    let memberPermissions: MemberPermissions | null = null;
    let isMember = false;
    let isBanned = false;

    if (auth) {
      const memFirst = await supabase
        .from('room_members')
        .select('wallet_address, role, permissions, is_banned')
        .eq('room_id', roomId)
        .eq('wallet_address', auth.walletAddress)
        .maybeSingle();

      const member =
        memFirst.error && isSchemaNotMigratedError(memFirst.error)
          ? (
              await supabase
                .from('room_members')
                .select('wallet_address, role')
                .eq('room_id', roomId)
                .eq('wallet_address', auth.walletAddress)
                .maybeSingle()
            ).data
          : memFirst.data;

      if (member) {
        isMember = true;
        memberRole = (member.role as string | null) ?? null;
        isBanned = Boolean((member as Record<string, unknown>).is_banned);
        memberPermissions = normalizePermissions(
          (member as Record<string, unknown>).permissions,
          memberRole,
        );
      }
    }

    const roomVisibility: 'public' | 'private' =
      (room.visibility as string | null) === 'private' ? 'private' : 'public';

    if (isBanned) {
      return c.json({ error: { code: 'BANNED', message: 'You are banned from this room.' } }, 403);
    }

    const readable = isRoomReadableByActor({
      roomKind: room.kind as 'channel' | 'group' | 'dm',
      visibility: roomVisibility,
      isMember,
      isBanned,
    });

    if (!readable) {
      return c.json(
        {
          error: {
            code: auth ? 'FORBIDDEN' : 'UNAUTHORIZED',
            message: auth ? 'Join this room to view messages.' : 'Sign in required to view this room.',
          },
        },
        auth ? 403 : 401,
      );
    }

    let blockedWallets = new Set<string>();
    if (auth) {
      const { data: blocks } = await supabase
        .from('moderation_reports_blocks')
        .select('target_wallet')
        .eq('reporter_wallet', auth.walletAddress)
        .eq('action_type', 'block');

      blockedWallets = new Set(
        (blocks ?? [])
          .map((b) => b.target_wallet as string | null)
          .filter((w): w is string => Boolean(w)),
      );
    }

    const q = (c.req.query('q') ?? '').trim();
    const topicId = (c.req.query('topicId') ?? '').trim();

    let msgQuery = supabase
      .from('messages')
      .select('*')
      .eq('room_id', roomId)
      .is('deleted_at', null);

    if (q.length > 0) {
      msgQuery = msgQuery.ilike('body', `%${q.replace(/[%_]/g, '')}%`);
    }
    if (topicId.length > 0) {
      msgQuery = msgQuery.eq('topic_id', topicId);
    }

    let { data: rawMessages, error: msgErr } = await msgQuery
      .order('created_at', { ascending: true })
      .limit(100);

    if (msgErr && topicId && isSchemaNotMigratedError(msgErr)) {
      const fb = await supabase
        .from('messages')
        .select('*')
        .eq('room_id', roomId)
        .is('deleted_at', null)
        .order('created_at', { ascending: true })
        .limit(100);
      rawMessages = fb.data;
      msgErr = fb.error;
    }

    if (msgErr) {
      return c.json({ error: { code: 'DB_ERROR', message: msgErr.message } }, 500);
    }

    const visibleMessages = (rawMessages ?? []).filter((m) => {
      if (m.sender_wallet && blockedWallets.has(m.sender_wallet as string)) return false;
      if (
        !isMessageDispatched({
          scheduled_for: m.scheduled_for as string | null | undefined,
          dispatched_at: m.dispatched_at as string | null | undefined,
        })
      ) {
        return false;
      }
      return true;
    });

    const senderWallets = Array.from(
      new Set(
        visibleMessages
          .map((m) => m.sender_wallet as string | null)
          .filter((w): w is string => Boolean(w)),
      ),
    );

    const profileMap = new Map<
      string,
      { skrDomain: string | null; hasSgt: boolean; displayName: string | null }
    >();

    if (senderWallets.length > 0) {
      const { data: profiles } = await supabase
        .from('users')
        .select('wallet_address, skr_domain, has_sgt, display_name')
        .in('wallet_address', senderWallets);

      for (const p of profiles ?? []) {
        profileMap.set(p.wallet_address as string, {
          skrDomain: (p.skr_domain as string | null) ?? null,
          hasSgt: Boolean(p.has_sgt),
          displayName: (p.display_name as string | null) ?? null,
        });
      }
    }

    // Resolve Read Receipts & DM Last Seen (gracefully degrades if 0003 migration not yet applied)
    let peerWallet: string | null = null;
    let peerLastSeenAt: string | null = null;
    let peerTitle: string | null = null;
    let peerAvatarUrl: string | null = null;
    let peerLastReadAt: string | null = null;
    let readBy: Array<{ walletAddress: string; lastReadAt: string }> = [];

    if (auth) {
      if (room.kind === 'dm') {
        const { data: dmMembers } = await supabase
          .from('room_members')
          .select('wallet_address')
          .eq('room_id', roomId);
        peerWallet =
          (dmMembers ?? [])
            .map((m) => m.wallet_address as string)
            .find((w) => w !== auth.walletAddress) ?? null;
      }

      const readsRes = await supabase
        .from('room_reads')
        .select('wallet_address, last_read_at')
        .eq('room_id', roomId);

      const readerRows = !readsRes.error ? (readsRes.data ?? []) : [];
      const privacyWallets = new Set<string>([auth.walletAddress]);
      if (peerWallet) privacyWallets.add(peerWallet);
      for (const r of readerRows) {
        privacyWallets.add(r.wallet_address as string);
      }

      const privacyRes = await supabase
        .from('users')
        .select('wallet_address, display_name, skr_domain, avatar_url, read_receipts_enabled, last_seen_enabled, last_seen_at')
        .in('wallet_address', Array.from(privacyWallets));

      const privacyRows =
        privacyRes.error && isSchemaNotMigratedError(privacyRes.error)
          ? (
              await supabase
                .from('users')
                .select('wallet_address, display_name, skr_domain, avatar_url')
                .in('wallet_address', Array.from(privacyWallets))
            ).data ?? []
          : privacyRes.data ?? [];

      const privacyMap = new Map<
        string,
        {
          readReceiptsEnabled: boolean;
          lastSeenEnabled: boolean;
          lastSeenAt: string | null;
          displayName: string | null;
          skrDomain: string | null;
          avatarUrl: string | null;
        }
      >();
      for (const p of privacyRows as Array<Record<string, unknown>>) {
        privacyMap.set(p.wallet_address as string, {
          readReceiptsEnabled: (p.read_receipts_enabled as boolean | null | undefined) ?? true,
          lastSeenEnabled: (p.last_seen_enabled as boolean | null | undefined) ?? true,
          lastSeenAt: (p.last_seen_at as string | null | undefined) ?? null,
          displayName: (p.display_name as string | null | undefined) ?? null,
          skrDomain: (p.skr_domain as string | null | undefined) ?? null,
          avatarUrl: (p.avatar_url as string | null | undefined) ?? null,
        });
      }

      const viewerPrivacy = privacyMap.get(auth.walletAddress);
      const viewerReadReceipts = viewerPrivacy?.readReceiptsEnabled ?? true;

      if (peerWallet) {
        const peerPrivacy = privacyMap.get(peerWallet);
        peerLastSeenAt = resolveEffectiveLastSeen({
          viewerLastSeenEnabled: viewerPrivacy?.lastSeenEnabled ?? true,
          peerLastSeenEnabled: peerPrivacy?.lastSeenEnabled ?? true,
          peerLastSeenAt: peerPrivacy?.lastSeenAt ?? null,
        });
        peerTitle =
          peerPrivacy?.displayName?.trim() ||
          peerPrivacy?.skrDomain?.trim() ||
          `${peerWallet.slice(0, 4)}…${peerWallet.slice(-4)}`;
        peerAvatarUrl = peerPrivacy?.avatarUrl ?? null;
      }

      if (viewerReadReceipts) {
        const otherReads: Array<{ walletAddress: string; lastReadAt: string }> = [];
        for (const row of readerRows) {
          const w = row.wallet_address as string;
          if (w === auth.walletAddress) continue;
          const p = privacyMap.get(w);
          const effective = resolveEffectiveReadReceipt({
            viewerReadReceiptsEnabled: viewerReadReceipts,
            peerReadReceiptsEnabled: p?.readReceiptsEnabled ?? true,
            peerLastReadAt: row.last_read_at as string,
          });
          if (effective) {
            otherReads.push({ walletAddress: w, lastReadAt: effective });
          }
        }
        readBy = otherReads;

        if (peerWallet) {
          const dmRead = otherReads.find((r) => r.walletAddress === peerWallet);
          peerLastReadAt = dmRead?.lastReadAt ?? null;
        } else if (otherReads.length > 0) {
          // For groups/channels, latest read cursor among peers who allow read receipts
          otherReads.sort((a, b) => Date.parse(b.lastReadAt) - Date.parse(a.lastReadAt));
          peerLastReadAt = otherReads[0].lastReadAt;
        }
      }
    }

    // Load live poll state for any kind='poll' messages (gracefully skipped pre-0004)
    const pollByMessageId = new Map<string, ReturnType<typeof buildPollState>>();
    const pollMsgIds = visibleMessages.filter((m) => m.kind === 'poll').map((m) => m.id as string);
    if (pollMsgIds.length > 0) {
      const pollsRes = await supabase.from('polls').select('*').in('message_id', pollMsgIds);
      if (!pollsRes.error && pollsRes.data && pollsRes.data.length > 0) {
        const pollIds = pollsRes.data.map((p) => p.id as string);
        const votesRes = await supabase
          .from('poll_votes')
          .select('poll_id, voter_wallet, option_index')
          .in('poll_id', pollIds);
        const votesByPoll = new Map<string, Array<{ voter_wallet: string; option_index: number }>>();
        for (const v of votesRes.data ?? []) {
          const pid = v.poll_id as string;
          const arr = votesByPoll.get(pid) ?? [];
          arr.push({
            voter_wallet: v.voter_wallet as string,
            option_index: Number(v.option_index),
          });
          votesByPoll.set(pid, arr);
        }
        for (const p of pollsRes.data) {
          if (!p.message_id) continue;
          pollByMessageId.set(
            p.message_id as string,
            buildPollState({
              poll: {
                id: p.id as string,
                room_id: p.room_id as string,
                message_id: p.message_id as string | null,
                creator_wallet: p.creator_wallet as string,
                question: p.question as string,
                kind: p.kind as 'poll' | 'quiz',
                options: (p.options as string[]) ?? [],
                correct_option_index: (p.correct_option_index as number | null) ?? null,
                explanation: (p.explanation as string | null) ?? null,
                is_anonymous: Boolean(p.is_anonymous),
                closes_at: (p.closes_at as string | null) ?? null,
                created_at: p.created_at as string,
              },
              votes: votesByPoll.get(p.id as string) ?? [],
              viewerWallet: auth?.walletAddress ?? null,
            }),
          );
        }
      }
    }

    // Load room topics (gracefully skipped pre-0004)
    const topicsRes = await supabase
      .from('room_topics')
      .select('id, room_id, title, color, created_by, created_at')
      .eq('room_id', roomId)
      .order('created_at', { ascending: true });
    const topics =
      !topicsRes.error && topicsRes.data
        ? topicsRes.data.map((t) => ({
            id: t.id as string,
            roomId: t.room_id as string,
            title: t.title as string,
            color: (t.color as string) || '#9945FF',
            createdBy: (t.created_by as string | null) ?? null,
            createdAt: t.created_at as string,
          }))
        : [];

    // Load installed room bots + always include built-in @vyronaintelbot in every chat/group/channel
    let roomBots: ReturnType<typeof formatBotPublic>[] = [];
    const [rbRes, builtinBotRes] = await Promise.all([
      supabase.from('room_bots').select('bot_id').eq('room_id', roomId),
      supabase
        .from('bots')
        .select('id, handle, display_name, description, avatar_url, owner_wallet, webhook_url, commands, is_builtin, created_at')
        .eq('is_builtin', true)
        .eq('handle', 'vyronaintelbot')
        .maybeSingle(),
    ]);

    const botById = new Map<string, ReturnType<typeof formatBotPublic>>();
    if (!builtinBotRes.error && builtinBotRes.data) {
      const formatted = formatBotPublic(builtinBotRes.data as Parameters<typeof formatBotPublic>[0]);
      botById.set(formatted.id, formatted);
    }
    if (!rbRes.error && rbRes.data && rbRes.data.length > 0) {
      const bIds = rbRes.data.map((r) => r.bot_id as string);
      const bRes = await supabase
        .from('bots')
        .select('id, handle, display_name, description, avatar_url, owner_wallet, webhook_url, commands, is_builtin, created_at')
        .in('id', bIds);
      if (!bRes.error && bRes.data) {
        for (const row of bRes.data as Parameters<typeof formatBotPublic>[0][]) {
          const formatted = formatBotPublic(row);
          if (!botById.has(formatted.id)) {
            botById.set(formatted.id, formatted);
          }
        }
      }
    }
    roomBots = Array.from(botById.values());

    // Batch-sign short-lived (~1h) read URLs for private voice/file attachments ONLY for authorized room readers
    const attachmentPaths: string[] = [];
    for (const m of visibleMessages) {
      const baseMeta = (m.metadata ?? {}) as Record<string, unknown>;
      const att = baseMeta.attachment as StoredAttachmentMeta | undefined;
      if (att?.storagePath) {
        attachmentPaths.push(att.storagePath);
      }
    }
    const signedUrlMap = await createSignedReadUrlMap(c.env, attachmentPaths);

    const messages = visibleMessages.map((m) => {
      const sender = m.sender_wallet ? profileMap.get(m.sender_wallet as string) : null;
      const baseMeta = (m.metadata ?? {}) as Record<string, unknown>;
      const livePoll = pollByMessageId.get(m.id as string);
      const botMeta = baseMeta.bot as { handle?: string; displayName?: string } | undefined;
      const rawAtt = baseMeta.attachment as StoredAttachmentMeta | undefined;
      const hydratedAttachment = rawAtt
        ? {
            ...rawAtt,
            signedUrl: signedUrlMap.get(rawAtt.storagePath) ?? null,
          }
        : undefined;
      const enrichedMeta: Record<string, unknown> = {
        ...baseMeta,
        ...(livePoll ? { poll: livePoll } : {}),
        ...(hydratedAttachment ? { attachment: hydratedAttachment } : {}),
      };
      return {
        id: m.id,
        roomId: m.room_id,
        senderWallet: m.sender_wallet,
        senderSkrDomain: sender?.skrDomain ?? (botMeta?.handle ? `@${botMeta.handle}` : null),
        senderHasSgt: sender?.hasSgt ?? false,
        senderDisplayName: sender?.displayName ?? botMeta?.displayName ?? null,
        botId: (m.bot_id as string | null) ?? null,
        replyToId: m.reply_to_id,
        topicId: (m.topic_id as string | null) ?? null,
        kind: m.kind,
        body: m.body,
        metadata: enrichedMeta,
        reactions: m.reactions ?? {},
        isPinned: Boolean(m.is_pinned),
        editedAt: (m.edited_at as string | null) ?? null,
        forwardedFrom: m.forwarded_from ?? null,
        scheduledFor: (m.scheduled_for as string | null) ?? null,
        dispatchedAt: (m.dispatched_at as string | null) ?? null,
        encryptionVersion: m.encryption_version ?? null,
        createdAt: m.created_at,
      };
    });

    const canEdit = canUserEditRoom({
      roomKind: room.kind as 'channel' | 'group' | 'dm',
      createdBy: (room.created_by as string | null) ?? null,
      walletAddress: auth?.walletAddress,
      memberRole,
    });

    return c.json({
      room: formatRoom(
        room as RoomRow,
        null,
        canEdit,
        { peerWallet, peerLastSeenAt, peerTitle, peerAvatarUrl },
        {
          role: memberRole,
          permissions: memberPermissions,
          isMember,
        },
      ),
      messages,
      topics,
      bots: roomBots,
      peerLastReadAt,
      readBy,
      peerLastSeenAt,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to load messages';
    return c.json({ error: { code: 'INTERNAL_ERROR', message } }, 500);
  }
});

roomRoutes.post('/api/rooms/:roomId/messages', requireAuth, async (c) => {
  const roomId = c.req.param('roomId');
  const auth = c.get('auth')!;

  try {
    const body = (await c.req.json()) as {
      body?: string;
      replyToId?: string | null;
      topicId?: string | null;
      mediaUrl?: string | null;
      attachment?: {
        storagePath?: string;
        kind?: 'voice' | 'file';
        mimeType?: string;
        sizeBytes?: number;
        fileName?: string;
        durationMs?: number | null;
      } | null;
      metadata?: Record<string, unknown>;
      tokenCardRef?: { assetType: 'solana_token' | 'rwa'; id: string } | null;
      scheduledFor?: string | null;
    };

    let validatedMediaUrl: string | null = null;
    if (body.mediaUrl !== undefined && body.mediaUrl !== null && String(body.mediaUrl).trim() !== '') {
      const checkedMedia = validateAvatarInput(body.mediaUrl);
      if (!checkedMedia.ok) {
        return c.json({ error: { code: 'INVALID_MEDIA', message: checkedMedia.message } }, 400);
      }
      validatedMediaUrl = checkedMedia.value;
    }

    const hasAttachment = Boolean(body.attachment && typeof body.attachment === 'object');
    const rawText = body.body?.trim() ?? '';
    const defaultAttachmentBody =
      hasAttachment && body.attachment?.kind === 'voice'
        ? 'Voice message'
        : hasAttachment
          ? body.attachment?.fileName?.trim() || 'Shared file'
          : '';
    const text = rawText.length > 0 ? rawText : validatedMediaUrl ? 'Photo' : defaultAttachmentBody;
    if (text.length === 0 || text.length > 2000) {
      return c.json(
        { error: { code: 'INVALID_BODY', message: 'Message body must be 1–2000 characters.' } },
        400,
      );
    }

    let scheduledIso: string | null = null;
    if (body.scheduledFor !== undefined && body.scheduledFor !== null && String(body.scheduledFor).trim() !== '') {
      const checked = validateScheduledFor(body.scheduledFor);
      if (!checked.ok) {
        return c.json({ error: { code: 'INVALID_SCHEDULE', message: checked.message } }, 400);
      }
      scheduledIso = checked.iso;
    }

    const supabase = createSupabaseAdmin(c.env);
    const [{ data: room }, { data: dbUser }, memberRes] = await Promise.all([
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

    const memberRow = memberRes.data as Record<string, unknown> | null;
    const postCheck = canPostInRoom({
      roomKind: room.kind as 'channel' | 'group' | 'dm',
      visibility: (room.visibility as string | null) === 'private' ? 'private' : 'public',
      announcementsOnly: Boolean(room.announcements_only),
      isSgtGated: Boolean(room.is_sgt_gated),
      actorHasSgt: Boolean(dbUser?.has_sgt),
      actorWallet: auth.walletAddress,
      roomCreatedBy: (room.created_by as string | null) ?? null,
      member: memberRow
        ? {
            role: memberRow.role as string,
            permissions: memberRow.permissions,
            mutedUntil: (memberRow.muted_until as string | null) ?? null,
            isBanned: Boolean(memberRow.is_banned),
          }
        : null,
    });

    if (!postCheck.ok) {
      return c.json({ error: { code: postCheck.code, message: postCheck.message } }, postCheck.status);
    }

    if (room.kind === 'dm') {
      const { data: members } = await supabase
        .from('room_members')
        .select('wallet_address')
        .eq('room_id', roomId);
      const peer = (members ?? [])
        .map((m) => m.wallet_address as string)
        .find((w) => w !== auth.walletAddress);

      if (peer) {
        const { data: blocks } = await supabase
          .from('moderation_reports_blocks')
          .select('id')
          .eq('action_type', 'block')
          .or(
            `and(reporter_wallet.eq.${auth.walletAddress},target_wallet.eq.${peer}),and(reporter_wallet.eq.${peer},target_wallet.eq.${auth.walletAddress})`,
          );
        if (blocks && blocks.length > 0) {
          return c.json(
            { error: { code: 'BLOCKED', message: 'Messaging is disabled because a block is active.' } },
            403,
          );
        }
      }
    }

    const metadata: Record<string, unknown> = { ...(body.metadata ?? {}) };
    if (validatedMediaUrl) {
      metadata.media = { url: validatedMediaUrl, kind: 'image' };
    }
    let messageKind: 'text' | 'token_card' | 'voice' | 'file' = 'text';
    let verifiedAttachmentSignedUrl: string | null = null;
    let verifiedAttachmentMeta: StoredAttachmentMeta | null = null;

    if (hasAttachment && body.attachment) {
      const verified = await verifyUploadedAttachment(c.env, auth.walletAddress, body.attachment);
      if (!verified.ok) {
        return c.json({ error: { code: verified.code, message: verified.message } }, verified.status);
      }
      verifiedAttachmentMeta = verified.attachment;
      verifiedAttachmentSignedUrl = verified.signedUrl;
      metadata.attachment = verified.attachment;
      messageKind = verified.attachment.kind;
    } else if (body.tokenCardRef?.id && (body.tokenCardRef.assetType === 'solana_token' || body.tokenCardRef.assetType === 'rwa')) {
      const card = await buildUnfurledTokenCard(c.env, body.tokenCardRef);
      if (card) {
        metadata.tokenCard = card;
        messageKind = 'token_card';
      }
    } else {
      const detectedAddress = extractFirstSolanaAddress(text);
      if (detectedAddress) {
        const card = await buildUnfurledTokenCard(c.env, {
          assetType: 'solana_token',
          id: detectedAddress,
        });
        if (card) {
          metadata.tokenCard = card;
        }
      }
    }

    const insertRow: Record<string, unknown> = {
      room_id: roomId,
      sender_wallet: auth.walletAddress,
      reply_to_id: body.replyToId || null,
      kind: messageKind,
      body: text,
      metadata,
      encryption_version: null, // Post-MVP E2EE seam
    };
    if (body.topicId) {
      insertRow.topic_id = body.topicId;
    }
    if (scheduledIso) {
      insertRow.scheduled_for = scheduledIso;
      insertRow.dispatched_at = null;
    }

    const { data: inserted, error: insErr } = await supabase
      .from('messages')
      .insert(insertRow)
      .select('*')
      .single();

    if (insErr || !inserted) {
      return c.json(
        { error: { code: 'DB_ERROR', message: insErr?.message ?? 'Could not send message' } },
        500,
      );
    }

    const responseMeta: Record<string, unknown> = { ...((inserted.metadata ?? {}) as Record<string, unknown>) };
    if (verifiedAttachmentMeta) {
      responseMeta.attachment = {
        ...verifiedAttachmentMeta,
        signedUrl: verifiedAttachmentSignedUrl,
      };
    }

    const messageDto = {
      id: inserted.id,
      roomId: inserted.room_id,
      senderWallet: inserted.sender_wallet,
      senderSkrDomain: (dbUser?.skr_domain as string | null) ?? null,
      senderHasSgt: Boolean(dbUser?.has_sgt),
      senderDisplayName: (dbUser?.display_name as string | null) ?? null,
      replyToId: inserted.reply_to_id,
      kind: inserted.kind,
      body: inserted.body,
      metadata: responseMeta,
      reactions: inserted.reactions ?? {},
      isPinned: Boolean(inserted.is_pinned),
      editedAt: (inserted.edited_at as string | null) ?? null,
      forwardedFrom: inserted.forwarded_from ?? null,
      scheduledFor: (inserted.scheduled_for as string | null) ?? null,
      dispatchedAt: (inserted.dispatched_at as string | null) ?? null,
      encryptionVersion: inserted.encryption_version ?? null,
      createdAt: inserted.created_at,
    };

    if (!scheduledIso) {
      await supabase
        .from('rooms')
        .update({ updated_at: new Date().toISOString() })
        .eq('id', roomId);

      await broadcastRealtime(c.env, `room:${roomId}`, 'message:new', { message: messageDto });

      if (!hasAttachment && text.startsWith('/')) {
        await dispatchRoomSlashCommand(c.env, {
          roomId,
          messageId: inserted.id as string,
          senderWallet: auth.walletAddress,
          text,
          topicId: body.topicId ?? null,
        }).catch(() => {});
      }
    }

    return c.json({ message: messageDto, scheduled: Boolean(scheduledIso) }, 201);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to send message';
    return c.json({ error: { code: 'INTERNAL_ERROR', message } }, 500);
  }
});

roomRoutes.post('/api/rooms/:roomId/messages/:messageId/reactions', requireAuth, async (c) => {
  const roomId = c.req.param('roomId');
  const messageId = c.req.param('messageId');
  const auth = c.get('auth')!;

  try {
    const body = (await c.req.json()) as { emoji?: string };
    const emoji = body.emoji?.trim() ?? '';
    if (!emoji || emoji.length > 16) {
      return c.json(
        { error: { code: 'INVALID_EMOJI', message: 'Valid emoji string is required.' } },
        400,
      );
    }

    const supabase = createSupabaseAdmin(c.env);
    const { data: msg } = await supabase
      .from('messages')
      .select('id, room_id, reactions')
      .eq('id', messageId)
      .eq('room_id', roomId)
      .is('deleted_at', null)
      .maybeSingle();

    if (!msg) {
      return c.json({ error: { code: 'NOT_FOUND', message: 'Message not found.' } }, 404);
    }

    const current = (msg.reactions ?? {}) as Record<string, string[]>;
    const existingList = Array.isArray(current[emoji]) ? [...current[emoji]] : [];
    const idx = existingList.indexOf(auth.walletAddress);
    if (idx >= 0) {
      existingList.splice(idx, 1);
    } else {
      existingList.push(auth.walletAddress);
    }

    const nextReactions: Record<string, string[]> = { ...current };
    if (existingList.length === 0) {
      delete nextReactions[emoji];
    } else {
      nextReactions[emoji] = existingList;
    }

    const { error: updErr } = await supabase
      .from('messages')
      .update({ reactions: nextReactions })
      .eq('id', messageId);

    if (updErr) {
      return c.json({ error: { code: 'DB_ERROR', message: updErr.message } }, 500);
    }

    await broadcastRealtime(c.env, `room:${roomId}`, 'reaction:update', {
      roomId,
      messageId,
      reactions: nextReactions,
    });

    return c.json({ messageId, reactions: nextReactions });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to update reaction';
    return c.json({ error: { code: 'INTERNAL_ERROR', message } }, 500);
  }
});

roomRoutes.post('/api/rooms/:roomId/messages/:messageId/pin', requireAuth, async (c) => {
  const roomId = c.req.param('roomId');
  const messageId = c.req.param('messageId');
  const auth = c.get('auth')!;

  try {
    const body = (await c.req.json()) as { pinned?: boolean };
    const pinned = Boolean(body.pinned);

    const supabase = createSupabaseAdmin(c.env);
    const [{ data: room }, { data: msg }] = await Promise.all([
      supabase.from('rooms').select('id, created_by, is_seeded').eq('id', roomId).maybeSingle(),
      supabase
        .from('messages')
        .select('id, sender_wallet')
        .eq('id', messageId)
        .eq('room_id', roomId)
        .is('deleted_at', null)
        .maybeSingle(),
    ]);

    if (!room || !msg) {
      return c.json({ error: { code: 'NOT_FOUND', message: 'Room or message not found.' } }, 404);
    }

    const canPin =
      room.created_by === auth.walletAddress ||
      (!room.is_seeded && msg.sender_wallet === auth.walletAddress);

    if (!canPin) {
      return c.json(
        { error: { code: 'FORBIDDEN', message: 'Only the room owner can pin messages here.' } },
        403,
      );
    }

    await supabase.from('messages').update({ is_pinned: pinned }).eq('id', messageId);
    await supabase
      .from('rooms')
      .update({ pinned_message_id: pinned ? messageId : null })
      .eq('id', roomId);

    return c.json({
      roomId,
      pinnedMessageId: pinned ? messageId : null,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to pin message';
    return c.json({ error: { code: 'INTERNAL_ERROR', message } }, 500);
  }
});

// Edit own text message (DM or room)
roomRoutes.patch('/api/rooms/:roomId/messages/:messageId', requireAuth, async (c) => {
  const roomId = c.req.param('roomId');
  const messageId = c.req.param('messageId');
  const auth = c.get('auth')!;

  try {
    const body = (await c.req.json()) as { body?: string };
    const text = body.body?.trim() ?? '';
    if (text.length === 0 || text.length > 2000) {
      return c.json(
        { error: { code: 'INVALID_BODY', message: 'Message body must be 1–2000 characters.' } },
        400,
      );
    }

    const supabase = createSupabaseAdmin(c.env);
    const { data: msg } = await supabase
      .from('messages')
      .select('id, room_id, sender_wallet, kind')
      .eq('id', messageId)
      .eq('room_id', roomId)
      .is('deleted_at', null)
      .maybeSingle();

    if (!msg) {
      return c.json({ error: { code: 'NOT_FOUND', message: 'Message not found.' } }, 404);
    }

    const permission = canEditMessage({
      senderWallet: msg.sender_wallet as string | null,
      actorWallet: auth.walletAddress,
      kind: msg.kind as string,
    });
    if (!permission.ok) {
      return c.json(
        { error: { code: permission.code, message: permission.message } },
        permission.status,
      );
    }

    const nowIso = new Date().toISOString();
    const { data: updated, error: updErr } = await supabase
      .from('messages')
      .update({ body: text, edited_at: nowIso })
      .eq('id', messageId)
      .select('*')
      .single();

    if (updErr || !updated) {
      return c.json(
        { error: { code: 'DB_ERROR', message: updErr?.message ?? 'Could not edit message' } },
        500,
      );
    }

    await broadcastRealtime(c.env, `room:${roomId}`, 'message:edit', {
      roomId,
      messageId,
      body: text,
      editedAt: nowIso,
    });

    return c.json({
      message: {
        id: updated.id,
        roomId: updated.room_id,
        body: updated.body,
        editedAt: updated.edited_at ?? nowIso,
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to edit message';
    return c.json({ error: { code: 'INTERNAL_ERROR', message } }, 500);
  }
});

// Soft-delete own message (or room owner/mod in non-DM rooms)
roomRoutes.delete('/api/rooms/:roomId/messages/:messageId', requireAuth, async (c) => {
  const roomId = c.req.param('roomId');
  const messageId = c.req.param('messageId');
  const auth = c.get('auth')!;

  try {
    const supabase = createSupabaseAdmin(c.env);
    const [{ data: room }, { data: msg }, { data: member }] = await Promise.all([
      supabase.from('rooms').select('id, kind, created_by, pinned_message_id').eq('id', roomId).maybeSingle(),
      supabase
        .from('messages')
        .select('id, room_id, sender_wallet, is_pinned')
        .eq('id', messageId)
        .eq('room_id', roomId)
        .is('deleted_at', null)
        .maybeSingle(),
      supabase
        .from('room_members')
        .select('role')
        .eq('room_id', roomId)
        .eq('wallet_address', auth.walletAddress)
        .maybeSingle(),
    ]);

    if (!room || !msg) {
      return c.json({ error: { code: 'NOT_FOUND', message: 'Message not found.' } }, 404);
    }

    const allowed = canDeleteMessage({
      senderWallet: msg.sender_wallet as string | null,
      actorWallet: auth.walletAddress,
      roomKind: room.kind as 'channel' | 'group' | 'dm',
      roomCreatedBy: room.created_by as string | null,
      actorRole: (member?.role as string | null) ?? null,
    });

    if (!allowed) {
      return c.json(
        { error: { code: 'FORBIDDEN', message: 'You do not have permission to delete this message.' } },
        403,
      );
    }

    const nowIso = new Date().toISOString();
    const { error: delErr } = await supabase
      .from('messages')
      .update({ deleted_at: nowIso, is_pinned: false })
      .eq('id', messageId);

    if (delErr) {
      return c.json({ error: { code: 'DB_ERROR', message: delErr.message } }, 500);
    }

    if (room.pinned_message_id === messageId) {
      await supabase.from('rooms').update({ pinned_message_id: null }).eq('id', roomId);
    }

    await broadcastRealtime(c.env, `room:${roomId}`, 'message:delete', {
      roomId,
      messageId,
      deletedAt: nowIso,
    });

    return c.json({ deleted: true, roomId, messageId });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to delete message';
    return c.json({ error: { code: 'INTERNAL_ERROR', message } }, 500);
  }
});

// Forward a message into another room or DM
roomRoutes.post('/api/rooms/:roomId/messages/:messageId/forward', requireAuth, async (c) => {
  const sourceRoomId = c.req.param('roomId');
  const messageId = c.req.param('messageId');
  const auth = c.get('auth')!;

  try {
    const body = (await c.req.json()) as { targetRoomId?: string };
    const targetRoomId = body.targetRoomId?.trim() ?? '';
    if (!targetRoomId) {
      return c.json(
        { error: { code: 'INVALID_TARGET', message: 'targetRoomId is required.' } },
        400,
      );
    }

    const supabase = createSupabaseAdmin(c.env);
    const [{ data: sourceRoom }, { data: targetRoom }, { data: sourceMsg }, { data: actorUser }] =
      await Promise.all([
        supabase.from('rooms').select('*').eq('id', sourceRoomId).maybeSingle(),
        supabase.from('rooms').select('*').eq('id', targetRoomId).maybeSingle(),
        supabase
          .from('messages')
          .select('*')
          .eq('id', messageId)
          .eq('room_id', sourceRoomId)
          .is('deleted_at', null)
          .maybeSingle(),
        supabase
          .from('users')
          .select('wallet_address, skr_domain, has_sgt, display_name')
          .eq('wallet_address', auth.walletAddress)
          .maybeSingle(),
      ]);

    if (!sourceRoom || !sourceMsg) {
      return c.json({ error: { code: 'NOT_FOUND', message: 'Source message not found.' } }, 404);
    }
    if (!targetRoom) {
      return c.json({ error: { code: 'NOT_FOUND', message: 'Target room not found.' } }, 404);
    }
    if (
      !isMessageDispatched({
        scheduled_for: sourceMsg.scheduled_for as string | null | undefined,
        dispatched_at: sourceMsg.dispatched_at as string | null | undefined,
      })
    ) {
      return c.json(
        { error: { code: 'NOT_FOUND', message: 'Scheduled message cannot be forwarded yet.' } },
        400,
      );
    }

    // Verify caller can read source room (respecting private visibility and bans)
    let srcIsMember = false;
    let srcIsBanned = false;
    const { data: srcMember } = await supabase
      .from('room_members')
      .select('wallet_address, is_banned')
      .eq('room_id', sourceRoomId)
      .eq('wallet_address', auth.walletAddress)
      .maybeSingle();
    if (srcMember) {
      srcIsMember = true;
      srcIsBanned = Boolean((srcMember as Record<string, unknown>).is_banned);
    }
    const canReadSource = isRoomReadableByActor({
      roomKind: sourceRoom.kind as 'channel' | 'group' | 'dm',
      visibility: (sourceRoom.visibility as string | null) === 'private' ? 'private' : 'public',
      isMember: srcIsMember,
      isBanned: srcIsBanned,
    });
    if (!canReadSource) {
      return c.json({ error: { code: 'FORBIDDEN', message: 'Cannot read source room.' } }, 403);
    }

    // Verify caller can post to target room (including SGT gate & DM block check)
    if (targetRoom.is_sgt_gated && !actorUser?.has_sgt) {
      return c.json(
        {
          error: {
            code: 'SGT_REQUIRED',
            message: 'Server-verified Seeker Genesis Token required to forward into this room.',
          },
        },
        403,
      );
    }

    if (targetRoom.kind !== 'channel') {
      const { data: dstMember } = await supabase
        .from('room_members')
        .select('wallet_address')
        .eq('room_id', targetRoomId)
        .eq('wallet_address', auth.walletAddress)
        .maybeSingle();
      if (!dstMember) {
        return c.json({ error: { code: 'FORBIDDEN', message: 'Not a member of target room.' } }, 403);
      }
      if (targetRoom.kind === 'dm') {
        const { data: members } = await supabase
          .from('room_members')
          .select('wallet_address')
          .eq('room_id', targetRoomId);
        const peer = (members ?? [])
          .map((m) => m.wallet_address as string)
          .find((w) => w !== auth.walletAddress);
        if (peer) {
          const { data: blocks } = await supabase
            .from('moderation_reports_blocks')
            .select('id')
            .eq('action_type', 'block')
            .or(
              `and(reporter_wallet.eq.${auth.walletAddress},target_wallet.eq.${peer}),and(reporter_wallet.eq.${peer},target_wallet.eq.${auth.walletAddress})`,
            );
          if (blocks && blocks.length > 0) {
            return c.json(
              { error: { code: 'BLOCKED', message: 'Cannot forward into a blocked DM.' } },
              403,
            );
          }
        }
      }
    }

    // Resolve original sender label for forwarded_from attribution
    let originalSenderLabel = 'Vyrona Feed';
    if (sourceMsg.sender_wallet) {
      const { data: origSender } = await supabase
        .from('users')
        .select('skr_domain, display_name')
        .eq('wallet_address', sourceMsg.sender_wallet)
        .maybeSingle();
      const w = sourceMsg.sender_wallet as string;
      originalSenderLabel =
        (origSender?.skr_domain as string | null) ??
        (origSender?.display_name as string | null) ??
        `${w.slice(0, 4)}…${w.slice(-4)}`;
    }

    const forwardedFrom = buildForwardedFromMetadata({
      roomId: sourceRoomId,
      roomName: sourceRoom.title as string,
      senderLabel: originalSenderLabel,
      originalMessageId: messageId,
    });

    const sourceMeta = (sourceMsg.metadata ?? {}) as Record<string, unknown>;
    const forwardMeta: Record<string, unknown> = {};
    let forwardKind: 'text' | 'token_card' | 'voice' | 'file' = 'text';
    let forwardedAttachmentSignedUrl: string | null = null;
    let forwardedAttachment: StoredAttachmentMeta | null = null;

    if (sourceMeta.attachment && (sourceMsg.kind === 'voice' || sourceMsg.kind === 'file')) {
      const srcAtt = sourceMeta.attachment as StoredAttachmentMeta;
      // Strip any ephemeral signedUrl before storing; reuse immutable storagePath
      forwardedAttachment = {
        storagePath: srcAtt.storagePath,
        kind: srcAtt.kind,
        mimeType: srcAtt.mimeType,
        sizeBytes: srcAtt.sizeBytes,
        fileName: srcAtt.fileName,
        durationMs: srcAtt.durationMs ?? null,
      };
      forwardMeta.attachment = forwardedAttachment;
      forwardKind = srcAtt.kind;
      const signedMap = await createSignedReadUrlMap(c.env, [srcAtt.storagePath]);
      forwardedAttachmentSignedUrl = signedMap.get(srcAtt.storagePath) ?? null;
    } else if (sourceMeta.tokenCard) {
      forwardMeta.tokenCard = sourceMeta.tokenCard;
      forwardKind = 'token_card';
    } else if (sourceMeta.media) {
      forwardMeta.media = sourceMeta.media;
    }

    const { data: inserted, error: insErr } = await supabase
      .from('messages')
      .insert({
        room_id: targetRoomId,
        sender_wallet: auth.walletAddress,
        kind: forwardKind,
        body: sourceMsg.body as string,
        metadata: forwardMeta,
        forwarded_from: forwardedFrom,
        encryption_version: null,
      })
      .select('*')
      .single();

    if (insErr || !inserted) {
      return c.json(
        { error: { code: 'DB_ERROR', message: insErr?.message ?? 'Could not forward message' } },
        500,
      );
    }

    await supabase
      .from('rooms')
      .update({ updated_at: new Date().toISOString() })
      .eq('id', targetRoomId);

    const forwardedResponseMeta: Record<string, unknown> = {
      ...((inserted.metadata ?? {}) as Record<string, unknown>),
    };
    if (forwardedAttachment) {
      forwardedResponseMeta.attachment = {
        ...forwardedAttachment,
        signedUrl: forwardedAttachmentSignedUrl,
      };
    }

    const messageDto = {
      id: inserted.id,
      roomId: inserted.room_id,
      senderWallet: inserted.sender_wallet,
      senderSkrDomain: (actorUser?.skr_domain as string | null) ?? null,
      senderHasSgt: Boolean(actorUser?.has_sgt),
      senderDisplayName: (actorUser?.display_name as string | null) ?? null,
      replyToId: null,
      kind: inserted.kind,
      body: inserted.body,
      metadata: forwardedResponseMeta,
      reactions: inserted.reactions ?? {},
      isPinned: false,
      editedAt: null,
      forwardedFrom: inserted.forwarded_from ?? forwardedFrom,
      scheduledFor: null,
      dispatchedAt: null,
      encryptionVersion: inserted.encryption_version ?? null,
      createdAt: inserted.created_at,
    };

    await broadcastRealtime(c.env, `room:${targetRoomId}`, 'message:new', { message: messageDto });

    return c.json({ message: messageDto }, 201);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to forward message';
    return c.json({ error: { code: 'INTERNAL_ERROR', message } }, 500);
  }
});

// List caller's pending scheduled messages in a room
roomRoutes.get('/api/rooms/:roomId/scheduled', requireAuth, async (c) => {
  const roomId = c.req.param('roomId');
  const auth = c.get('auth')!;

  try {
    const supabase = createSupabaseAdmin(c.env);
    const { data, error } = await supabase
      .from('messages')
      .select('*')
      .eq('room_id', roomId)
      .eq('sender_wallet', auth.walletAddress)
      .not('scheduled_for', 'is', null)
      .is('dispatched_at', null)
      .is('deleted_at', null)
      .order('scheduled_for', { ascending: true })
      .limit(30);

    if (error) {
      if (isSchemaNotMigratedError(error)) {
        return c.json({ scheduled: [] });
      }
      return c.json({ error: { code: 'DB_ERROR', message: error.message } }, 500);
    }

    return c.json({
      scheduled: (data ?? []).map((m) => ({
        id: m.id,
        roomId: m.room_id,
        body: m.body,
        scheduledFor: m.scheduled_for,
        createdAt: m.created_at,
      })),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to load scheduled messages';
    return c.json({ error: { code: 'INTERNAL_ERROR', message } }, 500);
  }
});

// Cancel caller's pending scheduled message
roomRoutes.delete('/api/rooms/:roomId/scheduled/:messageId', requireAuth, async (c) => {
  const roomId = c.req.param('roomId');
  const messageId = c.req.param('messageId');
  const auth = c.get('auth')!;

  try {
    const supabase = createSupabaseAdmin(c.env);
    const { data, error } = await supabase
      .from('messages')
      .update({ deleted_at: new Date().toISOString() })
      .eq('id', messageId)
      .eq('room_id', roomId)
      .eq('sender_wallet', auth.walletAddress)
      .not('scheduled_for', 'is', null)
      .is('dispatched_at', null)
      .is('deleted_at', null)
      .select('id')
      .maybeSingle();

    if (error) {
      return c.json({ error: { code: 'DB_ERROR', message: error.message } }, 500);
    }
    if (!data) {
      return c.json(
        { error: { code: 'NOT_FOUND', message: 'Pending scheduled message not found.' } },
        404,
      );
    }

    return c.json({ cancelled: true, messageId });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to cancel scheduled message';
    return c.json({ error: { code: 'INTERNAL_ERROR', message } }, 500);
  }
});

// Record per-room read receipt cursor (strictly honors caller's read_receipts_enabled toggle)
roomRoutes.post('/api/rooms/:roomId/read', requireAuth, async (c) => {
  const roomId = c.req.param('roomId');
  const auth = c.get('auth')!;

  try {
    const supabase = createSupabaseAdmin(c.env);
    const userRes = await supabase
      .from('users')
      .select('read_receipts_enabled')
      .eq('wallet_address', auth.walletAddress)
      .maybeSingle();

    if (userRes.error && isSchemaNotMigratedError(userRes.error)) {
      return c.json({ recorded: false, migrated: false });
    }

    const readReceiptsEnabled = (userRes.data?.read_receipts_enabled as boolean | null) ?? true;
    if (!readReceiptsEnabled) {
      return c.json({ recorded: false, readReceiptsEnabled: false });
    }

    const nowIso = new Date().toISOString();
    const { error: upsertErr } = await supabase.from('room_reads').upsert(
      {
        room_id: roomId,
        wallet_address: auth.walletAddress,
        last_read_at: nowIso,
      },
      { onConflict: 'room_id,wallet_address' },
    );

    if (upsertErr) {
      if (isSchemaNotMigratedError(upsertErr)) {
        return c.json({ recorded: false, migrated: false });
      }
      return c.json({ error: { code: 'DB_ERROR', message: upsertErr.message } }, 500);
    }

    await broadcastRealtime(c.env, `room:${roomId}`, 'read:update', {
      roomId,
      walletAddress: auth.walletAddress,
      lastReadAt: nowIso,
    });

    return c.json({ recorded: true, roomId, lastReadAt: nowIso });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to update read receipt';
    return c.json({ error: { code: 'INTERNAL_ERROR', message } }, 500);
  }
});

// Join a public room directly by roomId
roomRoutes.post('/api/rooms/:roomId/join', requireAuth, async (c) => {
  const roomId = c.req.param('roomId');
  const auth = c.get('auth')!;

  try {
    const supabase = createSupabaseAdmin(c.env);
    const [{ data: room }, { data: existing }, { data: dbUser }] = await Promise.all([
      supabase.from('rooms').select('*').eq('id', roomId).maybeSingle(),
      supabase
        .from('room_members')
        .select('*')
        .eq('room_id', roomId)
        .eq('wallet_address', auth.walletAddress)
        .maybeSingle(),
      supabase.from('users').select('has_sgt').eq('wallet_address', auth.walletAddress).maybeSingle(),
    ]);

    if (!room || room.kind === 'dm') {
      return c.json({ error: { code: 'NOT_FOUND', message: 'Room not found.' } }, 404);
    }
    if (existing?.is_banned) {
      return c.json({ error: { code: 'BANNED', message: 'You are banned from this room.' } }, 403);
    }
    if ((room.visibility as string | null) === 'private' && !existing) {
      return c.json(
        { error: { code: 'INVITE_REQUIRED', message: 'Private rooms require an invite link.' } },
        403,
      );
    }
    if (room.is_sgt_gated && !dbUser?.has_sgt) {
      return c.json(
        {
          error: {
            code: 'SGT_REQUIRED',
            message: 'Server-verified Seeker Genesis Token required to join this room.',
          },
        },
        403,
      );
    }

    if (!existing) {
      const ins = await supabase.from('room_members').insert({
        room_id: roomId,
        wallet_address: auth.walletAddress,
        role: 'member',
        permissions: DEFAULT_MEMBER_PERMISSIONS,
      });
      if (ins.error && isSchemaNotMigratedError(ins.error)) {
        await supabase.from('room_members').insert({
          room_id: roomId,
          wallet_address: auth.walletAddress,
          role: 'member',
        });
      }
    }

    return c.json({
      joined: true,
      room: formatRoom(room as RoomRow, null, false, undefined, {
        role: (existing?.role as string | null) ?? 'member',
        permissions: normalizePermissions(existing?.permissions, (existing?.role as string | null) ?? 'member'),
        isMember: true,
      }),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Could not join room';
    return c.json({ error: { code: 'INTERNAL_ERROR', message } }, 500);
  }
});

// Rotate/revoke room invite link (owner/admin only)
roomRoutes.post('/api/rooms/:roomId/invite/rotate', requireAuth, async (c) => {
  const roomId = c.req.param('roomId');
  const auth = c.get('auth')!;

  try {
    const supabase = createSupabaseAdmin(c.env);
    const [{ data: room }, { data: membership }] = await Promise.all([
      supabase.from('rooms').select('*').eq('id', roomId).maybeSingle(),
      supabase
        .from('room_members')
        .select('role')
        .eq('room_id', roomId)
        .eq('wallet_address', auth.walletAddress)
        .maybeSingle(),
    ]);

    if (!room || room.kind === 'dm') {
      return c.json({ error: { code: 'NOT_FOUND', message: 'Room not found.' } }, 404);
    }

    const allowed = canUserEditRoom({
      roomKind: room.kind as 'channel' | 'group' | 'dm',
      createdBy: (room.created_by as string | null) ?? null,
      walletAddress: auth.walletAddress,
      memberRole: (membership?.role as string | null) ?? null,
    });
    if (!allowed) {
      return c.json(
        { error: { code: 'FORBIDDEN', message: 'Only room owners or admins can rotate invite links.' } },
        403,
      );
    }

    const nextCode = generateInviteCode();
    const { error: updErr } = await supabase
      .from('rooms')
      .update({ invite_code: nextCode, updated_at: new Date().toISOString() })
      .eq('id', roomId);

    if (updErr) {
      return c.json({ error: { code: 'DB_ERROR', message: updErr.message } }, 500);
    }

    return c.json({ roomId, inviteCode: nextCode });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Could not rotate invite code';
    return c.json({ error: { code: 'INTERNAL_ERROR', message } }, 500);
  }
});

// List room members with profiles, roles, permissions & mute/ban status
roomRoutes.get('/api/rooms/:roomId/members', optionalAuth, async (c) => {
  const roomId = c.req.param('roomId');
  const auth = c.get('auth');

  try {
    const supabase = createSupabaseAdmin(c.env);
    const { data: room } = await supabase.from('rooms').select('*').eq('id', roomId).maybeSingle();
    if (!room) {
      return c.json({ error: { code: 'NOT_FOUND', message: 'Room not found.' } }, 404);
    }

    let memberRows: Array<Record<string, unknown>> = [];
    const first = await supabase
      .from('room_members')
      .select('wallet_address, role, permissions, muted_until, is_banned, joined_at')
      .eq('room_id', roomId)
      .order('joined_at', { ascending: true });

    if (first.error && isSchemaNotMigratedError(first.error)) {
      const fb = await supabase
        .from('room_members')
        .select('wallet_address, role, joined_at')
        .eq('room_id', roomId)
        .order('joined_at', { ascending: true });
      memberRows = (fb.data ?? []) as Array<Record<string, unknown>>;
    } else {
      memberRows = (first.data ?? []) as Array<Record<string, unknown>>;
    }

    const callerMember = auth
      ? memberRows.find((m) => m.wallet_address === auth.walletAddress)
      : undefined;

    const readable = isRoomReadableByActor({
      roomKind: room.kind as 'channel' | 'group' | 'dm',
      visibility: (room.visibility as string | null) === 'private' ? 'private' : 'public',
      isMember: Boolean(callerMember),
      isBanned: Boolean(callerMember?.is_banned),
    });
    if (!readable) {
      return c.json({ error: { code: 'FORBIDDEN', message: 'Cannot view members of this room.' } }, 403);
    }

    const wallets = memberRows.map((m) => m.wallet_address as string);
    const profileMap = new Map<
      string,
      { skrDomain: string | null; displayName: string | null; avatarUrl: string | null; hasSgt: boolean }
    >();
    if (wallets.length > 0) {
      const { data: profiles } = await supabase
        .from('users')
        .select('wallet_address, skr_domain, display_name, avatar_url, has_sgt')
        .in('wallet_address', wallets);
      for (const p of profiles ?? []) {
        profileMap.set(p.wallet_address as string, {
          skrDomain: (p.skr_domain as string | null) ?? null,
          displayName: (p.display_name as string | null) ?? null,
          avatarUrl: (p.avatar_url as string | null) ?? null,
          hasSgt: Boolean(p.has_sgt),
        });
      }
    }

    return c.json({
      members: memberRows.map((m) => {
        const w = m.wallet_address as string;
        const p = profileMap.get(w);
        const role = m.role as string;
        return {
          walletAddress: w,
          skrDomain: p?.skrDomain ?? null,
          displayName: p?.displayName ?? null,
          avatarUrl: p?.avatarUrl ?? null,
          hasSgt: p?.hasSgt ?? false,
          role,
          permissions: normalizePermissions(m.permissions, role),
          mutedUntil: (m.muted_until as string | null) ?? null,
          isBanned: Boolean(m.is_banned),
          joinedAt: m.joined_at as string,
        };
      }),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to load members';
    return c.json({ error: { code: 'INTERNAL_ERROR', message } }, 500);
  }
});

// Admin moderation: promote/demote mod, edit granular permissions, mute, kick, or ban/unban
roomRoutes.patch('/api/rooms/:roomId/members/:targetWallet', requireAuth, async (c) => {
  const roomId = c.req.param('roomId');
  const targetWallet = c.req.param('targetWallet');
  const auth = c.get('auth')!;

  if (!isValidSolanaAddress(targetWallet)) {
    return c.json({ error: { code: 'INVALID_WALLET', message: 'Invalid target wallet.' } }, 400);
  }

  try {
    const body = (await c.req.json()) as {
      role?: 'mod' | 'member';
      permissions?: Partial<MemberPermissions>;
      muteMinutes?: number | null;
      remove?: boolean;
      isBanned?: boolean;
    };

    const supabase = createSupabaseAdmin(c.env);
    const [{ data: room }, { data: actorMember }, { data: targetMember }] = await Promise.all([
      supabase.from('rooms').select('*').eq('id', roomId).maybeSingle(),
      supabase
        .from('room_members')
        .select('role')
        .eq('room_id', roomId)
        .eq('wallet_address', auth.walletAddress)
        .maybeSingle(),
      supabase
        .from('room_members')
        .select('*')
        .eq('room_id', roomId)
        .eq('wallet_address', targetWallet)
        .maybeSingle(),
    ]);

    if (!room || room.kind === 'dm') {
      return c.json({ error: { code: 'NOT_FOUND', message: 'Room not found.' } }, 404);
    }

    const changingRoleOrPermissions = body.role !== undefined || body.permissions !== undefined;
    const modCheck = canModerateTarget({
      actorWallet: auth.walletAddress,
      targetWallet,
      roomCreatedBy: (room.created_by as string | null) ?? null,
      actorRole: (actorMember?.role as string | null) ?? null,
      targetRole: (targetMember?.role as string | null) ?? null,
      changingRoleOrPermissions,
    });

    if (!modCheck.ok) {
      return c.json({ error: { code: 'FORBIDDEN', message: modCheck.message } }, 403);
    }

    if (body.remove) {
      await supabase
        .from('room_members')
        .delete()
        .eq('room_id', roomId)
        .eq('wallet_address', targetWallet);
      return c.json({ removed: true, targetWallet });
    }

    const updates: Record<string, unknown> = {};
    if (body.role === 'mod' || body.role === 'member') {
      updates.role = body.role;
      if (!body.permissions) {
        updates.permissions = body.role === 'mod' ? ADMIN_MEMBER_PERMISSIONS : DEFAULT_MEMBER_PERMISSIONS;
      }
    }
    if (body.permissions) {
      const currentPerms = normalizePermissions(
        targetMember?.permissions,
        body.role ?? (targetMember?.role as string | null) ?? 'member',
      );
      updates.permissions = { ...currentPerms, ...body.permissions };
    }
    if (body.muteMinutes !== undefined) {
      if (body.muteMinutes === null || body.muteMinutes <= 0) {
        updates.muted_until = null;
      } else {
        const clamped = Math.min(Math.max(Math.floor(body.muteMinutes), 1), 43_200);
        updates.muted_until = new Date(Date.now() + clamped * 60 * 1000).toISOString();
      }
    }
    if (typeof body.isBanned === 'boolean') {
      updates.is_banned = body.isBanned;
    }

    if (targetMember) {
      const { error: updErr } = await supabase
        .from('room_members')
        .update(updates)
        .eq('room_id', roomId)
        .eq('wallet_address', targetWallet);
      if (updErr) {
        return c.json({ error: { code: 'DB_ERROR', message: updErr.message } }, 500);
      }
    } else {
      const { error: insErr } = await supabase.from('room_members').insert({
        room_id: roomId,
        wallet_address: targetWallet,
        role: (updates.role as string) || 'member',
        permissions: updates.permissions ?? DEFAULT_MEMBER_PERMISSIONS,
        muted_until: (updates.muted_until as string | null) ?? null,
        is_banned: Boolean(updates.is_banned),
      });
      if (insErr) {
        return c.json({ error: { code: 'DB_ERROR', message: insErr.message } }, 500);
      }
    }

    return c.json({ updated: true, targetWallet, ...updates });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Member update failed';
    return c.json({ error: { code: 'INTERNAL_ERROR', message } }, 500);
  }
});

// Room Topics (Discussion Sections)
roomRoutes.get('/api/rooms/:roomId/topics', optionalAuth, async (c) => {
  const roomId = c.req.param('roomId');
  try {
    const supabase = createSupabaseAdmin(c.env);
    const { data, error } = await supabase
      .from('room_topics')
      .select('id, room_id, title, color, created_by, created_at')
      .eq('room_id', roomId)
      .order('created_at', { ascending: true });

    if (error) {
      if (isSchemaNotMigratedError(error)) return c.json({ topics: [] });
      return c.json({ error: { code: 'DB_ERROR', message: error.message } }, 500);
    }

    return c.json({
      topics: (data ?? []).map((t) => ({
        id: t.id,
        roomId: t.room_id,
        title: t.title,
        color: t.color || '#9945FF',
        createdBy: t.created_by ?? null,
        createdAt: t.created_at,
      })),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to load topics';
    return c.json({ error: { code: 'INTERNAL_ERROR', message } }, 500);
  }
});

roomRoutes.post('/api/rooms/:roomId/topics', requireAuth, async (c) => {
  const roomId = c.req.param('roomId');
  const auth = c.get('auth')!;

  try {
    const body = (await c.req.json()) as { title?: string; color?: string };
    const title = body.title?.trim() ?? '';
    if (title.length < 2 || title.length > 36) {
      return c.json(
        { error: { code: 'INVALID_TITLE', message: 'Topic title must be 2–36 characters.' } },
        400,
      );
    }
    const color = /^#[0-9a-fA-F]{6}$/.test(body.color ?? '') ? body.color! : '#9945FF';

    const supabase = createSupabaseAdmin(c.env);
    const [{ data: room }, { data: member }] = await Promise.all([
      supabase.from('rooms').select('id, kind, created_by').eq('id', roomId).maybeSingle(),
      supabase
        .from('room_members')
        .select('role, permissions')
        .eq('room_id', roomId)
        .eq('wallet_address', auth.walletAddress)
        .maybeSingle(),
    ]);

    if (!room || room.kind === 'dm') {
      return c.json({ error: { code: 'NOT_FOUND', message: 'Room not found.' } }, 404);
    }

    const perms = normalizePermissions(member?.permissions, (member?.role as string | null) ?? null);
    const allowed =
      room.created_by === auth.walletAddress ||
      member?.role === 'owner' ||
      member?.role === 'mod' ||
      perms.canManageTopics;

    if (!allowed) {
      return c.json(
        { error: { code: 'FORBIDDEN', message: 'Only room admins can create topics.' } },
        403,
      );
    }

    const { data: topic, error: insErr } = await supabase
      .from('room_topics')
      .insert({
        room_id: roomId,
        title,
        color,
        created_by: auth.walletAddress,
      })
      .select('*')
      .single();

    if (insErr || !topic) {
      return c.json(
        { error: { code: 'DB_ERROR', message: insErr?.message ?? 'Could not create topic' } },
        500,
      );
    }

    return c.json(
      {
        topic: {
          id: topic.id,
          roomId: topic.room_id,
          title: topic.title,
          color: topic.color,
          createdBy: topic.created_by,
          createdAt: topic.created_at,
        },
      },
      201,
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to create topic';
    return c.json({ error: { code: 'INTERNAL_ERROR', message } }, 500);
  }
});

roomRoutes.delete('/api/rooms/:roomId/topics/:topicId', requireAuth, async (c) => {
  const roomId = c.req.param('roomId');
  const topicId = c.req.param('topicId');
  const auth = c.get('auth')!;

  try {
    const supabase = createSupabaseAdmin(c.env);
    const [{ data: room }, { data: member }] = await Promise.all([
      supabase.from('rooms').select('id, created_by').eq('id', roomId).maybeSingle(),
      supabase
        .from('room_members')
        .select('role, permissions')
        .eq('room_id', roomId)
        .eq('wallet_address', auth.walletAddress)
        .maybeSingle(),
    ]);

    if (!room) {
      return c.json({ error: { code: 'NOT_FOUND', message: 'Room not found.' } }, 404);
    }

    const perms = normalizePermissions(member?.permissions, (member?.role as string | null) ?? null);
    const allowed =
      room.created_by === auth.walletAddress ||
      member?.role === 'owner' ||
      member?.role === 'mod' ||
      perms.canManageTopics;

    if (!allowed) {
      return c.json(
        { error: { code: 'FORBIDDEN', message: 'Only room admins can remove topics.' } },
        403,
      );
    }

    await supabase.from('room_topics').delete().eq('id', topicId).eq('room_id', roomId);
    return c.json({ deleted: true, topicId });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to delete topic';
    return c.json({ error: { code: 'INTERNAL_ERROR', message } }, 500);
  }
});

// Shared Media, Links & Token/Alpha Cards inside a room
roomRoutes.get('/api/rooms/:roomId/shared', optionalAuth, async (c) => {
  const roomId = c.req.param('roomId');
  const auth = c.get('auth');

  try {
    const supabase = createSupabaseAdmin(c.env);
    const { data: room } = await supabase.from('rooms').select('*').eq('id', roomId).maybeSingle();
    if (!room) {
      return c.json({ error: { code: 'NOT_FOUND', message: 'Room not found.' } }, 404);
    }

    let isMember = false;
    let isBanned = false;
    if (auth) {
      const mem = await supabase
        .from('room_members')
        .select('wallet_address, is_banned')
        .eq('room_id', roomId)
        .eq('wallet_address', auth.walletAddress)
        .maybeSingle();
      if (mem.data) {
        isMember = true;
        isBanned = Boolean((mem.data as Record<string, unknown>).is_banned);
      }
    }

    const readable = isRoomReadableByActor({
      roomKind: room.kind as 'channel' | 'group' | 'dm',
      visibility: (room.visibility as string | null) === 'private' ? 'private' : 'public',
      isMember,
      isBanned,
    });
    if (!readable) {
      return c.json({ error: { code: 'FORBIDDEN', message: 'Cannot access shared items.' } }, 403);
    }

    const { data: msgs } = await supabase
      .from('messages')
      .select('id, sender_wallet, kind, body, metadata, created_at, scheduled_for, dispatched_at')
      .eq('room_id', roomId)
      .is('deleted_at', null)
      .order('created_at', { ascending: false })
      .limit(150);

    const media: Array<{ messageId: string; url: string; caption: string; createdAt: string }> = [];
    const files: Array<{
      messageId: string;
      kind: 'voice' | 'file';
      storagePath: string;
      fileName: string;
      mimeType: string;
      sizeBytes: number;
      durationMs: number | null;
      signedUrl: string | null;
      createdAt: string;
    }> = [];
    const links: Array<{ messageId: string; url: string; body: string; createdAt: string }> = [];
    const cards: Array<{
      messageId: string;
      kind: 'token_card' | 'alpha_call';
      symbol: string;
      name: string;
      assetType: string;
      id: string;
      priceUsd: number | null;
      imageUrl: string | null;
      createdAt: string;
    }> = [];

    const sharedStoragePaths: string[] = [];
    for (const m of msgs ?? []) {
      const meta = (m.metadata ?? {}) as Record<string, unknown>;
      const att = meta.attachment as StoredAttachmentMeta | undefined;
      if (att?.storagePath) {
        sharedStoragePaths.push(att.storagePath);
      }
    }
    const sharedSignedMap = await createSignedReadUrlMap(c.env, sharedStoragePaths);

    for (const m of msgs ?? []) {
      if (
        !isMessageDispatched({
          scheduled_for: m.scheduled_for as string | null | undefined,
          dispatched_at: m.dispatched_at as string | null | undefined,
        })
      ) {
        continue;
      }
      const meta = (m.metadata ?? {}) as Record<string, unknown>;
      const mediaObj = meta.media as { url?: string } | undefined;
      if (mediaObj?.url) {
        media.push({
          messageId: m.id as string,
          url: mediaObj.url,
          caption: (m.body as string) || '',
          createdAt: m.created_at as string,
        });
      }

      const att = meta.attachment as StoredAttachmentMeta | undefined;
      if (att?.storagePath && (att.kind === 'voice' || att.kind === 'file')) {
        files.push({
          messageId: m.id as string,
          kind: att.kind,
          storagePath: att.storagePath,
          fileName: att.fileName || (att.kind === 'voice' ? 'Voice message' : 'Attachment'),
          mimeType: att.mimeType,
          sizeBytes: att.sizeBytes,
          durationMs: att.durationMs ?? null,
          signedUrl: sharedSignedMap.get(att.storagePath) ?? null,
          createdAt: m.created_at as string,
        });
      }

      const extracted = extractHttpsLinks((m.body as string) || '');
      for (const url of extracted) {
        links.push({
          messageId: m.id as string,
          url,
          body: (m.body as string) || '',
          createdAt: m.created_at as string,
        });
      }

      const tokenCard = meta.tokenCard as
        | { id?: string; assetType?: string; symbol?: string; name?: string; priceUsd?: number | null; imageUrl?: string | null }
        | undefined;
      if (tokenCard?.id && tokenCard?.symbol) {
        cards.push({
          messageId: m.id as string,
          kind: 'token_card',
          symbol: tokenCard.symbol,
          name: tokenCard.name ?? tokenCard.symbol,
          assetType: tokenCard.assetType ?? 'solana_token',
          id: tokenCard.id,
          priceUsd: tokenCard.priceUsd ?? null,
          imageUrl: tokenCard.imageUrl ?? null,
          createdAt: m.created_at as string,
        });
      }

      const alphaCall = meta.alphaCall as
        | { tokenAddress?: string | null; coingeckoId?: string | null; assetType?: string; symbol?: string; currentPriceUsd?: number | null; imageUrl?: string | null }
        | undefined;
      if (alphaCall?.symbol) {
        const assetId = alphaCall.tokenAddress ?? alphaCall.coingeckoId ?? '';
        if (assetId) {
          cards.push({
            messageId: m.id as string,
            kind: 'alpha_call',
            symbol: alphaCall.symbol,
            name: `${alphaCall.symbol} Alpha Call`,
            assetType: alphaCall.assetType ?? 'solana_token',
            id: assetId,
            priceUsd: alphaCall.currentPriceUsd ?? null,
            imageUrl: alphaCall.imageUrl ?? null,
            createdAt: m.created_at as string,
          });
        }
      }
    }

    return c.json({ media, files, links, cards });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to load shared media';
    return c.json({ error: { code: 'INTERNAL_ERROR', message } }, 500);
  }
});
