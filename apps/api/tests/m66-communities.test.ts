import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildPollState,
  canModerateTarget,
  canPostInRoom,
  extractHttpsLinks,
  generateInviteCode,
  isRoomReadableByActor,
  validatePollInput,
} from '../src/lib/communityRules.ts';

test('Private room visibility and ban rules block non-members and banned users', () => {
  assert.equal(
    isRoomReadableByActor({ roomKind: 'group', visibility: 'public', isMember: false, isBanned: false }),
    true,
  );
  assert.equal(
    isRoomReadableByActor({ roomKind: 'group', visibility: 'private', isMember: false, isBanned: false }),
    false,
  );
  assert.equal(
    isRoomReadableByActor({ roomKind: 'channel', visibility: 'private', isMember: true, isBanned: false }),
    true,
  );
  assert.equal(
    isRoomReadableByActor({ roomKind: 'channel', visibility: 'public', isMember: true, isBanned: true }),
    false,
  );
});

test('generateInviteCode produces 12-char hex codes', () => {
  const a = generateInviteCode();
  const b = generateInviteCode();
  assert.match(a, /^[0-9a-f]{12}$/);
  assert.match(b, /^[0-9a-f]{12}$/);
  assert.notEqual(a, b);
});

test('canPostInRoom enforces announcements_only, muted_until, is_banned, and permissions.canPost', () => {
  const owner = 'So11111111111111111111111111111111111111112';
  const member = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN';
  const now = Date.parse('2026-12-10T15:00:00.000Z');

  // Announcements-only blocks regular member, allows owner/mod
  const annMember = canPostInRoom({
    roomKind: 'channel',
    visibility: 'public',
    announcementsOnly: true,
    isSgtGated: false,
    actorHasSgt: false,
    actorWallet: member,
    roomCreatedBy: owner,
    member: { role: 'member' },
    nowMs: now,
  });
  assert.equal(annMember.ok, false);
  if (!annMember.ok) assert.equal(annMember.code, 'ANNOUNCEMENTS_ONLY');

  const annAdmin = canPostInRoom({
    roomKind: 'channel',
    visibility: 'public',
    announcementsOnly: true,
    isSgtGated: false,
    actorHasSgt: false,
    actorWallet: member,
    roomCreatedBy: owner,
    member: { role: 'mod' },
    nowMs: now,
  });
  assert.equal(annAdmin.ok, true);

  // Active mute blocks member
  const muted = canPostInRoom({
    roomKind: 'group',
    visibility: 'public',
    announcementsOnly: false,
    isSgtGated: false,
    actorHasSgt: false,
    actorWallet: member,
    roomCreatedBy: owner,
    member: { role: 'member', mutedUntil: '2026-12-10T16:00:00.000Z' },
    nowMs: now,
  });
  assert.equal(muted.ok, false);
  if (!muted.ok) assert.equal(muted.code, 'MUTED');

  // Banned user blocked
  const banned = canPostInRoom({
    roomKind: 'group',
    visibility: 'public',
    announcementsOnly: false,
    isSgtGated: false,
    actorHasSgt: false,
    actorWallet: member,
    roomCreatedBy: owner,
    member: { role: 'member', isBanned: true },
    nowMs: now,
  });
  assert.equal(banned.ok, false);
  if (!banned.ok) assert.equal(banned.code, 'BANNED');

  // Granular canPost: false blocks member
  const restricted = canPostInRoom({
    roomKind: 'group',
    visibility: 'public',
    announcementsOnly: false,
    isSgtGated: false,
    actorHasSgt: false,
    actorWallet: member,
    roomCreatedBy: owner,
    member: { role: 'member', permissions: { canPost: false } },
    nowMs: now,
  });
  assert.equal(restricted.ok, false);
  if (!restricted.ok) assert.equal(restricted.code, 'PERMISSION_DENIED');
});

test('canModerateTarget protects owners and restricts role promotion to owners', () => {
  const owner = 'So11111111111111111111111111111111111111112';
  const mod = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN';
  const user = 'SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3';

  assert.equal(
    canModerateTarget({
      actorWallet: mod,
      targetWallet: owner,
      roomCreatedBy: owner,
      actorRole: 'mod',
      targetRole: 'owner',
      changingRoleOrPermissions: false,
    }).ok,
    false,
  );
  assert.equal(
    canModerateTarget({
      actorWallet: mod,
      targetWallet: user,
      roomCreatedBy: owner,
      actorRole: 'mod',
      targetRole: 'member',
      changingRoleOrPermissions: true,
    }).ok,
    false,
  );
  assert.equal(
    canModerateTarget({
      actorWallet: mod,
      targetWallet: user,
      roomCreatedBy: owner,
      actorRole: 'mod',
      targetRole: 'member',
      changingRoleOrPermissions: false,
    }).ok,
    true,
  );
  assert.equal(
    canModerateTarget({
      actorWallet: owner,
      targetWallet: user,
      roomCreatedBy: owner,
      actorRole: 'owner',
      targetRole: 'member',
      changingRoleOrPermissions: true,
    }).ok,
    true,
  );
});

test('Poll & Quiz validation and vote reveal hides quiz answer until user votes', () => {
  const badQuiz = validatePollInput({
    question: 'What is Solana native token?',
    kind: 'quiz',
    options: ['SOL', 'ETH'],
    correctOptionIndex: 5,
  });
  assert.equal(badQuiz.ok, false);

  const goodQuiz = validatePollInput({
    question: 'What is Solana native token?',
    kind: 'quiz',
    options: ['SOL', 'ETH'],
    correctOptionIndex: 0,
    explanation: 'SOL pays fees on Solana.',
  });
  assert.equal(goodQuiz.ok, true);

  const basePoll = {
    id: 'poll-1',
    room_id: 'room-1',
    message_id: 'msg-1',
    creator_wallet: 'creator',
    question: 'What is Solana native token?',
    kind: 'quiz' as const,
    options: ['SOL', 'ETH'],
    correct_option_index: 0,
    explanation: 'SOL pays fees on Solana.',
    is_anonymous: false,
    closes_at: null,
    created_at: '2026-12-10T15:00:00.000Z',
  };

  // Before voting, another user cannot see correctOptionIndex
  const beforeVote = buildPollState({ poll: basePoll, votes: [], viewerWallet: 'voter1' });
  assert.equal(beforeVote.correctOptionIndex, null);
  assert.equal(beforeVote.explanation, null);

  // After voting, answer & explanation are revealed with exact percentages
  const afterVote = buildPollState({
    poll: basePoll,
    votes: [{ voter_wallet: 'voter1', option_index: 0 }],
    viewerWallet: 'voter1',
  });
  assert.equal(afterVote.correctOptionIndex, 0);
  assert.equal(afterVote.explanation, 'SOL pays fees on Solana.');
  assert.equal(afterVote.myVoteIndex, 0);
  assert.equal(afterVote.options[0].percentage, 100);
});

test('extractHttpsLinks extracts unique clean https URLs and ignores cleartext http', () => {
  const links = extractHttpsLinks(
    'Check https://www.coingecko.com/en/api/ and http://insecure.local plus https://vyrona-web.pages.dev/join/abc123.',
  );
  assert.deepEqual(links, [
    'https://www.coingecko.com/en/api/',
    'https://vyrona-web.pages.dev/join/abc123',
  ]);
});
