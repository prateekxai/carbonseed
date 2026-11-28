import { createMiddleware } from 'hono/factory';
import { createDb } from '../lib/db';
import { ApiError, dbNotConfigured } from '../lib/errors';
import type { AppEnv } from '../types';

/** Request id, client IP (CF-Connecting-IP forwarded by the Pages proxy), per-request DB client, security headers. */
export const baseContext = createMiddleware<AppEnv>(async (c, next) => {
  c.set('requestId', crypto.randomUUID());
  c.set('ip', c.req.header('cf-connecting-ip') ?? c.req.header('x-real-ip') ?? 'unknown');
  c.set('auth', null);
  const db = await createDb(c.env);
  c.set('db', db);
  try {
    await next();
  } finally {
    if (db) {
      const done = db.$disconnect().catch(() => undefined);
      try {
        c.executionCtx.waitUntil(done);
      } catch {
        await done;
      }
    }
  }
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  c.header('X-Request-Id', c.get('requestId'));
  if (!c.res.headers.has('Cache-Control')) c.header('Cache-Control', 'no-store');
});

const UNSAFE = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * CSRF defence in depth (cookies are already SameSite=Lax): unsafe methods must come from our own origin.
 * Allowed: APP_ORIGIN, the request's own origin, and localhost in non-production environments.
 */
export const originCheck = createMiddleware<AppEnv>(async (c, next) => {
  if (UNSAFE.has(c.req.method)) {
    const origin = c.req.header('origin');
    if (origin) {
      const self = new URL(c.req.url).origin;
      const allowed =
        origin === self ||
        origin === c.env.APP_ORIGIN ||
        (c.env.APP_ENV !== 'production' && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin));
      if (!allowed) throw new ApiError(403, 'bad_origin', 'Cross-origin request blocked.');
    }
  }
  await next();
});

/** 503 with a clear message when no database is configured (tonight's production state). */
export const requireDb = createMiddleware<AppEnv>(async (c, next) => {
  if (!c.get('db')) throw dbNotConfigured();
  await next();
});
