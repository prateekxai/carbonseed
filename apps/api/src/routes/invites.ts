import { inviteAcceptSchema } from '@carbonseed/shared';
import { Hono } from 'hono';
import { appendAudit } from '../lib/audit';
import { hashToken } from '../lib/crypto';
import { ApiError, badRequest, conflict, notFound, tooManyRequests } from '../lib/errors';
import { rateLimit } from '../lib/ratelimit';
import { v } from '../lib/validate';
import { requireDb } from '../middleware/context';
import { passwordFields, startSession } from '../services/users';
import type { AppEnv } from '../types';

async function findValidInvite(db: NonNullable<AppEnv['Variables']['db']>, token: string) {
  if (!token || token.length > 128) return null;
  const invite = await db.invite.findUnique({
    where: { tokenHash: await hashToken(token) },
    include: { company: { select: { id: true, name: true } }, site: { select: { id: true, name: true } } },
  });
  if (!invite || invite.usedAt || invite.revokedAt || invite.expiresAt < new Date()) return null;
  return invite;
}

/** Public, token-authenticated invite links (created by owners or admins and shared manually). */
export const inviteRoutes = new Hono<AppEnv>()
  .get('/:token', requireDb, async (c) => {
    const invite = await findValidInvite(c.get('db')!, c.req.param('token'));
    if (!invite) throw notFound('invite');
    return c.json({
      companyName: invite.company.name,
      role: invite.role,
      email: invite.email,
      expiresAt: invite.expiresAt,
      siteName: invite.site?.name ?? null,
      periodStart: invite.periodStart,
      periodEnd: invite.periodEnd,
      accessExpiresAt: invite.accessExpiresAt,
      signedIn: c.get('auth') ? { email: c.get('auth')!.user.email } : null,
    });
  })

  .post('/:token/accept', requireDb, v('json', inviteAcceptSchema), async (c) => {
    const db = c.get('db')!;
    const ip = c.get('ip');
    if (!(await rateLimit(c.env, db, 'RL_FORM_IP', `invite:${ip}`))) throw tooManyRequests();
    const invite = await findValidInvite(db, c.req.param('token'));
    if (!invite) throw notFound('invite');
    const body = c.req.valid('json');
    const auth = c.get('auth');

    let userId: string;
    let created = false;
    if (auth) {
      if (invite.email && invite.email !== auth.user.email) {
        throw new ApiError(403, 'invite_email_mismatch', 'This invite was created for a different email address.');
      }
      userId = auth.user.id;
    } else {
      const email = invite.email ?? body.email;
      if (!email) throw badRequest('email_required', 'Please enter your email.');
      if (!body.name || !body.password) throw badRequest('name_password_required', 'Please enter your name and a password.');
      if (await db.user.findUnique({ where: { email }, select: { id: true } })) {
        throw conflict('account_exists', 'An account with this email already exists. Log in first, then open the invite link again.');
      }
      const user = await db.user.create({ data: { email, name: body.name, ...(await passwordFields(c, body.password)) } });
      userId = user.id;
      created = true;
    }

    await db.$transaction(async (tx) => {
      const claimed = await tx.invite.updateMany({ where: { id: invite.id, usedAt: null }, data: { usedAt: new Date(), usedById: userId } });
      if (claimed.count !== 1) throw notFound('invite');
      const existing = await tx.membership.findUnique({ where: { userId_companyId: { userId, companyId: invite.companyId } } });
      if (existing) throw conflict('already_member', 'You are already a member of this company.');
      await tx.membership.create({
        data: {
          userId,
          companyId: invite.companyId,
          role: invite.role,
          siteId: invite.siteId,
          periodStart: invite.periodStart,
          periodEnd: invite.periodEnd,
          expiresAt: invite.accessExpiresAt,
          invitedById: invite.createdById,
        },
      });
      await appendAudit(tx, {
        companyId: invite.companyId,
        actorUserId: userId,
        actorRole: invite.role,
        action: 'invite.accepted',
        entityType: 'invite',
        entityId: invite.id,
        data: { role: invite.role, newAccount: created },
        ip,
      });
    });
    if (created) await startSession(c, db, userId);
    return c.json({ ok: true, companyId: invite.companyId });
  });
