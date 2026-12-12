import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MAX_FILE_BYTES,
  MAX_FILENAME_CHARS,
  MAX_VOICE_BYTES,
  MAX_VOICE_DURATION_MS,
  buildStoragePath,
  isOwnedStoragePath,
  sanitizeFileName,
  validateMediaUploadRequest,
} from '../src/lib/mediaRules.ts';

const SAMPLE_WALLET = '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU';
const OTHER_WALLET = '9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin';

test('validateMediaUploadRequest accepts valid voice note within 60s and 2 MB', () => {
  const res = validateMediaUploadRequest({
    kind: 'voice',
    mimeType: 'audio/mp4',
    sizeBytes: 340_000,
    durationMs: 18_500,
    fileName: 'voice-note.m4a',
  });
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.value.kind, 'voice');
    assert.equal(res.value.ext, 'm4a');
    assert.equal(res.value.durationMs, 18_500);
  }
});

test('validateMediaUploadRequest rejects voice notes exceeding 60s or 2 MB or too short', () => {
  const tooLong = validateMediaUploadRequest({
    kind: 'voice',
    mimeType: 'audio/m4a',
    sizeBytes: 500_000,
    durationMs: MAX_VOICE_DURATION_MS + 1,
  });
  assert.equal(tooLong.ok, false);
  if (!tooLong.ok) assert.equal(tooLong.code, 'VOICE_TOO_LONG');

  const tooBig = validateMediaUploadRequest({
    kind: 'voice',
    mimeType: 'audio/m4a',
    sizeBytes: MAX_VOICE_BYTES + 1,
    durationMs: 12_000,
  });
  assert.equal(tooBig.ok, false);
  if (!tooBig.ok) assert.equal(tooBig.code, 'FILE_TOO_LARGE');

  const tooShort = validateMediaUploadRequest({
    kind: 'voice',
    mimeType: 'audio/m4a',
    sizeBytes: 4_096,
    durationMs: 100,
  });
  assert.equal(tooShort.ok, false);
  if (!tooShort.ok) assert.equal(tooShort.code, 'VOICE_TOO_SHORT');
});

test('validateMediaUploadRequest enforces 5 MB file limit and strict MIME allowlist', () => {
  const validPdf = validateMediaUploadRequest({
    kind: 'file',
    mimeType: 'application/pdf',
    sizeBytes: MAX_FILE_BYTES,
    fileName: 'Solana Q4 Report.pdf',
  });
  assert.equal(validPdf.ok, true);

  const oversized = validateMediaUploadRequest({
    kind: 'file',
    mimeType: 'application/pdf',
    sizeBytes: MAX_FILE_BYTES + 1,
    fileName: 'huge.pdf',
  });
  assert.equal(oversized.ok, false);
  if (!oversized.ok) assert.equal(oversized.code, 'FILE_TOO_LARGE');

  const badMime = validateMediaUploadRequest({
    kind: 'file',
    mimeType: 'application/vnd.android.package-archive',
    sizeBytes: 120_000,
    fileName: 'installer.apk',
  });
  assert.equal(badMime.ok, false);
  if (!badMime.ok) assert.equal(badMime.code, 'UNSUPPORTED_MIME_TYPE');
});

test('validateMediaUploadRequest blocks executable/script extensions even with spoofed MIME', () => {
  for (const name of ['payload.apk', 'dropper.exe', 'evil.js', 'phish.html', 'xss.svg']) {
    const res = validateMediaUploadRequest({
      kind: 'file',
      mimeType: 'text/plain',
      sizeBytes: 1_024,
      fileName: name,
    });
    assert.equal(res.ok, false, `Expected ${name} to be rejected`);
    if (!res.ok) assert.equal(res.code, 'BLOCKED_FILE_TYPE');
  }
});

test('sanitizeFileName strips path separators, control chars, and caps at 80 chars', () => {
  assert.equal(sanitizeFileName('../../etc/passwd', 'txt'), 'passwd');
  assert.equal(sanitizeFileName('C:\\Users\\Alice\\report\u0000\n.pdf', 'pdf'), 'report.pdf');
  assert.equal(sanitizeFileName('...hidden.csv', 'csv'), 'hidden.csv');

  const longName = `${'a'.repeat(120)}.pdf`;
  const cleaned = sanitizeFileName(longName, 'pdf');
  assert.ok(cleaned.length <= MAX_FILENAME_CHARS);
  assert.ok(cleaned.endsWith('.pdf'));
});

test('buildStoragePath preserves Solana base58 wallet case and isOwnedStoragePath blocks spoofing/traversal', () => {
  const path = buildStoragePath(SAMPLE_WALLET, 'voice', 'm4a');
  assert.ok(path.startsWith(`${SAMPLE_WALLET}/voice/`));
  assert.equal(isOwnedStoragePath(path, SAMPLE_WALLET), true);
  // Base58 is case-sensitive — lowercased wallet must NOT match
  assert.equal(isOwnedStoragePath(path, SAMPLE_WALLET.toLowerCase()), false);
  assert.equal(isOwnedStoragePath(path, OTHER_WALLET), false);
  assert.equal(isOwnedStoragePath(`${SAMPLE_WALLET}/../${OTHER_WALLET}/voice/00000000-0000-0000-0000-000000000000.m4a`, SAMPLE_WALLET), false);
  assert.equal(isOwnedStoragePath(`/${SAMPLE_WALLET}/voice/00000000-0000-0000-0000-000000000000.m4a`, SAMPLE_WALLET), false);
  assert.equal(isOwnedStoragePath(`${SAMPLE_WALLET}\\voice\\00000000-0000-0000-0000-000000000000.m4a`, SAMPLE_WALLET), false);
});
