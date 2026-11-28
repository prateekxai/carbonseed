import { COMPANY_ROLES, inviteCreateSchema, invitableRoles, type CompanyRole } from '@carbonseed/shared';
import { Hono } from 'hono';
import { z } from 'zod';
import { actor, appendAudit } from '../../lib/audit';
import { badRequest, forbidden, notFound } from '../../lib/errors';
import { v } from '../../lib/validate';
import { requirePermission } from '../../middleware/company';
import { createInvite } from '../../services/invites';
import type { AppEnv } from '../../types';

/** Team members and invite links. Mounted under /api/c/:companyId. */
export const teamRoutes = new Hono<AppEnv>()
  .get('/members', requirePermission('company.read'), async (c) => {
    const db = c.get('db')!;
    const { companyId } = c.get('company');
    const members = await db.membership.findMany({
      where: { companyId },
      include: { user: { select: { id: true, name: true, email: true, lastLoginAt: true } }, site: { select: { name: true } } },
      orderBy: { createdAt: 'asc' },
    });
    return c.json(
      members.map((m) => ({
        id: m.id,
        role: m.role,
        user: m.user,
        siteName: m.site?.name ?? null,
        periodStart: m.periodStart,
        periodEnd: m.periodEnd,
        expiresAt: m.expiresAt,
        createdAt: m.createdAt,
      })),
    );
  })

  .patch('/members/:id', requirePermission('team.manage'), v('json', z.object({ role: z.enum(COMPANY_ROLES) })), async (c) => {
    const db = c.get('db')!;
    const { companyId } = c.get('company');
    const id = c.req.param('id');
    const { role } = c.req.valid('json');
    const m = await db.membership.findFirst({ where: { id, companyId } });
    if (!m) throw notFound('member');
    if (m.role === 'owner' && role !== 'owner') {
      const owners = await db.membership.count({ where: { companyId, role: 'owner' } });
      if (owners <= 1) throw badRequest('last_owner', 'A company needs at least one owner.');
    }
    await db.$transaction(async (tx) => {
      await tx.membership.update({ where: { id }, data: { role } });
      await appendAudit(tx, { ...actor(c), companyId, action: 'member.role_changed', entityType: 'membership', entityId: id, data: { from: m.role, to: role } });
    });
    return c.json({ ok: true });
  })

  .delete('/members/:id', requirePermission('team.manage'), async (c) => {
    const db = c.get('db')!;
    const { companyId } = c.get('company');
    const id = c.req.param('id');
    const m = await db.membership.findFirst({ where: { id, companyId } });
    if (!m) throw notFound('member');
    if (m.role === 'owner') {
      const owners = await db.membership.count({ where: { companyId, role: 'owner' } });
      if (owners <= 1) throw badRequest('last_owner', 'A company needs at least one owner.');
    }
    await db.$transaction(async (tx) => {
      await tx.membership.delete({ where: { id } });
      await appendAudit(tx, { ...actor(c), companyId, action: 'member.removed', entityType: 'membership', entityId: id, data: { userId: m.userId, role: m.role } });
    });
    return c.json({ ok: true });
  })

  .get('/invites', requirePermission('team.manage'), async (c) => {
    const db = c.get('db')!;
    const { companyId } = c.get('company');
    const invites = await db.invite.findMany({
      where: { companyId },
      select: {
        id: true,
        role: true,
        email: true,
        expiresAt: true,
        usedAt: true,
        revokedAt: true,
        createdAt: true,
        accessExpiresAt: true,
        periodStart: true,
        periodEnd: true,
        site: { select: { name: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return c.json(invites);
  })

  .post('/invites', requirePermission('team.manage'), v('json', inviteCreateSchema), async (c) => {
    const db = c.get('db')!;
    const ctx = c.get('company');
    const input = c.req.valid('json');
    if (!ctx.role || !invitableRoles(ctx.role).includes(input.role as CompanyRole)) throw forbidden('You cannot invite this role.');
    return c.json(await createInvite(c, db, ctx.companyId, input), 201);
  })

  .post('/invites/:id/revoke', requirePermission('team.manage'), async (c) => {
    const db = c.get('db')!;
    const { companyId } = c.get('company');
    const id = c.req.param('id');
    const r = await db.invite.updateMany({ where: { id, companyId, usedAt: null, revokedAt: null }, data: { revokedAt: new Date() } });
    if (r.count !== 1) throw notFound('invite');
    await db.$transaction((tx) => appendAudit(tx, { ...actor(c), companyId, action: 'invite.revoked', entityType: 'invite', entityId: id }));
    return c.json({ ok: true });
  });
