import { Hono } from 'hono';
import {
  BUILTIN_INTEL_BOT_COMMANDS,
  generateBotToken,
  generateRandomHex,
  hashBotToken,
  parseSlashCommand,
  sanitizeBotCommands,
  signWebhookPayload,
  validateBotHandle,
  validateBotWebhookUrl,
  validateInlineButtons,
  type BotCommandSpec,
  type InlineButtonRow,
} from '../lib/botEngine';
import { createCoinGeckoClient } from '../lib/coingecko';
import { buildPollState, validatePollInput } from '../lib/communityRules';
import { broadcastRealtime, createSupabaseAdmin } from '../lib/supabase';
import { optionalAuth, requireAuth } from '../middleware/auth';
import { canUserEditRoom, isValidSolanaAddress, type AppVariables, type Env } from '../types';
import { buildUnfurledTokenCard, fetchSolanaTokenIntel } from './cg';

const QUICK_SOLANA_MINTS: Record<string, string> = {
  SKR: 'SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3',
  SOL: 'So11111111111111111111111111111111111111112',
  WSOL: 'So11111111111111111111111111111111111111112',
  JUP: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
  BONK: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
  USDC: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
};

interface BotRow {
  id: string;
  handle: string;
  display_name: string;
  description: string | null;
  avatar_url: string | null;
  owner_wallet: string | null;
  webhook_url: string | null;
  webhook_secret?: string | null;
  commands: BotCommandSpec[];
  is_builtin: boolean;
  created_at: string;
}

function isMissingBotSchema(err: { code?: string; message?: string } | null | undefined): boolean {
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

export function formatBotPublic(row: BotRow) {
  return {
    id: row.id,
    handle: row.handle,
    displayName: row.display_name,
    description: row.description,
    avatarUrl: row.avatar_url,
    ownerWallet: row.owner_wallet,
    hasWebhook: Boolean(row.webhook_url),
    webhookUrl: row.webhook_url,
    commands: Array.isArray(row.commands) ? row.commands : [],
    isBuiltin: Boolean(row.is_builtin),
    createdAt: row.created_at,
  };
}

async function resolveSolanaTokenAddress(env: Env, queryRaw: string): Promise<string | null> {
  const clean = queryRaw.trim().replace(/^\$/, '');
  if (!clean) return null;
  if (isValidSolanaAddress(clean)) return clean;

  const upper = clean.toUpperCase();
  if (QUICK_SOLANA_MINTS[upper]) return QUICK_SOLANA_MINTS[upper];

  try {
    const cg = createCoinGeckoClient(env);
    const res = await cg.onchain.search.pools.get({
      query: clean,
      network: 'solana',
      include: 'base_token',
    });
    const incMap = new Map<string, { address?: string }>();
    for (const inc of res.included ?? []) {
      if (inc.id && inc.attributes) {
        incMap.set(inc.id, inc.attributes as { address?: string });
      }
    }
    const firstPool = res.data?.[0];
    const baseId = firstPool?.relationships?.base_token?.data?.id;
    const addr = baseId ? incMap.get(baseId)?.address : undefined;
    if (addr && isValidSolanaAddress(addr)) return addr;
    if (baseId) {
      const idx = baseId.indexOf('_');
      const fallback = idx >= 0 ? baseId.slice(idx + 1) : baseId;
      if (isValidSolanaAddress(fallback)) return fallback;
    }
  } catch {
    // Non-fatal
  }
  return null;
}

async function insertAndBroadcastBotMessage(
  env: Env,
  params: {
    roomId: string;
    bot: Pick<BotRow, 'id' | 'handle' | 'display_name'>;
    body: string;
    topicId?: string | null;
    metadata?: Record<string, unknown>;
    buttons?: InlineButtonRow[];
  },
) {
  const supabase = createSupabaseAdmin(env);
  const fullMetadata: Record<string, unknown> = {
    ...(params.metadata ?? {}),
    bot: {
      id: params.bot.id,
      handle: params.bot.handle,
      displayName: params.bot.display_name,
    },
  };
  if (params.buttons && params.buttons.length > 0) {
    fullMetadata.buttons = params.buttons;
  }

  const insertRow: Record<string, unknown> = {
    room_id: params.roomId,
    sender_wallet: null,
    bot_id: params.bot.id,
    kind: 'bot',
    body: params.body,
    metadata: fullMetadata,
    encryption_version: null,
  };
  if (params.topicId) {
    insertRow.topic_id = params.topicId;
  }

  const { data: inserted, error } = await supabase
    .from('messages')
    .insert(insertRow)
    .select('*')
    .single();

  if (error || !inserted) return null;

  await supabase
    .from('rooms')
    .update({ updated_at: new Date().toISOString() })
    .eq('id', params.roomId);

  const messageDto = {
    id: inserted.id,
    roomId: inserted.room_id,
    senderWallet: null,
    senderSkrDomain: `@${params.bot.handle}`,
    senderHasSgt: false,
    senderDisplayName: params.bot.display_name,
    botId: params.bot.id,
    replyToId: null,
    topicId: (inserted.topic_id as string | null) ?? null,
    kind: 'bot',
    body: inserted.body,
    metadata: inserted.metadata ?? fullMetadata,
    reactions: {},
    isPinned: false,
    editedAt: null,
    forwardedFrom: null,
    encryptionVersion: null,
    createdAt: inserted.created_at,
  };

  await broadcastRealtime(env, `room:${params.roomId}`, 'message:new', { message: messageDto });
  return messageDto;
}

async function dispatchSignedWebhook(
  env: Env,
  bot: BotRow,
  roomId: string,
  payload: Record<string, unknown>,
): Promise<boolean> {
  if (!bot.webhook_url) return false;
  const checked = validateBotWebhookUrl(bot.webhook_url);
  if (!checked.ok || !checked.url) return false;

  const bodyStr = JSON.stringify(payload);
  const sig = bot.webhook_secret
    ? await signWebhookPayload(bot.webhook_secret, bodyStr)
    : '';

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3_000);
  try {
    const res = await fetch(checked.url, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'content-type': 'application/json',
        'x-vyrona-bot-signature': sig,
        'x-vyrona-bot-handle': bot.handle,
      },
      body: bodyStr,
    });
    if (!res.ok) return false;
    const json = (await res.json().catch(() => null)) as {
      replyText?: string;
      buttons?: unknown;
    } | null;

    if (json?.replyText && typeof json.replyText === 'string' && json.replyText.trim()) {
      const btnCheck = validateInlineButtons(json.buttons);
      await insertAndBroadcastBotMessage(env, {
        roomId,
        bot,
        body: json.replyText.trim().slice(0, 2000),
        buttons: btnCheck.ok ? btnCheck.rows : [],
      });
      return true;
    }
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function runBuiltinIntelCommand(
  env: Env,
  bot: BotRow,
  params: {
    roomId: string;
    senderWallet: string;
    command: string;
    args: string;
    rawTokens: string[];
    topicId?: string | null;
    allRoomBots: BotRow[];
  },
): Promise<void> {
  const { roomId, senderWallet, command, args, rawTokens, topicId, allRoomBots } = params;

  if (command === '/help') {
    const lines = ['Active Vyrona bot commands in this chat:'];
    for (const b of allRoomBots) {
      lines.push(`\n@${b.handle} — ${b.display_name}`);
      const cmds = Array.isArray(b.commands) ? b.commands : [];
      for (const c of cmds) {
        lines.push(`${c.command} — ${c.description}`);
      }
    }
    await insertAndBroadcastBotMessage(env, {
      roomId,
      bot,
      topicId,
      body: lines.join('\n'),
      buttons: [
        [
          { label: 'Live SKR Price', action: 'callback', data: 'run_cmd:/price SKR' },
          { label: 'Live RWA Gold', action: 'callback', data: 'run_cmd:/rwa gold' },
        ],
        [
          {
            label: 'Open SKR Intel',
            action: 'open_token',
            data: `solana_token:${QUICK_SOLANA_MINTS.SKR}`,
          },
        ],
      ],
    });
    return;
  }

  if (command === '/price' || command === '/chart') {
    const query = rawTokens[0] || 'SKR';
    const mint = await resolveSolanaTokenAddress(env, query);
    if (!mint) {
      await insertAndBroadcastBotMessage(env, {
        roomId,
        bot,
        topicId,
        body: `Could not find a Solana token matching "${query}". Try a ticker like /price SKR, /price JUP, or a Solana mint address.`,
      });
      return;
    }

    const card = await buildUnfurledTokenCard(env, { assetType: 'solana_token', id: mint });
    if (!card) {
      await insertAndBroadcastBotMessage(env, {
        roomId,
        bot,
        topicId,
        body: `No live CoinGecko market data returned for ${mint} (or token filtered for safety).`,
      });
      return;
    }

    const priceStr = card.priceUsd !== null ? `$${card.priceUsd.toFixed(card.priceUsd < 1 ? 6 : 2)}` : 'Unpriced';
    const chgStr =
      card.change24hPct !== null
        ? `${card.change24hPct >= 0 ? '+' : ''}${card.change24hPct.toFixed(2)}% (24h)`
        : '24h N/A';

    await insertAndBroadcastBotMessage(env, {
      roomId,
      bot,
      topicId,
      body:
        command === '/chart'
          ? `${card.name} ($${card.symbol}) 7-day chart · ${priceStr} · ${chgStr}`
          : `${card.name} ($${card.symbol}) · ${priceStr} · ${chgStr}`,
      metadata: { tokenCard: card },
      buttons: [
        [
          { label: 'Refresh Price', action: 'callback', data: `refresh_price:${mint}` },
          {
            label: command === '/chart' ? 'Open Full Chart' : 'Open Token Intel',
            action: 'open_token',
            data: `solana_token:${mint}`,
          },
        ],
        [
          {
            label: 'Set Alert',
            action: 'open_token',
            data: `solana_token:${mint}`,
          },
        ],
      ],
    });
    return;
  }

  if (command === '/holders') {
    const query = rawTokens[0] || 'SKR';
    const mint = await resolveSolanaTokenAddress(env, query);
    if (!mint) {
      await insertAndBroadcastBotMessage(env, {
        roomId,
        bot,
        topicId,
        body: `Could not resolve Solana token "${query}". Try /holders BONK or pass a mint address.`,
      });
      return;
    }

    try {
      const intel = await fetchSolanaTokenIntel(env, mint);
      const b = intel.holderBuckets;
      const fmt = (v: number | null | undefined) => (v !== null && v !== undefined ? `${v.toFixed(1)}%` : 'N/A');
      const authLine = intel.isRwa
        ? 'Authority Check: Regulated RWA issuer (mint/freeze exempt)'
        : `Mint Authority: ${intel.mintAuthorityActive ? 'ACTIVE' : 'Revoked'} · Freeze Authority: ${intel.freezeAuthorityActive ? 'ACTIVE' : 'Revoked'}`;

      const text = [
        `${intel.name} ($${intel.symbol}) Holder Distribution (Solana):`,
        `Top 10: ${fmt(b?.top_10)} · 11–20: ${fmt(b?.['11_20'])} · 21–40: ${fmt(b?.['21_40'])} · Rest: ${fmt(b?.rest)}`,
        authLine,
        `Risk Tier: ${intel.heuristic.label} (Vyrona heuristic — not a CoinGecko rating)`,
      ].join('\n');

      await insertAndBroadcastBotMessage(env, {
        roomId,
        bot,
        topicId,
        body: text,
        metadata: { tokenCard: intel },
        buttons: [
          [
            { label: 'Open Token Intel', action: 'open_token', data: `solana_token:${mint}` },
            { label: 'Refresh Price', action: 'callback', data: `refresh_price:${mint}` },
          ],
        ],
      });
    } catch {
      await insertAndBroadcastBotMessage(env, {
        roomId,
        bot,
        topicId,
        body: `Could not fetch holder distribution for ${query}.`,
      });
    }
    return;
  }

  if (command === '/rwa') {
    const q = args.trim().toLowerCase();
    try {
      const cg = createCoinGeckoClient(env);
      const markets = await cg.rwas.getMarkets({
        per_page: 50,
        order: 'market_cap_desc',
        sparkline: false,
      });
      const match =
        (markets ?? []).find(
          (r) =>
            !q ||
            r.name.toLowerCase().includes(q) ||
            r.symbol.toLowerCase().includes(q) ||
            r.id.toLowerCase().includes(q),
        ) ?? markets?.[0];

      if (!match) {
        await insertAndBroadcastBotMessage(env, {
          roomId,
          bot,
          topicId,
          body: `No CoinGecko RWA market matched "${args}".`,
        });
        return;
      }

      const card = await buildUnfurledTokenCard(env, { assetType: 'rwa', id: match.id });
      if (!card) {
        await insertAndBroadcastBotMessage(env, {
          roomId,
          bot,
          topicId,
          body: `Could not load RWA details for ${match.name}.`,
        });
        return;
      }

      const priceStr = card.priceUsd !== null ? `$${card.priceUsd.toFixed(2)}` : 'Unpriced';
      await insertAndBroadcastBotMessage(env, {
        roomId,
        bot,
        topicId,
        body: `RWA Market: ${card.name} ($${card.symbol}) · ${priceStr}`,
        metadata: { tokenCard: card },
        buttons: [[{ label: 'Open RWA Intel', action: 'open_token', data: `rwa:${card.id}` }]],
      });
    } catch {
      await insertAndBroadcastBotMessage(env, {
        roomId,
        bot,
        topicId,
        body: 'RWA market lookup failed temporarily. Try again in a moment.',
      });
    }
    return;
  }

  if (command === '/alert') {
    const tokenQuery = rawTokens[0];
    const targetPrice = Number(rawTokens[1]);
    if (!tokenQuery || !Number.isFinite(targetPrice) || targetPrice <= 0) {
      await insertAndBroadcastBotMessage(env, {
        roomId,
        bot,
        topicId,
        body: 'Usage: /alert <symbol_or_CA> <target_price_usd> (example: /alert SKR 0.05)',
      });
      return;
    }

    const mint = await resolveSolanaTokenAddress(env, tokenQuery);
    if (!mint) {
      await insertAndBroadcastBotMessage(env, {
        roomId,
        bot,
        topicId,
        body: `Could not resolve Solana token "${tokenQuery}" for alert.`,
      });
      return;
    }

    try {
      const intel = await fetchSolanaTokenIntel(env, mint);
      const condition =
        intel.priceUsd !== null && targetPrice < intel.priceUsd ? 'price_below' : 'price_above';
      const supabase = createSupabaseAdmin(env);
      const { error } = await supabase.from('price_alerts').insert({
        wallet_address: senderWallet,
        room_id: roomId,
        asset_type: 'solana_token',
        token_address: mint,
        pool_address: intel.poolAddress,
        coingecko_id: intel.coingeckoCoinId,
        symbol: intel.symbol.toUpperCase(),
        condition,
        threshold_value: targetPrice,
        baseline_value: intel.liquidityUsd,
        is_active: true,
      });

      if (error) {
        await insertAndBroadcastBotMessage(env, {
          roomId,
          bot,
          topicId,
          body: `Could not save price alert: ${error.message}`,
        });
        return;
      }

      await insertAndBroadcastBotMessage(env, {
        roomId,
        bot,
        topicId,
        body: `Price alert created for $${intel.symbol.toUpperCase()}: notify when ${condition === 'price_above' ? 'above' : 'below'} $${targetPrice}.`,
        buttons: [[{ label: 'View Token', action: 'open_token', data: `solana_token:${mint}` }]],
      });
    } catch {
      await insertAndBroadcastBotMessage(env, {
        roomId,
        bot,
        topicId,
        body: `Failed to set alert for ${tokenQuery}.`,
      });
    }
    return;
  }

  if (command === '/poll') {
    const parts = args
      .split('|')
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length < 3) {
      await insertAndBroadcastBotMessage(env, {
        roomId,
        bot,
        topicId,
        body: 'Usage: /poll Question? | Option 1 | Option 2 [| Option 3...]',
      });
      return;
    }
    const question = parts[0];
    const options = parts.slice(1, 7);
    const validated = validatePollInput({ question, kind: 'poll', options });
    if (!validated.ok) {
      await insertAndBroadcastBotMessage(env, {
        roomId,
        bot,
        topicId,
        body: validated.message,
      });
      return;
    }

    const supabase = createSupabaseAdmin(env);
    const msgIns: Record<string, unknown> = {
      room_id: roomId,
      sender_wallet: senderWallet,
      bot_id: bot.id,
      kind: 'poll',
      body: validated.question,
      metadata: {},
      encryption_version: null,
    };
    if (topicId) msgIns.topic_id = topicId;

    const { data: msgRow } = await supabase.from('messages').insert(msgIns).select('*').single();
    if (!msgRow) return;

    const { data: pollRow } = await supabase
      .from('polls')
      .insert({
        room_id: roomId,
        message_id: msgRow.id,
        creator_wallet: senderWallet,
        question: validated.question,
        kind: 'poll',
        options: validated.options,
        is_anonymous: false,
      })
      .select('*')
      .single();

    if (!pollRow) return;

    const pollState = buildPollState({
      poll: {
        id: pollRow.id as string,
        room_id: pollRow.room_id as string,
        message_id: pollRow.message_id as string | null,
        creator_wallet: pollRow.creator_wallet as string,
        question: pollRow.question as string,
        kind: 'poll',
        options: validated.options,
        correct_option_index: null,
        explanation: null,
        is_anonymous: false,
        closes_at: null,
        created_at: pollRow.created_at as string,
      },
      votes: [],
      viewerWallet: senderWallet,
    });

    await supabase
      .from('messages')
      .update({ metadata: { pollId: pollRow.id, poll: pollState } })
      .eq('id', msgRow.id);

    await broadcastRealtime(env, `room:${roomId}`, 'message:new', {
      message: {
        id: msgRow.id,
        roomId,
        senderWallet,
        kind: 'poll',
        body: validated.question,
        metadata: { pollId: pollRow.id, poll: pollState },
        reactions: {},
        isPinned: false,
        createdAt: msgRow.created_at,
      },
    });
  }
}

export async function dispatchRoomSlashCommand(
  env: Env,
  params: {
    roomId: string;
    messageId: string;
    senderWallet: string;
    text: string;
    topicId?: string | null;
  },
): Promise<void> {
  const parsed = parseSlashCommand(params.text);
  if (!parsed) return;

  const supabase = createSupabaseAdmin(env);
  const [rbRes, builtinRes] = await Promise.all([
    supabase.from('room_bots').select('bot_id').eq('room_id', params.roomId),
    supabase
      .from('bots')
      .select('*')
      .eq('is_builtin', true)
      .eq('handle', 'vyronaintelbot')
      .maybeSingle(),
  ]);

  const botIds = (rbRes.data ?? []).map((r) => r.bot_id as string);
  let roomBots: BotRow[] = [];
  if (botIds.length > 0) {
    const botsRes = await supabase.from('bots').select('*').in('id', botIds);
    if (!botsRes.error && botsRes.data) {
      roomBots = botsRes.data as BotRow[];
    }
  }

  // Built-in @vyronaintelbot is globally active across every channel, group, and DM
  const globalBuiltin = (builtinRes.data as BotRow | null) ?? null;
  let builtin = roomBots.find((b) => b.is_builtin && b.handle === 'vyronaintelbot') ?? globalBuiltin;
  if (builtin && !roomBots.some((b) => b.id === builtin!.id)) {
    roomBots = [builtin, ...roomBots];
  }

  const builtinCmds = new Set(['/price', '/chart', '/holders', '/rwa', '/alert', '/poll', '/help']);
  if (builtin && builtinCmds.has(parsed.command)) {
    await runBuiltinIntelCommand(env, builtin, {
      roomId: params.roomId,
      senderWallet: params.senderWallet,
      command: parsed.command,
      args: parsed.args,
      rawTokens: parsed.rawTokens,
      topicId: params.topicId,
      allRoomBots: roomBots,
    });
  }

  // Outbound signed webhooks for custom third-party bots installed in this room
  const customBots = roomBots.filter((b) => !b.is_builtin && b.webhook_url);
  await Promise.allSettled(
    customBots.map(async (b) => {
      const cmds = Array.isArray(b.commands) ? b.commands : [];
      const matchesCmd =
        cmds.length === 0 || cmds.some((c) => c.command.toLowerCase() === parsed.command);
      if (!matchesCmd) return;
      await dispatchSignedWebhook(env, b, params.roomId, {
        event: 'command',
        roomId: params.roomId,
        messageId: params.messageId,
        senderWallet: params.senderWallet,
        command: parsed.command,
        args: parsed.args,
        ts: new Date().toISOString(),
      });
    }),
  );
}

export const botRoutes = new Hono<{ Bindings: Env; Variables: AppVariables }>();

// List built-in bots + caller's own developer bots
botRoutes.get('/api/bots', optionalAuth, async (c) => {
  const auth = c.get('auth');
  try {
    const supabase = createSupabaseAdmin(c.env);
    let query = supabase
      .from('bots')
      .select('id, handle, display_name, description, avatar_url, owner_wallet, webhook_url, commands, is_builtin, created_at')
      .order('is_builtin', { ascending: false })
      .order('created_at', { ascending: false });

    if (auth) {
      query = query.or(`is_builtin.eq.true,owner_wallet.eq.${auth.walletAddress}`);
    } else {
      query = query.eq('is_builtin', true);
    }

    const { data, error } = await query;
    if (error) {
      if (isMissingBotSchema(error)) {
        return c.json({
          bots: [
            {
              id: 'builtin-vyronaintelbot',
              handle: 'vyronaintelbot',
              displayName: 'Vyrona Intel Bot',
              description: 'Built-in CoinGecko Analyst & Solana market intelligence bot.',
              avatarUrl: null,
              ownerWallet: null,
              hasWebhook: false,
              webhookUrl: null,
              commands: BUILTIN_INTEL_BOT_COMMANDS,
              isBuiltin: true,
              createdAt: new Date().toISOString(),
            },
          ],
          migrated: false,
        });
      }
      return c.json({ error: { code: 'DB_ERROR', message: error.message } }, 500);
    }

    return c.json({
      bots: ((data ?? []) as BotRow[]).map(formatBotPublic),
      migrated: true,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to load bots';
    return c.json({ error: { code: 'INTERNAL_ERROR', message } }, 500);
  }
});

// Create a custom developer bot (returns one-time botToken & webhookSecret)
botRoutes.post('/api/bots', requireAuth, async (c) => {
  const auth = c.get('auth')!;
  try {
    const body = (await c.req.json()) as {
      handle?: string;
      displayName?: string;
      description?: string;
      webhookUrl?: string | null;
      commands?: BotCommandSpec[];
    };

    const handleCheck = validateBotHandle(body.handle);
    if (!handleCheck.ok) {
      return c.json({ error: { code: 'INVALID_HANDLE', message: handleCheck.message } }, 400);
    }

    const displayName = (body.displayName ?? '').trim();
    if (displayName.length < 2 || displayName.length > 48) {
      return c.json(
        { error: { code: 'INVALID_NAME', message: 'Bot display name must be 2–48 characters.' } },
        400,
      );
    }

    const hookCheck = validateBotWebhookUrl(body.webhookUrl);
    if (!hookCheck.ok) {
      return c.json({ error: { code: 'INVALID_WEBHOOK', message: hookCheck.message } }, 400);
    }

    const commands = sanitizeBotCommands(body.commands);
    const botToken = generateBotToken();
    const tokenHash = await hashBotToken(botToken);
    const webhookSecret = generateRandomHex(24);

    const supabase = createSupabaseAdmin(c.env);
    const { data: inserted, error } = await supabase
      .from('bots')
      .insert({
        handle: handleCheck.handle,
        display_name: displayName,
        description: body.description?.trim().slice(0, 240) || null,
        owner_wallet: auth.walletAddress,
        token_hash: tokenHash,
        webhook_url: hookCheck.url,
        webhook_secret: webhookSecret,
        commands,
        is_builtin: false,
      })
      .select('id, handle, display_name, description, avatar_url, owner_wallet, webhook_url, commands, is_builtin, created_at')
      .single();

    if (error || !inserted) {
      const dup = error?.code === '23505';
      return c.json(
        {
          error: {
            code: dup ? 'HANDLE_TAKEN' : 'DB_ERROR',
            message: dup ? `Handle @${handleCheck.handle} is already taken.` : (error?.message ?? 'Could not create bot'),
          },
        },
        dup ? 409 : 500,
      );
    }

    return c.json(
      {
        bot: formatBotPublic(inserted as BotRow),
        botToken,
        webhookSecret,
      },
      201,
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to create bot';
    return c.json({ error: { code: 'INTERNAL_ERROR', message } }, 500);
  }
});

// Update custom bot or rotate API token
botRoutes.patch('/api/bots/:botId', requireAuth, async (c) => {
  const botId = c.req.param('botId');
  const auth = c.get('auth')!;

  try {
    const supabase = createSupabaseAdmin(c.env);
    const { data: existing } = await supabase
      .from('bots')
      .select('id, owner_wallet, is_builtin')
      .eq('id', botId)
      .maybeSingle();

    if (!existing) {
      return c.json({ error: { code: 'NOT_FOUND', message: 'Bot not found.' } }, 404);
    }
    if (existing.is_builtin || existing.owner_wallet !== auth.walletAddress) {
      return c.json({ error: { code: 'FORBIDDEN', message: 'You can only edit bots you own.' } }, 403);
    }

    const body = (await c.req.json()) as {
      displayName?: string;
      description?: string | null;
      webhookUrl?: string | null;
      commands?: BotCommandSpec[];
      rotateToken?: boolean;
    };

    const updates: Record<string, unknown> = {};
    if (body.displayName !== undefined) {
      const name = String(body.displayName).trim();
      if (name.length < 2 || name.length > 48) {
        return c.json({ error: { code: 'INVALID_NAME', message: 'Display name must be 2–48 chars.' } }, 400);
      }
      updates.display_name = name;
    }
    if (body.description !== undefined) {
      const desc = body.description === null ? null : String(body.description).trim().slice(0, 240);
      updates.description = desc || null;
    }
    if (body.webhookUrl !== undefined) {
      const hookCheck = validateBotWebhookUrl(body.webhookUrl);
      if (!hookCheck.ok) {
        return c.json({ error: { code: 'INVALID_WEBHOOK', message: hookCheck.message } }, 400);
      }
      updates.webhook_url = hookCheck.url;
    }
    if (body.commands !== undefined) {
      updates.commands = sanitizeBotCommands(body.commands);
    }

    let rotatedToken: string | null = null;
    if (body.rotateToken) {
      rotatedToken = generateBotToken();
      updates.token_hash = await hashBotToken(rotatedToken);
    }

    const { data: updated, error } = await supabase
      .from('bots')
      .update(updates)
      .eq('id', botId)
      .select('id, handle, display_name, description, avatar_url, owner_wallet, webhook_url, commands, is_builtin, created_at')
      .single();

    if (error || !updated) {
      return c.json({ error: { code: 'DB_ERROR', message: error?.message ?? 'Update failed' } }, 500);
    }

    return c.json({
      bot: formatBotPublic(updated as BotRow),
      ...(rotatedToken ? { botToken: rotatedToken } : {}),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to update bot';
    return c.json({ error: { code: 'INTERNAL_ERROR', message } }, 500);
  }
});

// Delete custom bot
botRoutes.delete('/api/bots/:botId', requireAuth, async (c) => {
  const botId = c.req.param('botId');
  const auth = c.get('auth')!;

  try {
    const supabase = createSupabaseAdmin(c.env);
    const { data: existing } = await supabase
      .from('bots')
      .select('id, owner_wallet, is_builtin')
      .eq('id', botId)
      .maybeSingle();

    if (!existing) {
      return c.json({ error: { code: 'NOT_FOUND', message: 'Bot not found.' } }, 404);
    }
    if (existing.is_builtin || existing.owner_wallet !== auth.walletAddress) {
      return c.json({ error: { code: 'FORBIDDEN', message: 'Only the bot owner can delete this bot.' } }, 403);
    }

    await supabase.from('bots').delete().eq('id', botId);
    return c.json({ deleted: true, botId });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to delete bot';
    return c.json({ error: { code: 'INTERNAL_ERROR', message } }, 500);
  }
});

// List bots installed in a room
botRoutes.get('/api/rooms/:roomId/bots', optionalAuth, async (c) => {
  const roomId = c.req.param('roomId');
  try {
    const supabase = createSupabaseAdmin(c.env);
    const rbRes = await supabase.from('room_bots').select('bot_id').eq('room_id', roomId);
    if (rbRes.error) {
      if (isMissingBotSchema(rbRes.error)) return c.json({ bots: [] });
      return c.json({ error: { code: 'DB_ERROR', message: rbRes.error.message } }, 500);
    }

    const ids = (rbRes.data ?? []).map((r) => r.bot_id as string);
    if (ids.length === 0) return c.json({ bots: [] });

    const { data: bots } = await supabase
      .from('bots')
      .select('id, handle, display_name, description, avatar_url, owner_wallet, webhook_url, commands, is_builtin, created_at')
      .in('id', ids);

    return c.json({ bots: ((bots ?? []) as BotRow[]).map(formatBotPublic) });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to load room bots';
    return c.json({ error: { code: 'INTERNAL_ERROR', message } }, 500);
  }
});

// Install a bot into a group/channel (owner/admin only)
botRoutes.post('/api/rooms/:roomId/bots/:botId', requireAuth, async (c) => {
  const roomId = c.req.param('roomId');
  const botId = c.req.param('botId');
  const auth = c.get('auth')!;

  try {
    const supabase = createSupabaseAdmin(c.env);
    const [{ data: room }, { data: member }, { data: bot }] = await Promise.all([
      supabase.from('rooms').select('id, kind, created_by').eq('id', roomId).maybeSingle(),
      supabase
        .from('room_members')
        .select('role')
        .eq('room_id', roomId)
        .eq('wallet_address', auth.walletAddress)
        .maybeSingle(),
      supabase.from('bots').select('id, owner_wallet, is_builtin').eq('id', botId).maybeSingle(),
    ]);

    if (!room || room.kind === 'dm') {
      return c.json({ error: { code: 'NOT_FOUND', message: 'Room not found.' } }, 404);
    }
    if (!bot) {
      return c.json({ error: { code: 'NOT_FOUND', message: 'Bot not found.' } }, 404);
    }

    const allowed = canUserEditRoom({
      roomKind: room.kind as 'channel' | 'group' | 'dm',
      createdBy: (room.created_by as string | null) ?? null,
      walletAddress: auth.walletAddress,
      memberRole: (member?.role as string | null) ?? null,
    });
    if (!allowed) {
      return c.json(
        { error: { code: 'FORBIDDEN', message: 'Only room owners or admins can manage bots.' } },
        403,
      );
    }

    if (!bot.is_builtin && bot.owner_wallet !== auth.walletAddress) {
      return c.json(
        { error: { code: 'FORBIDDEN', message: 'You can only install built-in bots or your own bots.' } },
        403,
      );
    }

    const { error } = await supabase.from('room_bots').upsert(
      { room_id: roomId, bot_id: botId, added_by: auth.walletAddress },
      { onConflict: 'room_id,bot_id' },
    );

    if (error) {
      return c.json({ error: { code: 'DB_ERROR', message: error.message } }, 500);
    }

    return c.json({ installed: true, roomId, botId }, 201);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to install bot';
    return c.json({ error: { code: 'INTERNAL_ERROR', message } }, 500);
  }
});

// Remove a bot from a group/channel (owner/admin only)
botRoutes.delete('/api/rooms/:roomId/bots/:botId', requireAuth, async (c) => {
  const roomId = c.req.param('roomId');
  const botId = c.req.param('botId');
  const auth = c.get('auth')!;

  try {
    const supabase = createSupabaseAdmin(c.env);
    const [{ data: room }, { data: member }] = await Promise.all([
      supabase.from('rooms').select('id, kind, created_by').eq('id', roomId).maybeSingle(),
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
      memberRole: (member?.role as string | null) ?? null,
    });
    if (!allowed) {
      return c.json(
        { error: { code: 'FORBIDDEN', message: 'Only room owners or admins can remove bots.' } },
        403,
      );
    }

    await supabase.from('room_bots').delete().eq('room_id', roomId).eq('bot_id', botId);
    return c.json({ removed: true, roomId, botId });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to remove bot';
    return c.json({ error: { code: 'INTERNAL_ERROR', message } }, 500);
  }
});

// Interactive inline button callback handler
botRoutes.post('/api/bots/callback', requireAuth, async (c) => {
  const auth = c.get('auth')!;
  try {
    const body = (await c.req.json()) as {
      roomId?: string;
      messageId?: string;
      botId?: string;
      callbackData?: string;
    };

    const roomId = body.roomId?.trim() ?? '';
    const messageId = body.messageId?.trim() ?? '';
    const botId = body.botId?.trim() ?? '';
    const callbackData = body.callbackData?.trim() ?? '';

    if (!roomId || !messageId || !botId || !callbackData) {
      return c.json(
        { error: { code: 'INVALID_CALLBACK', message: 'roomId, messageId, botId, and callbackData are required.' } },
        400,
      );
    }

    const supabase = createSupabaseAdmin(c.env);
    const [{ data: bot }, { data: msg }] = await Promise.all([
      supabase.from('bots').select('*').eq('id', botId).maybeSingle(),
      supabase
        .from('messages')
        .select('*')
        .eq('id', messageId)
        .eq('room_id', roomId)
        .is('deleted_at', null)
        .maybeSingle(),
    ]);

    if (!bot || !msg) {
      return c.json({ error: { code: 'NOT_FOUND', message: 'Bot or message not found.' } }, 404);
    }

    const botRow = bot as BotRow;

    if (botRow.is_builtin && botRow.handle === 'vyronaintelbot') {
      if (callbackData.startsWith('refresh_price:')) {
        const mint = callbackData.slice('refresh_price:'.length).trim();
        if (!isValidSolanaAddress(mint)) {
          return c.json({ error: { code: 'INVALID_MINT', message: 'Invalid Solana mint.' } }, 400);
        }
        const freshCard = await buildUnfurledTokenCard(c.env, { assetType: 'solana_token', id: mint });
        if (!freshCard) {
          return c.json({ error: { code: 'COINGECKO_ERROR', message: 'Could not refresh token price.' } }, 502);
        }
        const priceStr =
          freshCard.priceUsd !== null
            ? `$${freshCard.priceUsd.toFixed(freshCard.priceUsd < 1 ? 6 : 2)}`
            : 'Unpriced';
        const chgStr =
          freshCard.change24hPct !== null
            ? `${freshCard.change24hPct >= 0 ? '+' : ''}${freshCard.change24hPct.toFixed(2)}% (24h)`
            : '24h N/A';

        const nextBody = `${freshCard.name} ($${freshCard.symbol}) · ${priceStr} · ${chgStr}`;
        const nextMetadata = {
          ...((msg.metadata ?? {}) as Record<string, unknown>),
          tokenCard: freshCard,
        };
        const nowIso = new Date().toISOString();

        await supabase
          .from('messages')
          .update({ body: nextBody, metadata: nextMetadata, edited_at: nowIso })
          .eq('id', messageId);

        await broadcastRealtime(c.env, `room:${roomId}`, 'message:edit', {
          roomId,
          messageId,
          body: nextBody,
          editedAt: nowIso,
        });

        return c.json({ ok: true, refreshed: true, priceUsd: freshCard.priceUsd });
      }

      if (callbackData.startsWith('run_cmd:')) {
        const cmdText = callbackData.slice('run_cmd:'.length).trim();
        await dispatchRoomSlashCommand(c.env, {
          roomId,
          messageId,
          senderWallet: auth.walletAddress,
          text: cmdText,
        });
        return c.json({ ok: true, executed: cmdText });
      }

      return c.json({ ok: true });
    }

    // Custom third-party bot callback -> signed HTTPS webhook
    if (botRow.webhook_url) {
      const delivered = await dispatchSignedWebhook(c.env, botRow, roomId, {
        event: 'callback',
        roomId,
        messageId,
        senderWallet: auth.walletAddress,
        callbackData,
        ts: new Date().toISOString(),
      });
      return c.json({ ok: true, webhookDelivered: delivered });
    }

    return c.json({ ok: true, webhookDelivered: false });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Callback execution failed';
    return c.json({ error: { code: 'INTERNAL_ERROR', message } }, 500);
  }
});

// Third-Party Developer Bot API: authenticated strictly via Bot Bearer token
botRoutes.post('/api/bot-api/sendMessage', async (c) => {
  const authHeader = c.req.header('authorization') ?? '';
  if (!authHeader.startsWith('Bearer ')) {
    return c.json(
      { error: { code: 'UNAUTHORIZED', message: 'Authorization: Bearer <bot_token> required.' } },
      401,
    );
  }

  const rawToken = authHeader.slice('Bearer '.length).trim();
  if (!rawToken || rawToken.length < 16) {
    return c.json({ error: { code: 'UNAUTHORIZED', message: 'Invalid bot token.' } }, 401);
  }

  try {
    const tokenHash = await hashBotToken(rawToken);
    const supabase = createSupabaseAdmin(c.env);
    const botRes = await supabase
      .from('bots')
      .select('id, handle, display_name, is_builtin')
      .eq('token_hash', tokenHash)
      .maybeSingle();

    if (botRes.error) {
      if (isMissingBotSchema(botRes.error)) {
        return c.json({ error: { code: 'UNAUTHORIZED', message: 'Invalid bot token.' } }, 401);
      }
      return c.json({ error: { code: 'DB_ERROR', message: botRes.error.message } }, 500);
    }

    if (!botRes.data) {
      return c.json({ error: { code: 'UNAUTHORIZED', message: 'Invalid or revoked bot token.' } }, 401);
    }

    const bot = botRes.data as Pick<BotRow, 'id' | 'handle' | 'display_name'>;
    const body = (await c.req.json()) as {
      roomId?: string;
      body?: string;
      buttons?: unknown;
    };

    const roomId = body.roomId?.trim() ?? '';
    const text = body.body?.trim() ?? '';
    if (!roomId) {
      return c.json({ error: { code: 'INVALID_ROOM', message: 'roomId is required.' } }, 400);
    }
    if (text.length < 1 || text.length > 2000) {
      return c.json({ error: { code: 'INVALID_BODY', message: 'body must be 1–2000 characters.' } }, 400);
    }

    const btnCheck = validateInlineButtons(body.buttons);
    if (!btnCheck.ok) {
      return c.json({ error: { code: 'INVALID_BUTTONS', message: btnCheck.message } }, 400);
    }

    // Verify bot is explicitly installed in this room
    const { data: installed } = await supabase
      .from('room_bots')
      .select('room_id')
      .eq('room_id', roomId)
      .eq('bot_id', bot.id)
      .maybeSingle();

    if (!installed) {
      return c.json(
        { error: { code: 'FORBIDDEN', message: 'Bot is not installed in the specified roomId.' } },
        403,
      );
    }

    const sent = await insertAndBroadcastBotMessage(c.env, {
      roomId,
      bot,
      body: text,
      buttons: btnCheck.rows,
    });

    if (!sent) {
      return c.json({ error: { code: 'DB_ERROR', message: 'Could not deliver bot message.' } }, 500);
    }

    return c.json({ ok: true, messageId: sent.id }, 201);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Bot API sendMessage failed';
    return c.json({ error: { code: 'INTERNAL_ERROR', message } }, 500);
  }
});
