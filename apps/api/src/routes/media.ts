import { Hono } from 'hono';
import { canPostInRoom } from '../lib/communityRules';
import {
  ALLOWED_FILE_MIMES,
  ALLOWED_VOICE_MIMES,
  MAX_FILE_BYTES,
  MAX_VOICE_BYTES,
  MEDIA_BUCKET,
  buildStoragePath,
  isOwnedStoragePath,
  isValidStoredObjectPath,
  normalizeMimeType,
  validateMediaUploadRequest,
  type MediaKind,
} from '../lib/mediaRules';
import { createSupabaseAdmin } from '../lib/supabase';
import { requireAuth } from '../middleware/auth';
import type { AppVariables, Env } from '../types';

export const mediaRoutes = new Hono<{ Bindings: Env; Variables: AppVariables }>();

const SIGNED_READ_TTL_SECONDS = 3600; // 1 hour short-lived read URLs

export interface StoredAttachmentMeta {
  storagePath: string;
  kind: MediaKind;
  mimeType: string;
  sizeBytes: number;
  fileName: string;
  durationMs: number | null;
  signedUrl?: string | null;
}

mediaRoutes.post('/api/media/upload-url', requireAuth, async (c) => {
  const auth = c.get('auth')!;

  try {
    const body = (await c.req.json()) as {
      roomId?: string;
      kind?: MediaKind;
      mimeType?: string;
      sizeBytes?: number;
      fileName?: string;
      durationMs?: number | null;
    };

    const roomId = typeof body.roomId === 'string' ? body.roomId.trim() : '';
    if (!roomId) {
      return c.json(
        { error: { code: 'INVALID_ROOM', message: 'roomId is required.' } },
        400,
      );
    }

    const validated = validateMediaUploadRequest({
      kind: body.kind,
      mimeType: body.mimeType,
      sizeBytes: body.sizeBytes,
      fileName: body.fileName,
      durationMs: body.durationMs,
    });

    if (!validated.ok) {
      return c.json(
        { error: { code: validated.code, message: validated.message } },
        400,
      );
    }

    const supabase = createSupabaseAdmin(c.env);
    const [{ data: room }, { data: dbUser }, memberRes] = await Promise.all([
      supabase.from('rooms').select('*').eq('id', roomId).maybeSingle(),
      supabase
        .from('users')
        .select('wallet_address, has_sgt')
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

    const storagePath = buildStoragePath(auth.walletAddress, validated.value.kind, validated.value.ext);
    const { data, error } = await supabase.storage
      .from(MEDIA_BUCKET)
      .createSignedUploadUrl(storagePath, { upsert: false });

    if (error || !data) {
      const errMsg = error?.message ?? 'Could not create signed upload URL.';
      const bucketMissing = errMsg.toLowerCase().includes('bucket') || errMsg.toLowerCase().includes('not found');
      return c.json(
        {
          error: {
            code: bucketMissing ? 'STORAGE_NOT_MIGRATED' : 'STORAGE_ERROR',
            message: bucketMissing
              ? 'Media storage bucket is not ready yet. Run migration 0006_media_voice_files.sql.'
              : errMsg,
          },
        },
        500,
      );
    }

    return c.json({
      storagePath: data.path,
      signedUploadUrl: data.signedUrl,
      token: data.token,
      expiresIn: 7200,
      sanitizedFileName: validated.value.fileName,
      mimeType: validated.value.mimeType,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Upload authorization failed';
    return c.json({ error: { code: 'INTERNAL_ERROR', message } }, 500);
  }
});

/**
 * Verifies that an uploaded attachment exists in `vyrona-media`, is owned by the caller,
 * and its stored size & MIME type satisfy our voice/file guardrails.
 */
export async function verifyUploadedAttachment(
  env: Env,
  walletAddress: string,
  attachmentInput: {
    storagePath?: unknown;
    kind?: unknown;
    mimeType?: unknown;
    sizeBytes?: unknown;
    fileName?: unknown;
    durationMs?: unknown;
  },
): Promise<
  | { ok: true; attachment: StoredAttachmentMeta; signedUrl: string | null }
  | { ok: false; code: string; message: string; status: 400 | 403 }
> {
  const storagePath = typeof attachmentInput.storagePath === 'string' ? attachmentInput.storagePath.trim() : '';
  if (!isOwnedStoragePath(storagePath, walletAddress)) {
    return {
      ok: false,
      code: 'FORBIDDEN_STORAGE_PATH',
      message: 'Attachment path does not belong to your wallet or is malformed.',
      status: 403,
    };
  }

  const validated = validateMediaUploadRequest({
    kind: attachmentInput.kind,
    mimeType: attachmentInput.mimeType,
    sizeBytes: attachmentInput.sizeBytes,
    fileName: attachmentInput.fileName,
    durationMs: attachmentInput.durationMs,
  });

  if (!validated.ok) {
    return { ok: false, code: validated.code, message: validated.message, status: 400 };
  }

  // Ensure path subfolder matches declared kind
  const pathKind = storagePath.split('/')[1];
  if (pathKind !== validated.value.kind) {
    return {
      ok: false,
      code: 'KIND_MISMATCH',
      message: 'Attachment kind does not match storage path.',
      status: 400,
    };
  }

  const supabase = createSupabaseAdmin(env);
  const { data: infoData, error: infoErr } = await supabase.storage
    .from(MEDIA_BUCKET)
    .info(storagePath);

  let realSize: number | null = null;
  let realMime: string | null = null;

  if (!infoErr && infoData) {
    realSize =
      typeof infoData.size === 'number'
        ? infoData.size
        : typeof infoData.metadata?.size === 'number'
          ? Number(infoData.metadata.size)
          : null;
    realMime = normalizeMimeType(infoData.contentType ?? infoData.metadata?.mimetype ?? '');
  } else {
    // Fallback to directory list if info() endpoint is unavailable on older storage gateways
    const lastSlash = storagePath.lastIndexOf('/');
    const folder = storagePath.slice(0, lastSlash);
    const fileKey = storagePath.slice(lastSlash + 1);
    const { data: listed, error: listErr } = await supabase.storage
      .from(MEDIA_BUCKET)
      .list(folder, { limit: 20, search: fileKey });

    const match = !listErr && listed ? listed.find((item) => item.name === fileKey) : null;
    if (!match) {
      return {
        ok: false,
        code: 'ATTACHMENT_NOT_FOUND',
        message: 'Uploaded attachment was not found in storage. Please retry upload.',
        status: 400,
      };
    }
    const meta = (match.metadata ?? {}) as Record<string, unknown>;
    realSize = typeof meta.size === 'number' ? meta.size : validated.value.sizeBytes;
    realMime = normalizeMimeType(meta.mimetype ?? validated.value.mimeType);
  }

  const maxBytes = validated.value.kind === 'voice' ? MAX_VOICE_BYTES : MAX_FILE_BYTES;
  if (realSize !== null && (realSize <= 0 || realSize > maxBytes)) {
    await supabase.storage.from(MEDIA_BUCKET).remove([storagePath]).catch(() => {});
    return {
      ok: false,
      code: 'FILE_TOO_LARGE',
      message: `Uploaded ${validated.value.kind === 'voice' ? 'voice note' : 'file'} exceeds size limits.`,
      status: 400,
    };
  }

  const allowedMimes: readonly string[] =
    validated.value.kind === 'voice' ? ALLOWED_VOICE_MIMES : ALLOWED_FILE_MIMES;
  if (realMime && !allowedMimes.includes(realMime)) {
    await supabase.storage.from(MEDIA_BUCKET).remove([storagePath]).catch(() => {});
    return {
      ok: false,
      code: 'UNSUPPORTED_MIME_TYPE',
      message: 'Uploaded file MIME type is not permitted.',
      status: 400,
    };
  }

  const signedRes = await supabase.storage
    .from(MEDIA_BUCKET)
    .createSignedUrl(storagePath, SIGNED_READ_TTL_SECONDS);

  return {
    ok: true,
    attachment: {
      storagePath,
      kind: validated.value.kind,
      mimeType: realMime || validated.value.mimeType,
      sizeBytes: realSize ?? validated.value.sizeBytes,
      fileName: validated.value.fileName,
      durationMs: validated.value.durationMs,
    },
    signedUrl: signedRes.data?.signedUrl ?? null,
  };
}

/**
 * Batch-signs short-lived (~1 hour) read URLs for an array of storage paths.
 */
export async function createSignedReadUrlMap(
  env: Env,
  storagePaths: string[],
): Promise<Map<string, string>> {
  const unique = Array.from(new Set(storagePaths.filter((p) => isValidStoredObjectPath(p))));
  const result = new Map<string, string>();
  if (unique.length === 0) return result;

  const supabase = createSupabaseAdmin(env);
  const { data, error } = await supabase.storage
    .from(MEDIA_BUCKET)
    .createSignedUrls(unique, SIGNED_READ_TTL_SECONDS);

  if (error || !data) return result;
  for (const row of data) {
    if (row.path && row.signedUrl) {
      result.set(row.path, row.signedUrl);
    }
  }
  return result;
}

/**
 * Permanently deletes every uploaded object under `${walletAddress}/voice` and `${walletAddress}/file`
 * inside `vyrona-media`. Called during DELETE /api/account.
 */
export async function deleteAllUserMediaObjects(env: Env, walletAddress: string): Promise<number> {
  const supabase = createSupabaseAdmin(env);
  let removedCount = 0;

  for (const subfolder of ['voice', 'file'] as const) {
    const prefix = `${walletAddress}/${subfolder}`;
    let offset = 0;
    while (offset < 1000) {
      const { data: items, error } = await supabase.storage
        .from(MEDIA_BUCKET)
        .list(prefix, { limit: 100, offset });

      if (error || !items || items.length === 0) break;

      const paths = items
        .filter((item) => item.name && !item.name.endsWith('/'))
        .map((item) => `${prefix}/${item.name}`);

      if (paths.length > 0) {
        const { error: rmErr } = await supabase.storage.from(MEDIA_BUCKET).remove(paths);
        if (!rmErr) {
          removedCount += paths.length;
        }
      }

      if (items.length < 100) break;
      offset += 100;
    }
  }

  return removedCount;
}
