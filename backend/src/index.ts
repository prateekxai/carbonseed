/**
 * Carbonseed API — Hono on Cloudflare Workers, Neon Postgres.
 *
 * Automated CO2 monitoring, reporting and compliance for Indian industry
 * (Scope 1 chimney sensing + Scope 2 electricity). The data simulation runs from a
 * cron trigger every minute (see wrangler.jsonc).
 */
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { db, HttpError } from './db';
import { simulateTick } from './simulation';
import type { AppEnv, Env } from './types';
import authRoutes from './routes/auth';
import factories from './routes/factories';
import devices from './routes/devices';
import { alerts, ingest } from './routes/data';
import { electricity, emissions, reports } from './routes/emissions';
import { admin, simulator } from './routes/admin';

const app = new Hono<AppEnv>({ strict: false });

/** Never write database credentials into the logs (driver errors include the connection string). */
const redact = (err: unknown) =>
  String((err as Error)?.stack || err).replace(/postgres(ql)?:\/\/[^\s'"]+/gi, 'postgresql://***');

app.use('*', async (c, next) => {
  const allowed = new Set(['http://localhost:3000', 'http://localhost:3001', c.env.FRONTEND_URL || '']);
  return cors({
    origin: (origin) => (allowed.has(origin) || /^https:\/\/([a-z0-9-]+\.)*carbonseed\.pages\.dev$/.test(origin) ? origin : null),
    allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Authorization', 'Content-Type'],
    credentials: true,
    maxAge: 86400,
  })(c, next);
});

app.get('/', (c) => c.json({ message: 'Carbonseed API', version: '3.0.0', status: 'operational', runtime: 'hono / cloudflare-workers' }));
app.get('/health', (c) => c.json({ status: 'healthy' }));

app.route('/auth', authRoutes);
app.route('/factories', factories);
app.route('/devices', devices);
app.route('/', ingest);
app.route('/alerts', alerts);
app.route('/emissions', emissions);
app.route('/electricity', electricity);
app.route('/reports', reports);
app.route('/admin', admin);
app.route('/simulator', simulator);

app.notFound((c) => c.json({ detail: 'Not Found' }, 404));
app.onError((err, c) => {
  if (err instanceof HttpError) return c.json({ detail: err.message }, err.status as any);
  console.error(redact(err));
  return c.json({ detail: 'Internal Server Error' }, 500);
});

export default {
  fetch: app.fetch,
  /**
   * The Worker name is still registered as consumer of the old `carbonseed-jobs` queue (from the
   * previous TypeScript monorepo). This API does not use queues: messages are logged and retried
   * later instead of being acknowledged, so nothing is silently dropped.
   */
  async queue(batch: MessageBatch, _env: Env) {
    console.log(`queue ${batch.queue}: ${batch.messages.length} message(s) not handled by this API; retrying later`);
    batch.retryAll({ delaySeconds: 43200 });
  },
  async scheduled(event: ScheduledEvent, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(
      simulateTick(db(env), { now: new Date(event.scheduledTime) })
        .then((r) => console.log('simulation tick', JSON.stringify(r)))
        .catch((e) => console.error('simulation tick failed', redact(e))),
    );
  },
};
