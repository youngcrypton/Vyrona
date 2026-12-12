export interface VyronaJwtPayload {
  sub: string;
  role: 'authenticated';
  aud: 'authenticated';
  has_sgt: boolean;
  iat: number;
  exp: number;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function base64UrlEncodeBytes(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlEncodeString(str: string): string {
  return base64UrlEncodeBytes(encoder.encode(str));
}

function base64UrlDecodeBytes(input: string): Uint8Array {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (input.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );
}

export async function signVyronaJwt(
  params: { walletAddress: string; hasSgt: boolean; ttlSeconds?: number },
  secret: string,
): Promise<string> {
  if (!secret) throw new Error('SUPABASE_JWT_SECRET is not configured.');
  const now = Math.floor(Date.now() / 1000);
  const ttl = params.ttlSeconds ?? 60 * 60 * 24 * 7; // 7 days

  const header = base64UrlEncodeString(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payloadObj: VyronaJwtPayload = {
    sub: params.walletAddress,
    role: 'authenticated',
    aud: 'authenticated',
    has_sgt: params.hasSgt,
    iat: now,
    exp: now + ttl,
  };
  const payload = base64UrlEncodeString(JSON.stringify(payloadObj));
  const signingInput = `${header}.${payload}`;

  const key = await importHmacKey(secret);
  const sigBuffer = await crypto.subtle.sign('HMAC', key, encoder.encode(signingInput));
  const signature = base64UrlEncodeBytes(new Uint8Array(sigBuffer));

  return `${signingInput}.${signature}`;
}

export async function verifyVyronaJwt(token: string, secret: string): Promise<VyronaJwtPayload | null> {
  if (!token || !secret) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const [headerB64, payloadB64, sigB64] = parts;
  try {
    const key = await importHmacKey(secret);
    const sigBytes = base64UrlDecodeBytes(sigB64);
    const valid = await crypto.subtle.verify(
      'HMAC',
      key,
      sigBytes,
      encoder.encode(`${headerB64}.${payloadB64}`),
    );
    if (!valid) return null;

    const payloadJson = decoder.decode(base64UrlDecodeBytes(payloadB64));
    const parsed = JSON.parse(payloadJson) as Partial<VyronaJwtPayload>;
    if (
      typeof parsed.sub !== 'string' ||
      !parsed.sub ||
      typeof parsed.exp !== 'number' ||
      parsed.exp <= Math.floor(Date.now() / 1000)
    ) {
      return null;
    }

    return {
      sub: parsed.sub,
      role: 'authenticated',
      aud: 'authenticated',
      has_sgt: Boolean(parsed.has_sgt),
      iat: typeof parsed.iat === 'number' ? parsed.iat : 0,
      exp: parsed.exp,
    };
  } catch {
    return null;
  }
}
