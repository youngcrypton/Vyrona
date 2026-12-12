import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canUserEditRoom,
  normalizeDisplayNameKey,
  normalizeRoomTitle,
  validateAvatarInput,
} from '../src/types.ts';

test('Avatar validator accepts https URLs, valid JPEG/PNG data URIs, and rejects cleartext http or scripts', () => {
  assert.deepEqual(validateAvatarInput(null), { ok: true, value: null });
  assert.deepEqual(validateAvatarInput('   '), { ok: true, value: null });
  assert.deepEqual(validateAvatarInput('https://example.com/pic.png'), {
    ok: true,
    value: 'https://example.com/pic.png',
  });
  assert.deepEqual(validateAvatarInput('data:image/jpeg;base64,/9j/4AAQSkZJRg=='), {
    ok: true,
    value: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
  });

  const httpRes = validateAvatarInput('http://insecure.example/pic.png');
  assert.equal(httpRes.ok, false);

  const svgRes = validateAvatarInput('data:image/svg+xml;base64,PHN2Zz4=');
  assert.equal(svgRes.ok, false);
});

test('Room edit permission is strictly limited to channel/group owner or admin and never DMs or members', () => {
  const owner = 'So11111111111111111111111111111111111111112';
  const member = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN';

  assert.equal(
    canUserEditRoom({ roomKind: 'channel', createdBy: owner, walletAddress: owner, memberRole: 'owner' }),
    true,
  );
  assert.equal(
    canUserEditRoom({ roomKind: 'group', createdBy: owner, walletAddress: member, memberRole: 'mod' }),
    true,
  );
  assert.equal(
    canUserEditRoom({ roomKind: 'channel', createdBy: owner, walletAddress: member, memberRole: 'member' }),
    false,
  );
  assert.equal(
    canUserEditRoom({ roomKind: 'channel', createdBy: null, walletAddress: null, memberRole: null }),
    false,
  );
  assert.equal(
    canUserEditRoom({ roomKind: 'dm', createdBy: owner, walletAddress: owner, memberRole: 'owner' }),
    false,
  );
});

test('normalizeRoomTitle strips leading # prefixes and collapses whitespace', () => {
  assert.equal(normalizeRoomTitle('#solana-pulse'), 'solana-pulse');
  assert.equal(normalizeRoomTitle('###  Solana   Alpha  '), 'Solana Alpha');
  assert.equal(normalizeRoomTitle('Solana Pulse'), 'Solana Pulse');
  assert.equal(normalizeRoomTitle('   #   '), '');
});

test('normalizeDisplayNameKey normalizes case and whitespace for unique name checks', () => {
  assert.equal(normalizeDisplayNameKey('  Alice  Solana '), 'alice solana');
  assert.equal(normalizeDisplayNameKey('ALICE SOLANA'), 'alice solana');
  assert.equal(normalizeDisplayNameKey('   '), null);
  assert.equal(normalizeDisplayNameKey(null), null);
});
