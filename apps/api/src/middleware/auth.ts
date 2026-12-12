import type { MiddlewareHandler } from 'hono';
import { verifyVyronaJwt } from '../lib/jwt';
import type { AppVariables, Env } from '../types';

function extractBearerToken(headerValue: string | undefined): string | null {
  if (!headerValue) return null;
  const match = /^Bearer\s+(.+)$/i.exec(headerValue.trim());
  return match ? match[1].trim() : null;
}

export const optionalAuth: MiddlewareHandler<{ Bindings: Env; Variables: AppVariables }> = async (
  c,
  next,
) => {
  const token = extractBearerToken(c.req.header('authorization'));
  if (!token || !c.env.SUPABASE_JWT_SECRET) {
    c.set('auth', null);
    return next();
  }

  const payload = await verifyVyronaJwt(token, c.env.SUPABASE_JWT_SECRET);
  if (!payload) {
    c.set('auth', null);
    return next();
  }

  c.set('auth', {
    walletAddress: payload.sub,
    hasSgt: payload.has_sgt,
  });
  return next();
};

export const requireAuth: MiddlewareHandler<{ Bindings: Env; Variables: AppVariables }> = async (
  c,
  next,
) => {
  const token = extractBearerToken(c.req.header('authorization'));
  if (!token) {
    return c.json(
      { error: { code: 'UNAUTHORIZED', message: 'Bearer session token required.' } },
      401,
    );
  }

  const payload = await verifyVyronaJwt(token, c.env.SUPABASE_JWT_SECRET);
  if (!payload) {
    return c.json(
      { error: { code: 'UNAUTHORIZED', message: 'Invalid or expired session token.' } },
      401,
    );
  }

  c.set('auth', {
    walletAddress: payload.sub,
    hasSgt: payload.has_sgt,
  });
  return next();
};
