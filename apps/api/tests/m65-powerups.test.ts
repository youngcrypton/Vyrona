import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildForwardedFromMetadata,
  canDeleteMessage,
  canEditMessage,
  isMessageDispatched,
  resolveEffectiveLastSeen,
  resolveEffectiveReadReceipt,
  validateScheduledFor,
} from '../src/lib/messagingPowerups.ts';

test('canEditMessage allows sender to edit own text message and rejects others or special kinds', () => {
  const alice = 'So11111111111111111111111111111111111111112';
  const bob = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN';

  assert.deepEqual(canEditMessage({ senderWallet: alice, actorWallet: alice, kind: 'text' }), { ok: true });

  const other = canEditMessage({ senderWallet: alice, actorWallet: bob, kind: 'text' });
  assert.equal(other.ok, false);
  if (!other.ok) assert.equal(other.status, 403);

  for (const kind of ['alpha_call', 'tip', 'system', 'token_card']) {
    const res = canEditMessage({ senderWallet: alice, actorWallet: alice, kind });
    assert.equal(res.ok, false);
    if (!res.ok) assert.equal(res.status, 400);
  }
});

test('canDeleteMessage enforces sender ownership and channel/group admin moderation rules', () => {
  const alice = 'So11111111111111111111111111111111111111112';
  const bob = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN';

  // Sender can always delete own message in DM or room
  assert.equal(
    canDeleteMessage({ senderWallet: alice, actorWallet: alice, roomKind: 'dm', roomCreatedBy: bob, actorRole: 'member' }),
    true,
  );
  // In a DM, peer cannot delete your message
  assert.equal(
    canDeleteMessage({ senderWallet: alice, actorWallet: bob, roomKind: 'dm', roomCreatedBy: bob, actorRole: 'member' }),
    false,
  );
  // In a channel/group, owner or mod can delete another member's message
  assert.equal(
    canDeleteMessage({ senderWallet: alice, actorWallet: bob, roomKind: 'group', roomCreatedBy: bob, actorRole: 'owner' }),
    true,
  );
  assert.equal(
    canDeleteMessage({ senderWallet: alice, actorWallet: bob, roomKind: 'channel', roomCreatedBy: alice, actorRole: 'mod' }),
    true,
  );
  // Regular member cannot delete another user's message
  assert.equal(
    canDeleteMessage({ senderWallet: alice, actorWallet: bob, roomKind: 'channel', roomCreatedBy: alice, actorRole: 'member' }),
    false,
  );
});

test('buildForwardedFromMetadata constructs clean attribution object', () => {
  const meta = buildForwardedFromMetadata({
    roomId: 'room-123',
    roomName: '#solana-pulse',
    senderLabel: 'alice.skr',
    originalMessageId: 'msg-456',
  });
  assert.deepEqual(meta, {
    roomId: 'room-123',
    roomName: '#solana-pulse',
    senderLabel: 'alice.skr',
    originalMessageId: 'msg-456',
  });
});

test('Read Receipt and Last Seen privacy rules strictly return null when disabled by either party', () => {
  const ts = '2026-12-10T12:00:00.000Z';

  assert.equal(
    resolveEffectiveReadReceipt({ viewerReadReceiptsEnabled: true, peerReadReceiptsEnabled: true, peerLastReadAt: ts }),
    ts,
  );
  assert.equal(
    resolveEffectiveReadReceipt({ viewerReadReceiptsEnabled: false, peerReadReceiptsEnabled: true, peerLastReadAt: ts }),
    null,
  );
  assert.equal(
    resolveEffectiveReadReceipt({ viewerReadReceiptsEnabled: true, peerReadReceiptsEnabled: false, peerLastReadAt: ts }),
    null,
  );

  assert.equal(
    resolveEffectiveLastSeen({ viewerLastSeenEnabled: true, peerLastSeenEnabled: true, peerLastSeenAt: ts }),
    ts,
  );
  assert.equal(
    resolveEffectiveLastSeen({ viewerLastSeenEnabled: true, peerLastSeenEnabled: false, peerLastSeenAt: ts }),
    null,
  );
  assert.equal(
    resolveEffectiveLastSeen({ viewerLastSeenEnabled: false, peerLastSeenEnabled: true, peerLastSeenAt: ts }),
    null,
  );
});

test('validateScheduledFor and isMessageDispatched enforce 1-minute to 30-day window and visibility rules', () => {
  const now = Date.parse('2026-12-10T12:00:00.000Z');

  assert.equal(validateScheduledFor('not-a-date', now).ok, false);
  assert.equal(validateScheduledFor('2026-12-10T12:00:30.000Z', now).ok, false); // 30s < 1 min
  assert.equal(validateScheduledFor('2027-02-01T12:00:00.000Z', now).ok, false); // > 30 days

  const valid = validateScheduledFor('2026-12-10T12:10:00.000Z', now);
  assert.equal(valid.ok, true);
  if (valid.ok) assert.equal(valid.iso, '2026-12-10T12:10:00.000Z');

  assert.equal(isMessageDispatched({ scheduled_for: null, dispatched_at: null }), true);
  assert.equal(isMessageDispatched({ scheduled_for: '2026-12-10T12:10:00.000Z', dispatched_at: null }), false);
  assert.equal(
    isMessageDispatched({ scheduled_for: '2026-12-10T12:10:00.000Z', dispatched_at: '2026-12-10T12:10:02.000Z' }),
    true,
  );
});
