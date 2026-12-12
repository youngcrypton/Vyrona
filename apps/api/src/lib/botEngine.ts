export interface BotCommandSpec {
  command: string;
  description: string;
}

export interface InlineBotButton {
  label: string;
  action: 'callback' | 'open_token' | 'open_url';
  data: string;
}

export type InlineButtonRow = InlineBotButton[];

const BOT_HANDLE_REGEX = /^[a-z0-9_]{3,24}$/;
const RESERVED_HANDLES = new Set([
  'admin',
  'vyrona',
  'system',
  'support',
  'help',
  'root',
  'api',
  'bot',
  'vyronaintelbot',
]);

export function validateBotHandle(
  raw: string | null | undefined,
): { ok: true; handle: string } | { ok: false; message: string } {
  const handle = (raw ?? '').trim().toLowerCase().replace(/^@+/, '');
  if (!BOT_HANDLE_REGEX.test(handle)) {
    return {
      ok: false,
      message: 'Bot handle must be 3–24 lowercase letters, numbers, or underscores.',
    };
  }
  if (RESERVED_HANDLES.has(handle)) {
    return { ok: false, message: 'This bot handle is reserved.' };
  }
  return { ok: true, handle };
}

function isPrivateOrLocalHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return true;
  }

  // IPv4 private / link-local / loopback ranges
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }

  // IPv6 loopback / unique local / link-local
  if (host.includes(':')) {
    if (host === '::1' || host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80')) {
      return true;
    }
  }

  return false;
}

export function validateBotWebhookUrl(
  raw: string | null | undefined,
): { ok: true; url: string | null } | { ok: false; message: string } {
  if (raw === null || raw === undefined) return { ok: true, url: null };
  const trimmed = String(raw).trim();
  if (!trimmed) return { ok: true, url: null };
  if (trimmed.length > 500) {
    return { ok: false, message: 'Webhook URL must be 500 characters or fewer.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, message: 'Webhook URL must be a valid HTTPS URL.' };
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, message: 'Webhook URL must use https:// (cleartext HTTP is forbidden).' };
  }
  if (isPrivateOrLocalHostname(parsed.hostname)) {
    return { ok: false, message: 'Webhook URL cannot target localhost or private network addresses.' };
  }
  return { ok: true, url: parsed.toString() };
}

export function generateRandomHex(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function generateBotToken(): string {
  return `vyr_bot_${generateRandomHex(24)}`;
}

export async function hashBotToken(token: string): Promise<string> {
  const bytes = new TextEncoder().encode(token);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function signWebhookPayload(secret: string, bodyString: string): Promise<string> {
  const keyData = new TextEncoder().encode(secret);
  const key = await crypto.subtle.importKey(
    'raw',
    keyData,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(bodyString));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function parseSlashCommand(
  text: string,
): { command: string; args: string; rawTokens: string[] } | null {
  const trimmed = text.trim();
  if (!trimmed.startsWith('/')) return null;
  const match = trimmed.match(/^(\/[a-zA-Z0-9_]{1,24})(?:@[a-zA-Z0-9_]{3,24})?(?:\s+([\s\S]*))?$/);
  if (!match) return null;
  const command = match[1].toLowerCase();
  const args = (match[2] ?? '').trim();
  const rawTokens = args ? args.split(/\s+/).filter(Boolean) : [];
  return { command, args, rawTokens };
}

export function sanitizeBotCommands(raw: unknown): BotCommandSpec[] {
  if (!Array.isArray(raw)) return [];
  const out: BotCommandSpec[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const rawCmd = typeof obj.command === 'string' ? obj.command.trim().toLowerCase() : '';
    const cmd = rawCmd.startsWith('/') ? rawCmd : rawCmd ? `/${rawCmd}` : '';
    if (!/^\/[a-z0-9_]{1,24}$/.test(cmd) || seen.has(cmd)) continue;
    seen.add(cmd);
    const desc =
      typeof obj.description === 'string' && obj.description.trim().length > 0
        ? obj.description.trim().slice(0, 120)
        : 'Run command';
    out.push({ command: cmd, description: desc });
    if (out.length >= 12) break;
  }
  return out;
}

export function validateInlineButtons(
  raw: unknown,
): { ok: true; rows: InlineButtonRow[] } | { ok: false; message: string } {
  if (raw === undefined || raw === null) return { ok: true, rows: [] };
  if (!Array.isArray(raw)) {
    return { ok: false, message: 'buttons must be an array of button rows.' };
  }
  if (raw.length > 3) {
    return { ok: false, message: 'At most 3 rows of inline buttons are allowed.' };
  }

  const rows: InlineButtonRow[] = [];
  for (const row of raw) {
    if (!Array.isArray(row)) {
      return { ok: false, message: 'Each button row must be an array.' };
    }
    if (row.length === 0) continue;
    if (row.length > 3) {
      return { ok: false, message: 'At most 3 buttons per row are allowed.' };
    }
    const cleanRow: InlineBotButton[] = [];
    for (const btn of row) {
      if (!btn || typeof btn !== 'object') {
        return { ok: false, message: 'Invalid button object.' };
      }
      const b = btn as Record<string, unknown>;
      const label = typeof b.label === 'string' ? b.label.trim() : '';
      const action = b.action;
      const data = typeof b.data === 'string' ? b.data.trim() : '';

      if (label.length < 1 || label.length > 32) {
        return { ok: false, message: 'Button label must be 1–32 characters.' };
      }
      if (action !== 'callback' && action !== 'open_token' && action !== 'open_url') {
        return { ok: false, message: 'Button action must be callback, open_token, or open_url.' };
      }
      if (data.length < 1 || data.length > 300) {
        return { ok: false, message: 'Button data must be 1–300 characters.' };
      }
      if (action === 'open_url') {
        const checked = validateBotWebhookUrl(data);
        if (!checked.ok || !checked.url) {
          return { ok: false, message: 'open_url buttons must use a valid public https:// URL.' };
        }
        cleanRow.push({ label, action, data: checked.url });
      } else {
        cleanRow.push({ label, action, data });
      }
    }
    if (cleanRow.length > 0) rows.push(cleanRow);
  }

  return { ok: true, rows };
}

export const BUILTIN_INTEL_BOT_COMMANDS: BotCommandSpec[] = [
  { command: '/price', description: 'Live Solana token price & safety card (/price SKR or CA)' },
  { command: '/chart', description: '7-day sparkline & market card (/chart JUP or CA)' },
  { command: '/holders', description: 'Solana holder buckets & authority check (/holders BONK)' },
  { command: '/rwa', description: 'Live RWA & xStocks market card (/rwa gold)' },
  { command: '/alert', description: 'Create price alert (/alert SKR 0.05)' },
  { command: '/poll', description: 'Create quick poll (/poll Question? | Opt 1 | Opt 2)' },
  { command: '/help', description: 'Show active bot commands in this chat' },
];
