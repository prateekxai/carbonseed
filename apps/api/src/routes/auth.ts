import {
  loginSchema,
  needsRehash,
  passwordChangeSchema,
  resetPasswordSchema,
  signupSchema,
  verifyPassword,
} from '@carbonseed/shared';
import { Hono } from 'hono';
import { appendAudit } from '../lib/audit';
import { clearSessionCookie } from '../lib/cookies';
import { hashToken } from '../lib/crypto';
import { ApiError, conflict, notFound, tooManyRequests, unauthorized } from '../lib/errors';
import { rateLimit } from '../lib/ratelimit';
import { v } from '../lib/validate';
import { getAuth, requireAuth } from '../middleware/auth';
import { requireDb } from '../middleware/context';
import {
  dummyStored,
  getPepper,
  listMemberships,
  passwordFields,
  publicUser,
  revokeAllSessions,
  startSession,
  storedPassword,
} from '../services/users';
import type { AppEnv } from '../types';

export const authRoutes = new Hono<AppEnv>()
  /** Current session. Always 200 so public pages never log errors; user is null when signed out. */
  .get('/session', async (c) => {
    const db = c.get('db');
    const auth = c.get('auth');
    if (!db || !auth) return c.json({ user: null, memberships: [], database: db ? ('ok' as const) : ('not configured' as const) });
    return c.json({ user: auth.user, memberships: await listMemberships(db, auth.user.id), database: 'ok' as const });
  })

  .post('/signup', requireDb, v('json', signupSchema), async (c) => {
    const db = c.get('db')!;
    const input = c.req.valid('json');
    const ip = c.get('ip');
    // rate limit per IP and per account BEFORE any hashing work
    if (!(await rateLimit(c.env, db, 'RL_FORM_IP', `signup:${ip}`))) throw tooManyRequests();
    if (!(await rateLimit(c.env, db, 'RL_AUTH_ACCOUNT', `signup:${input.email}`))) throw tooManyRequests();
    if (await db.user.findUnique({ where: { email: input.email }, select: { id: true } })) {
      throw conflict('email_taken', 'An account with this email already exists. Please log in.');
    }
    const pw = await passwordFields(c, input.password);
    const { user, company } = await db.$transaction(async (tx) => {
      const user = await tx.user.create({ data: { email: input.email, name: input.name, ...pw } });
      const company = await tx.company.create({
        data: {
          name: input.companyName,
          city: input.city,
          sector: input.sector,
          status: 'pending',
          contactEmail: input.email,
          contactPhone: input.phone ?? null,
          settings: { pfThreshold: 0.9, productionUnit: 't', demandUtilisationLow: 0.75, priceChangeThreshold: 0.05 },
        },
      });
      await tx.membership.create({ data: { userId: user.id, companyId: company.id, role: 'owner' } });
      await appendAudit(tx, {
        companyId: null,
        actorUserId: user.id,
        actorRole: 'owner',
        action: 'company.signup',
        entityType: 'company',
        entityId: company.id,
        data: { companyName: company.name, city: company.city, sector: company.sector },
        ip,
      });
      await appendAudit(tx, {
        companyId: company.id,
        actorUserId: user.id,
        actorRole: 'owner',
        action: 'company.created',
        entityType: 'company',
        entityId: company.id,
        data: { status: 'pending' },
        ip,
      });
      return { user, company };
    });
    await startSession(c, db, user.id);
    return c.json({ user: publicUser(user), company: { id: company.id, name: company.name, status: company.status } }, 201);
  })

  .post('/login', requireDb, v('json', loginSchema), async (c) => {
    const db = c.get('db')!;
    const { email, password } = c.req.valid('json');
    const ip = c.get('ip');
    // rate limit per IP and per account BEFORE any hashing work; input length already bounded by the schema
    if (!(await rateLimit(c.env, db, 'RL_AUTH_IP', `login:${ip}`))) throw tooManyRequests();
    if (!(await rateLimit(c.env, db, 'RL_AUTH_ACCOUNT', `login:${email}`))) throw tooManyRequests();

    const pepper = getPepper(c);
    const user = await db.user.findUnique({ where: { email } });
    if (!user || !user.isActive) {
      await verifyPassword(password, dummyStored(true), pepper); // similar timing for unknown accounts
      throw new ApiError(401, 'invalid_credentials', 'Email or password is incorrect.');
    }
    const stored = storedPassword(user);
    if (!(await verifyPassword(password, stored, pepper))) {
      throw new ApiError(401, 'invalid_credentials', 'Email or password is incorrect.');
    }
    const upgrade = needsRehash(stored, true) ? await passwordFields(c, password) : {};
    await db.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date(), ...upgrade } });
    await startSession(c, db, user.id);
    await db.$transaction((tx) =>
      appendAudit(tx, {
        companyId: null,
        actorUserId: user.id,
        actorRole: user.platformRole,
        action: 'auth.login',
        entityType: 'user',
        entityId: user.id,
        data: { rehashed: Object.keys(upgrade).length > 0 },
        ip,
      }),
    );
    return c.json({ user: publicUser(user), memberships: await listMemberships(db, user.id) });
  })

  .post('/logout', async (c) => {
    const db = c.get('db');
    const auth = c.get('auth');
    if (db && auth) {
      await db.session.update({ where: { id: auth.sessionId }, data: { revokedAt: new Date() } });
    }
    clearSessionCookie(c);
    return c.json({ ok: true });
  })

  .post('/password', requireAuth, v('json', passwordChangeSchema), async (c) => {
    const db = c.get('db')!;
    const auth = getAuth(c);
    const { currentPassword, newPassword } = c.req.valid('json');
    if (!(await rateLimit(c.env, db, 'RL_AUTH_ACCOUNT', `password:${auth.user.id}`))) throw tooManyRequests();
    const user = await db.user.findUniqueOrThrow({ where: { id: auth.user.id } });
    if (!(await verifyPassword(currentPassword, storedPassword(user), getPepper(c)))) throw unauthorized();
    await db.user.update({ where: { id: user.id }, data: { ...(await passwordFields(c, newPassword)), passwordChangedAt: new Date() } });
    const revoked = await revokeAllSessions(db, user.id);
    await startSession(c, db, user.id);
    await db.$transaction((tx) =>
      appendAudit(tx, {
        companyId: null,
        actorUserId: user.id,
        actorRole: user.platformRole,
        action: 'auth.password_changed',
        entityType: 'user',
        entityId: user.id,
        data: { sessionsRevoked: revoked },
        ip: c.get('ip'),
      }),
    );
    return c.json({ ok: true });
  })

  /** One-time password reset links are created by an admin (no email in v1). */
  .get('/reset/:token', requireDb, async (c) => {
    const db = c.get('db')!;
    const reset = await db.passwordReset.findUnique({
      where: { tokenHash: await hashToken(c.req.param('token')) },
      include: { user: { select: { email: true } } },
    });
    if (!reset || reset.usedAt || reset.expiresAt < new Date()) throw notFound('reset link');
    return c.json({ email: reset.user.email, expiresAt: reset.expiresAt });
  })

  .post('/reset/:token', requireDb, v('json', resetPasswordSchema), async (c) => {
    const db = c.get('db')!;
    const ip = c.get('ip');
    if (!(await rateLimit(c.env, db, 'RL_AUTH_IP', `reset:${ip}`))) throw tooManyRequests();
    const reset = await db.passwordReset.findUnique({ where: { tokenHash: await hashToken(c.req.param('token')) } });
    if (!reset || reset.usedAt || reset.expiresAt < new Date()) throw notFound('reset link');
    const pw = await passwordFields(c, c.req.valid('json').password);
    await db.$transaction(async (tx) => {
      const claimed = await tx.passwordReset.updateMany({ where: { id: reset.id, usedAt: null }, data: { usedAt: new Date() } });
      if (claimed.count !== 1) throw notFound('reset link');
      await tx.user.update({ where: { id: reset.userId }, data: { ...pw, passwordChangedAt: new Date() } });
      await tx.session.updateMany({ where: { userId: reset.userId, revokedAt: null }, data: { revokedAt: new Date() } });
      await appendAudit(tx, {
        companyId: null,
        actorUserId: reset.userId,
        actorRole: null,
        action: 'auth.password_reset',
        entityType: 'user',
        entityId: reset.userId,
        data: {},
        ip,
      });
    });
    return c.json({ ok: true });
  });
