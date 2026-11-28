import { INVITE_TTL_DAYS, isGuestRole, parseIsoDate, type CompanyRole, type InviteCreateInput } from '@carbonseed/shared';
import type { Context } from 'hono';
import { actor, appendAudit } from '../lib/audit';
import { newToken } from '../lib/crypto';
import type { Db } from '../lib/db';
import { badRequest } from '../lib/errors';
import type { AppEnv } from '../types';

/** Create a one-time invite link. The raw token is returned once and never stored. */
export async function createInvite(c: Context<AppEnv>, db: Db, companyId: string, input: InviteCreateInput) {
  const role = input.role as CompanyRole;
  const guest = isGuestRole(role);
  if (guest && input.siteId) {
    const site = await db.site.findFirst({ where: { id: input.siteId, companyId }, select: { id: true } });
    if (!site) throw badRequest('invalid_site', 'Site not found for this company.');
  }
  const { token, hash } = await newToken();
  const auth = c.get('auth')!;
  const invite = await db.$transaction(async (tx) => {
    const invite = await tx.invite.create({
      data: {
        tokenHash: hash,
        companyId,
        email: input.email ?? null,
        role,
        siteId: guest ? (input.siteId ?? null) : null,
        periodStart: guest && input.periodStart ? parseIsoDate(input.periodStart) : null,
        periodEnd: guest && input.periodEnd ? parseIsoDate(input.periodEnd) : null,
        accessExpiresAt: guest && input.accessDays ? new Date(Date.now() + input.accessDays * 86_400_000) : null,
        expiresAt: new Date(Date.now() + INVITE_TTL_DAYS * 86_400_000),
        createdById: auth.user.id,
      },
    });
    await appendAudit(tx, {
      ...actor(c),
      companyId,
      action: 'invite.created',
      entityType: 'invite',
      entityId: invite.id,
      data: { role, email: input.email ?? null, guest },
    });
    return invite;
  });
  return {
    id: invite.id,
    role: invite.role,
    email: invite.email,
    expiresAt: invite.expiresAt,
    inviteUrl: `${c.env.APP_ORIGIN}/invite/${token}`,
  };
}
