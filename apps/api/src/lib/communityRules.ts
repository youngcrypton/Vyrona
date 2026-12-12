export interface MemberPermissions {
  canPost: boolean;
  canPin: boolean;
  canCreatePolls: boolean;
  canInvite: boolean;
  canManageTopics: boolean;
}

export const DEFAULT_MEMBER_PERMISSIONS: MemberPermissions = {
  canPost: true,
  canPin: false,
  canCreatePolls: true,
  canInvite: true,
  canManageTopics: false,
};

export const ADMIN_MEMBER_PERMISSIONS: MemberPermissions = {
  canPost: true,
  canPin: true,
  canCreatePolls: true,
  canInvite: true,
  canManageTopics: true,
};

export function normalizePermissions(raw: unknown, role?: string | null): MemberPermissions {
  const base = role === 'owner' || role === 'mod' ? ADMIN_MEMBER_PERMISSIONS : DEFAULT_MEMBER_PERMISSIONS;
  if (!raw || typeof raw !== 'object') return { ...base };
  const obj = raw as Record<string, unknown>;
  return {
    canPost: typeof obj.canPost === 'boolean' ? obj.canPost : base.canPost,
    canPin: typeof obj.canPin === 'boolean' ? obj.canPin : base.canPin,
    canCreatePolls: typeof obj.canCreatePolls === 'boolean' ? obj.canCreatePolls : base.canCreatePolls,
    canInvite: typeof obj.canInvite === 'boolean' ? obj.canInvite : base.canInvite,
    canManageTopics: typeof obj.canManageTopics === 'boolean' ? obj.canManageTopics : base.canManageTopics,
  };
}

export function generateInviteCode(): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function isRoomReadableByActor(params: {
  roomKind: 'channel' | 'group' | 'dm';
  visibility: 'public' | 'private';
  isMember: boolean;
  isBanned: boolean;
}): boolean {
  if (params.isBanned) return false;
  if (params.roomKind === 'dm') return params.isMember;
  if (params.visibility === 'public') return true;
  return params.isMember;
}

export function canPostInRoom(params: {
  roomKind: 'channel' | 'group' | 'dm';
  visibility: 'public' | 'private';
  announcementsOnly: boolean;
  isSgtGated: boolean;
  actorHasSgt: boolean;
  actorWallet: string;
  roomCreatedBy: string | null | undefined;
  member: {
    role: string;
    permissions?: unknown;
    mutedUntil?: string | null;
    isBanned?: boolean;
  } | null;
  nowMs?: number;
}): { ok: true } | { ok: false; status: 403; code: string; message: string } {
  const now = params.nowMs ?? Date.now();
  const isOwner = Boolean(
    params.roomCreatedBy === params.actorWallet || params.member?.role === 'owner',
  );
  const isAdmin = isOwner || params.member?.role === 'mod';

  if (params.member?.isBanned) {
    return {
      ok: false,
      status: 403,
      code: 'BANNED',
      message: 'You are banned from this room.',
    };
  }

  if (params.isSgtGated && !params.actorHasSgt) {
    return {
      ok: false,
      status: 403,
      code: 'SGT_REQUIRED',
      message: 'Server-verified Seeker Genesis Token required to post in this room.',
    };
  }

  if ((params.roomKind === 'dm' || params.visibility === 'private') && !params.member && !isOwner) {
    return {
      ok: false,
      status: 403,
      code: 'FORBIDDEN',
      message: 'Join this room first before posting.',
    };
  }

  if (params.announcementsOnly && !isAdmin) {
    return {
      ok: false,
      status: 403,
      code: 'ANNOUNCEMENTS_ONLY',
      message: 'Only room owners and admins can post in announcements-only mode.',
    };
  }

  if (!isAdmin && params.member?.mutedUntil) {
    const muteUntilMs = Date.parse(params.member.mutedUntil);
    if (!Number.isNaN(muteUntilMs) && muteUntilMs > now) {
      return {
        ok: false,
        status: 403,
        code: 'MUTED',
        message: 'You are temporarily muted in this room.',
      };
    }
  }

  if (!isAdmin && params.member) {
    const perms = normalizePermissions(params.member.permissions, params.member.role);
    if (!perms.canPost) {
      return {
        ok: false,
        status: 403,
        code: 'PERMISSION_DENIED',
        message: 'Posting permission has been restricted by a room admin.',
      };
    }
  }

  return { ok: true };
}

export function canModerateTarget(params: {
  actorWallet: string;
  targetWallet: string;
  roomCreatedBy: string | null | undefined;
  actorRole: string | null | undefined;
  targetRole: string | null | undefined;
  changingRoleOrPermissions: boolean;
}): { ok: true } | { ok: false; message: string } {
  const actorIsOwner = params.roomCreatedBy === params.actorWallet || params.actorRole === 'owner';
  const actorIsMod = params.actorRole === 'mod';
  const targetIsOwner = params.roomCreatedBy === params.targetWallet || params.targetRole === 'owner';
  const targetIsMod = params.targetRole === 'mod';

  if (params.actorWallet === params.targetWallet) {
    return { ok: false, message: 'You cannot moderate your own membership.' };
  }
  if (targetIsOwner) {
    return { ok: false, message: 'The room owner cannot be muted, kicked, or banned.' };
  }
  if (params.changingRoleOrPermissions && !actorIsOwner) {
    return { ok: false, message: 'Only the room owner can promote/demote admins or edit permissions.' };
  }
  if (!actorIsOwner && !actorIsMod) {
    return { ok: false, message: 'Admin privileges required.' };
  }
  if (actorIsMod && targetIsMod) {
    return { ok: false, message: 'Admins cannot moderate other admins.' };
  }
  return { ok: true };
}

export interface PollOptionStat {
  index: number;
  text: string;
  votes: number;
  percentage: number;
}

export interface PollStateDTO {
  id: string;
  roomId: string;
  messageId: string | null;
  creatorWallet: string;
  question: string;
  kind: 'poll' | 'quiz';
  options: PollOptionStat[];
  totalVotes: number;
  myVoteIndex: number | null;
  isAnonymous: boolean;
  correctOptionIndex: number | null;
  explanation: string | null;
  closesAt: string | null;
  createdAt: string;
}

export function validatePollInput(input: {
  question?: string;
  kind?: string;
  options?: unknown;
  correctOptionIndex?: number | null;
  explanation?: string | null;
  isAnonymous?: boolean;
}):
  | {
      ok: true;
      question: string;
      kind: 'poll' | 'quiz';
      options: string[];
      correctOptionIndex: number | null;
      explanation: string | null;
      isAnonymous: boolean;
    }
  | { ok: false; message: string } {
  const question = typeof input.question === 'string' ? input.question.trim() : '';
  if (question.length < 3 || question.length > 240) {
    return { ok: false, message: 'Poll question must be 3–240 characters.' };
  }

  const kind: 'poll' | 'quiz' = input.kind === 'quiz' ? 'quiz' : 'poll';
  if (!Array.isArray(input.options)) {
    return { ok: false, message: 'Provide 2 to 6 poll options.' };
  }

  const options = input.options
    .map((opt) => (typeof opt === 'string' ? opt.trim() : ''))
    .filter((opt) => opt.length > 0)
    .slice(0, 6);

  if (options.length < 2 || options.length > 6) {
    return { ok: false, message: 'Provide between 2 and 6 non-empty options.' };
  }

  for (const opt of options) {
    if (opt.length > 100) {
      return { ok: false, message: 'Each option must be 100 characters or fewer.' };
    }
  }

  let correctOptionIndex: number | null = null;
  if (kind === 'quiz') {
    if (
      typeof input.correctOptionIndex !== 'number' ||
      !Number.isInteger(input.correctOptionIndex) ||
      input.correctOptionIndex < 0 ||
      input.correctOptionIndex >= options.length
    ) {
      return { ok: false, message: 'Quiz polls require a valid correctOptionIndex.' };
    }
    correctOptionIndex = input.correctOptionIndex;
  }

  const explanation =
    kind === 'quiz' && typeof input.explanation === 'string' && input.explanation.trim().length > 0
      ? input.explanation.trim().slice(0, 240)
      : null;

  return {
    ok: true,
    question,
    kind,
    options,
    correctOptionIndex,
    explanation,
    isAnonymous: Boolean(input.isAnonymous),
  };
}

export function buildPollState(params: {
  poll: {
    id: string;
    room_id: string;
    message_id: string | null;
    creator_wallet: string;
    question: string;
    kind: 'poll' | 'quiz';
    options: string[];
    correct_option_index: number | null;
    explanation: string | null;
    is_anonymous: boolean;
    closes_at: string | null;
    created_at: string;
  };
  votes: Array<{ voter_wallet: string; option_index: number }>;
  viewerWallet?: string | null;
}): PollStateDTO {
  const { poll, votes, viewerWallet } = params;
  const optionTexts = Array.isArray(poll.options) ? poll.options : [];
  const counts = new Array<number>(optionTexts.length).fill(0);
  let myVoteIndex: number | null = null;

  for (const v of votes) {
    if (v.option_index >= 0 && v.option_index < counts.length) {
      counts[v.option_index] += 1;
    }
    if (viewerWallet && v.voter_wallet === viewerWallet) {
      myVoteIndex = v.option_index;
    }
  }

  const totalVotes = counts.reduce((sum, n) => sum + n, 0);
  const options: PollOptionStat[] = optionTexts.map((text, index) => ({
    index,
    text,
    votes: counts[index],
    percentage: totalVotes > 0 ? Math.round((counts[index] / totalVotes) * 100) : 0,
  }));

  const revealQuizAnswer =
    poll.kind === 'quiz' &&
    (myVoteIndex !== null || (viewerWallet !== null && viewerWallet === poll.creator_wallet));

  return {
    id: poll.id,
    roomId: poll.room_id,
    messageId: poll.message_id,
    creatorWallet: poll.creator_wallet,
    question: poll.question,
    kind: poll.kind,
    options,
    totalVotes,
    myVoteIndex,
    isAnonymous: Boolean(poll.is_anonymous),
    correctOptionIndex: revealQuizAnswer ? poll.correct_option_index : null,
    explanation: revealQuizAnswer ? poll.explanation : null,
    closesAt: poll.closes_at,
    createdAt: poll.created_at,
  };
}

const HTTPS_URL_REGEX = /https:\/\/[^\s<>"{}|\\^`[\]]+/gi;

export function extractHttpsLinks(text: string): string[] {
  if (!text) return [];
  const matches = text.match(HTTPS_URL_REGEX) ?? [];
  const unique = new Set<string>();
  for (const raw of matches) {
    const cleaned = raw.replace(/[.,!?;:)\]]+$/, '');
    if (cleaned.startsWith('https://') && cleaned.length <= 500) {
      unique.add(cleaned);
    }
  }
  return Array.from(unique);
}
