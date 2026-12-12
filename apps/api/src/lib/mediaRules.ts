export const MEDIA_BUCKET = 'vyrona-media';

export const MAX_VOICE_BYTES = 2 * 1024 * 1024; // 2 MB
export const MAX_VOICE_DURATION_MS = 60_000; // 60 seconds
export const MIN_VOICE_DURATION_MS = 300; // 0.3 seconds
export const MAX_FILE_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_FILENAME_CHARS = 80;

export const ALLOWED_VOICE_MIMES = [
  'audio/mp4',
  'audio/m4a',
  'audio/x-m4a',
  'audio/aac',
  'audio/mpeg',
] as const;

export const ALLOWED_FILE_MIMES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'text/plain',
  'text/csv',
] as const;

export const BLOCKED_EXTENSIONS = [
  '.apk',
  '.exe',
  '.js',
  '.mjs',
  '.cjs',
  '.html',
  '.htm',
  '.svg',
  '.sh',
  '.bat',
  '.cmd',
  '.msi',
  '.dll',
] as const;

const MIME_TO_EXT: Record<string, string> = {
  'audio/mp4': 'm4a',
  'audio/m4a': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/aac': 'aac',
  'audio/mpeg': 'mp3',
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'text/plain': 'txt',
  'text/csv': 'csv',
};

export type MediaKind = 'voice' | 'file';

export interface MediaUploadRequestInput {
  kind: unknown;
  mimeType: unknown;
  sizeBytes: unknown;
  fileName?: unknown;
  durationMs?: unknown;
}

export interface ValidatedMediaUploadRequest {
  kind: MediaKind;
  mimeType: string;
  sizeBytes: number;
  ext: string;
  fileName: string;
  durationMs: number | null;
}

export function normalizeMimeType(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.split(';')[0]!.trim().toLowerCase();
}

export function hasBlockedExtension(fileName: string): boolean {
  const lower = fileName.trim().toLowerCase();
  if (!lower) return false;
  for (const ext of BLOCKED_EXTENSIONS) {
    if (lower.endsWith(ext)) return true;
  }
  return false;
}

/**
 * Strips path separators, null/control characters, and leading dots so filenames
 * are safe to render and never carry directory traversal segments.
 */
export function sanitizeFileName(raw: unknown, fallbackExt: string): string {
  const fallback = `attachment.${fallbackExt}`;
  if (typeof raw !== 'string') return fallback;

  // Keep only the final path segment if a caller sent a path
  const segments = raw.replace(/\\/g, '/').split('/');
  const base = segments[segments.length - 1] ?? '';

  // Strip ASCII control chars, path separators, quotes, and weird whitespace
  const cleaned = base
    .replace(/[\u0000-\u001F\u007F/\\:*?"<>|]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '');

  if (!cleaned) return fallback;

  if (cleaned.length <= MAX_FILENAME_CHARS) {
    return cleaned;
  }

  // Preserve file extension when truncating long names
  const dotIdx = cleaned.lastIndexOf('.');
  if (dotIdx > 0 && cleaned.length - dotIdx <= 10) {
    const ext = cleaned.slice(dotIdx);
    const stem = cleaned.slice(0, MAX_FILENAME_CHARS - ext.length).trim();
    return `${stem || 'file'}${ext}`;
  }

  return cleaned.slice(0, MAX_FILENAME_CHARS).trim() || fallback;
}

export function validateMediaUploadRequest(
  input: MediaUploadRequestInput,
): { ok: true; value: ValidatedMediaUploadRequest } | { ok: false; code: string; message: string } {
  const kind = input.kind;
  if (kind !== 'voice' && kind !== 'file') {
    return {
      ok: false,
      code: 'INVALID_MEDIA_KIND',
      message: 'Attachment kind must be "voice" or "file".',
    };
  }

  const mimeType = normalizeMimeType(input.mimeType);
  const allowedMimes: readonly string[] = kind === 'voice' ? ALLOWED_VOICE_MIMES : ALLOWED_FILE_MIMES;
  if (!mimeType || !allowedMimes.includes(mimeType)) {
    return {
      ok: false,
      code: 'UNSUPPORTED_MIME_TYPE',
      message:
        kind === 'voice'
          ? 'Unsupported audio format. Allowed: M4A, MP4 audio, AAC, MP3.'
          : 'Unsupported file type. Allowed: PDF, JPEG, PNG, WebP, TXT, CSV.',
    };
  }

  const sizeBytes = typeof input.sizeBytes === 'number' ? input.sizeBytes : Number(input.sizeBytes);
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) {
    return {
      ok: false,
      code: 'INVALID_FILE_SIZE',
      message: 'File size must be a positive number of bytes.',
    };
  }

  const maxBytes = kind === 'voice' ? MAX_VOICE_BYTES : MAX_FILE_BYTES;
  if (sizeBytes > maxBytes) {
    const limitMb = kind === 'voice' ? '2 MB' : '5 MB';
    return {
      ok: false,
      code: 'FILE_TOO_LARGE',
      message: `${kind === 'voice' ? 'Voice message' : 'File'} exceeds the ${limitMb} maximum size limit.`,
    };
  }

  const ext = MIME_TO_EXT[mimeType] ?? (kind === 'voice' ? 'm4a' : 'bin');
  const rawName = typeof input.fileName === 'string' ? input.fileName : '';
  if (rawName && hasBlockedExtension(rawName)) {
    return {
      ok: false,
      code: 'BLOCKED_FILE_TYPE',
      message: 'Executable or script file types (.apk, .exe, .js, .html, .svg) are not allowed.',
    };
  }

  const fileName =
    kind === 'voice'
      ? sanitizeFileName(rawName || `voice-note.${ext}`, ext)
      : sanitizeFileName(rawName || `file.${ext}`, ext);

  if (hasBlockedExtension(fileName)) {
    return {
      ok: false,
      code: 'BLOCKED_FILE_TYPE',
      message: 'Executable or script file types (.apk, .exe, .js, .html, .svg) are not allowed.',
    };
  }

  let durationMs: number | null = null;
  if (kind === 'voice') {
    const rawDuration =
      typeof input.durationMs === 'number' ? input.durationMs : Number(input.durationMs);
    if (!Number.isFinite(rawDuration) || rawDuration < MIN_VOICE_DURATION_MS) {
      return {
        ok: false,
        code: 'VOICE_TOO_SHORT',
        message: 'Voice message is too short to send.',
      };
    }
    if (rawDuration > MAX_VOICE_DURATION_MS) {
      return {
        ok: false,
        code: 'VOICE_TOO_LONG',
        message: 'Voice message cannot exceed 60 seconds.',
      };
    }
    durationMs = Math.round(rawDuration);
  }

  return {
    ok: true,
    value: {
      kind,
      mimeType,
      sizeBytes: Math.round(sizeBytes),
      ext,
      fileName,
      durationMs,
    },
  };
}

/**
 * Preserves Solana base58 wallet address case verbatim (never .toLowerCase()).
 */
export function buildStoragePath(walletAddress: string, kind: MediaKind, ext: string): string {
  const cleanExt = ext.replace(/[^a-z0-9]/gi, '').toLowerCase() || (kind === 'voice' ? 'm4a' : 'bin');
  return `${walletAddress}/${kind}/${crypto.randomUUID()}.${cleanExt}`;
}

/**
 * Ensures storagePath belongs strictly to `${walletAddress}/(voice|file)/<uuid>.<ext>`
 * with zero directory traversal (`..`, backslashes, leading slashes, or extra segments).
 */
export function isOwnedStoragePath(storagePath: unknown, walletAddress: string): boolean {
  if (typeof storagePath !== 'string' || !walletAddress) return false;
  if (storagePath.includes('..') || storagePath.includes('\\') || storagePath.startsWith('/')) {
    return false;
  }
  const parts = storagePath.split('/');
  if (parts.length !== 3) return false;
  const [owner, kind, filename] = parts;
  if (owner !== walletAddress) return false;
  if (kind !== 'voice' && kind !== 'file') return false;
  if (!filename || !/^[a-f0-9-]{36}\.[a-z0-9]{2,5}$/i.test(filename)) return false;
  return true;
}

export function isValidStoredObjectPath(storagePath: unknown): storagePath is string {
  if (typeof storagePath !== 'string') return false;
  if (storagePath.includes('..') || storagePath.includes('\\') || storagePath.startsWith('/')) {
    return false;
  }
  const parts = storagePath.split('/');
  if (parts.length !== 3) return false;
  const [owner, kind, filename] = parts;
  if (!owner || owner.length < 32 || owner.length > 48) return false;
  if (kind !== 'voice' && kind !== 'file') return false;
  if (!filename || !/^[a-f0-9-]{36}\.[a-z0-9]{2,5}$/i.test(filename)) return false;
  return true;
}
