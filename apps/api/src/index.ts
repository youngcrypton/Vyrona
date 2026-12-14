import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { runLiveChannelSeeder } from './jobs/seeder';
import { runMarketTick } from './jobs/tick';
import { alertRoutes } from './routes/alerts';
import { alphaCallRoutes } from './routes/alphaCalls';
import { authRoutes } from './routes/auth';
import { botRoutes } from './routes/bots';
import { cgRoutes } from './routes/cg';
import { mediaRoutes } from './routes/media';
import { moderationRoutes } from './routes/moderation';
import { pollRoutes } from './routes/polls';
import { roomRoutes } from './routes/rooms';
import { tipRoutes } from './routes/tips';
import type { AppVariables, Env } from './types';

const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();

app.use(
  '*',
  cors({
    origin: '*',
    allowMethods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization', 'x-internal-secret'],
  }),
);

app.get('/health', (c) => {
  return c.json({
    ok: true,
    service: 'vyrona-api',
    cluster: 'solana:mainnet',
    siwsDomain: c.env.SIWS_DOMAIN,
    ts: new Date().toISOString(),
  });
});

app.post('/api/internal/tick', async (c) => {
  const secret = c.req.header('x-internal-secret');
  if (!c.env.INTERNAL_TICK_SECRET || !secret || secret !== c.env.INTERNAL_TICK_SECRET) {
    return c.json(
      { error: { code: 'UNAUTHORIZED', message: 'Valid x-internal-secret header required.' } },
      401,
    );
  }

  try {
    const summary = await runMarketTick(c.env);
    return c.json(summary);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Market tick failed';
    return c.json({ error: { code: 'TICK_ERROR', message } }, 500);
  }
});

app.post('/api/internal/seed', async (c) => {
  const secret = c.req.header('x-internal-secret');
  if (!c.env.INTERNAL_TICK_SECRET || !secret || secret !== c.env.INTERNAL_TICK_SECRET) {
    return c.json(
      { error: { code: 'UNAUTHORIZED', message: 'Valid x-internal-secret header required.' } },
      401,
    );
  }

  try {
    const summary = await runLiveChannelSeeder(c.env);
    return c.json(summary);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Channel seeding failed';
    return c.json({ error: { code: 'SEED_ERROR', message } }, 500);
  }
});

app.route('/', cgRoutes);
app.route('/', authRoutes);
app.route('/', roomRoutes);
app.route('/', pollRoutes);
app.route('/', botRoutes);
app.route('/', mediaRoutes);
app.route('/', moderationRoutes);
app.route('/', alphaCallRoutes);
app.route('/', tipRoutes);
app.route('/', alertRoutes);

export default {
  fetch: app.fetch,
  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(
      runMarketTick(env).catch((err) => {
        console.error('[vyrona-api] scheduled tick error:', err);
      }),
    );
  },
};
