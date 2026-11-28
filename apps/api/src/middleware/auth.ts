import { adminCan, type AdminAction } from '@carbonseed/shared';
import type { Context } from 'hono';
import { createMiddleware } from 'hono/factory';
import { clearSessionCookie, readSessionCookie } from '../lib/cookies';
import { hashToken } from '../lib/crypto';
import { dbNotConfigured, forbidden, unauthorized } from '../lib/errors';
import type { AppEnv, AuthContext } from '../types';

const TOUCH_INTERVAL_MS = 10 * 60 * 1000;

/** Resolve the session cookie (if any) into c.var.auth. Never throws for anonymous requests. */
export const loadSession = createMiddleware<AppEnv>(async (c, next) => {
  const token = readSessionCookie(c);
  const db = c.get('db');
  if (token && db) {
    const session = await db.session.findUnique({
      where: { tokenHash: await hashToken(token) },
      include: { user: { select: { id: true, email: true, name: true, platformRole: true, locale: true, isActive: true } } },
    });
    const now = new Date();
    if (session && !session.revokedAt && session.expiresAt > now && session.user.isActive) {
      const { isActive: _a, ...user } = session.user;
      c.set('auth', { user, sessionId: session.id });
      if (now.getTime() - session.lastSeenAt.getTime() > TOUCH_INTERVAL_MS) {
        await db.session.update({ where: { id: session.id }, data: { lastSeenAt: now } });
      }
    } else if (session) {
      clearSessionCookie(c);
    }
  }
  await next();
});

export function getAuth(c: Context<AppEnv>): AuthContext {
  const auth = c.get('auth');
  if (!auth) throw unauthorized();
  return auth;
}

export const requireAuth = createMiddleware<AppEnv>(async (c, next) => {
  if (!c.get('db')) throw dbNotConfigured();
  getAuth(c);
  await next();
});

/** Platform (super_admin / staff) only, optionally for a specific admin action. */
export const requirePlatform = (action: AdminAction = 'admin.read') =>
  createMiddleware<AppEnv>(async (c, next) => {
    if (!c.get('db')) throw dbNotConfigured();
    const auth = getAuth(c);
    const role = auth.user.platformRole;
    if (!role || !adminCan(role, action)) throw forbidden();
    await next();
  });
