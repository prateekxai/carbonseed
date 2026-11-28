import {
  COMPANY_STATUSES,
  RESET_TTL_HOURS,
  adminCompanySchema,
  adminCompanyUpdateSchema,
  dateStr,
  inviteCreateSchema,
  parseIsoDate,
} from '@carbonseed/shared';
import { Hono } from 'hono';
import { z } from 'zod';
import { actor, appendAudit } from '../../lib/audit';
import { newToken } from '../../lib/crypto';
import { notFound } from '../../lib/errors';
import { v } from '../../lib/validate';
import { requirePlatform } from '../../middleware/auth';
import { dataCompleteness } from '../../services/completeness';
import { createInvite } from '../../services/invites';
import type { AppEnv } from '../../types';

const toDate = (s: string | null | undefined) => (s === undefined ? undefined : s === null ? null : parseIsoDate(s));

export const adminCompanyRoutes = new Hono<AppEnv>()
  .get('/', v('query', z.object({ status: z.enum(COMPANY_STATUSES).optional(), q: z.string().max(80).optional() })), async (c) => {
    const db = c.get('db')!;
    const { status, q } = c.req.valid('query');
    const companies = await db.company.findMany({
      where: { ...(status ? { status } : {}), ...(q ? { name: { contains: q, mode: 'insensitive' as const } } : {}) },
      orderBy: { createdAt: 'desc' },
      take: 300,
      include: {
        _count: {
          select: { memberships: true, sites: true, documents: true, extractions: { where: { status: 'pending' } } },
        },
      },
    });
    return c.json(
      companies.map((co) => ({
        id: co.id,
        name: co.name,
        city: co.city,
        sector: co.sector,
        status: co.status,
        plan: co.plan,
        pilotEndDate: co.pilotEndDate,
        isDemo: co.isDemo,
        lastActivityAt: co.lastActivityAt,
        createdAt: co.createdAt,
        users: co._count.memberships,
        sites: co._count.sites,
        documents: co._count.documents,
        pendingReviews: co._count.extractions,
      })),
    );
  })

  .post('/', requirePlatform('company.manage'), v('json', adminCompanySchema), async (c) => {
    const db = c.get('db')!;
    const input = c.req.valid('json');
    const company = await db.$transaction(async (tx) => {
      const company = await tx.company.create({
        data: {
          ...input,
          pilotEndDate: toDate(input.pilotEndDate) ?? null,
          contactEmail: input.contactEmail ?? null,
          approvedAt: input.status === 'pending' ? null : new Date(),
          approvedById: input.status === 'pending' ? null : c.get('auth')!.user.id,
          settings: { pfThreshold: 0.9, productionUnit: 't', demandUtilisationLow: 0.75, priceChangeThreshold: 0.05 },
        },
      });
      await appendAudit(tx, { ...actor(c), companyId: company.id, action: 'company.created', entityType: 'company', entityId: company.id, data: input });
      return company;
    });
    return c.json(company, 201);
  })

  .get('/:id', async (c) => {
    const db = c.get('db')!;
    const id = c.req.param('id');
    const company = await db.company.findUnique({
      where: { id },
      include: {
        sites: { orderBy: { createdAt: 'asc' } },
        products: true,
        memberships: { include: { user: { select: { id: true, name: true, email: true, lastLoginAt: true } } }, orderBy: { createdAt: 'asc' } },
        invites: {
          orderBy: { createdAt: 'desc' },
          take: 50,
          select: { id: true, role: true, email: true, expiresAt: true, usedAt: true, revokedAt: true, createdAt: true },
        },
        lead: { select: { id: true, name: true, createdAt: true } },
        _count: { select: { documents: true, extractions: { where: { status: 'pending' } }, reports: true } },
      },
    });
    if (!company) throw notFound('company');
    const [completeness, lastEvent] = await Promise.all([
      dataCompleteness(db, id),
      db.auditEvent.findFirst({ where: { companyId: id, action: { not: 'admin.view_as' } }, orderBy: { seq: 'desc' }, select: { createdAt: true, action: true } }),
    ]);
    return c.json({ ...company, completeness, lastActivity: lastEvent });
  })

  .patch('/:id', requirePlatform('company.manage'), v('json', adminCompanyUpdateSchema), async (c) => {
    const db = c.get('db')!;
    const id = c.req.param('id');
    const input = c.req.valid('json');
    if (!(await db.company.findUnique({ where: { id }, select: { id: true } }))) throw notFound('company');
    const { pilotEndDate, ...rest } = input;
    await db.$transaction(async (tx) => {
      await tx.company.update({ where: { id }, data: { ...rest, ...(pilotEndDate !== undefined ? { pilotEndDate: toDate(pilotEndDate) } : {}) } });
      await appendAudit(tx, { ...actor(c), companyId: id, action: 'company.updated', entityType: 'company', entityId: id, data: input });
    });
    return c.json({ ok: true });
  })

  .post(
    '/:id/approve',
    requirePlatform('company.approve'),
    v('json', z.object({ status: z.enum(['pilot', 'active']).default('pilot'), pilotEndDate: dateStr.optional() })),
    async (c) => {
      const db = c.get('db')!;
      const id = c.req.param('id');
      const input = c.req.valid('json');
      const company = await db.company.findUnique({ where: { id }, select: { id: true, status: true } });
      if (!company) throw notFound('company');
      await db.$transaction(async (tx) => {
        await tx.company.update({
          where: { id },
          data: {
            status: input.status,
            approvedAt: new Date(),
            approvedById: c.get('auth')!.user.id,
            ...(input.pilotEndDate ? { pilotEndDate: parseIsoDate(input.pilotEndDate) } : {}),
          },
        });
        await appendAudit(tx, { ...actor(c), companyId: id, action: 'company.approved', entityType: 'company', entityId: id, data: { from: company.status, to: input.status } });
        await appendAudit(tx, { ...actor(c), companyId: null, action: 'company.approved', entityType: 'company', entityId: id, data: { to: input.status } });
      });
      return c.json({ ok: true });
    },
  )

  .post('/:id/invites', requirePlatform('company.manage'), v('json', inviteCreateSchema), async (c) => {
    const db = c.get('db')!;
    const id = c.req.param('id');
    if (!(await db.company.findUnique({ where: { id }, select: { id: true } }))) throw notFound('company');
    return c.json(await createInvite(c, db, id, c.req.valid('json')), 201);
  });

export const adminUserRoutes = new Hono<AppEnv>()
  .get('/', v('query', z.object({ q: z.string().max(80).optional() })), async (c) => {
    const db = c.get('db')!;
    const { q } = c.req.valid('query');
    const users = await db.user.findMany({
      where: q ? { OR: [{ email: { contains: q, mode: 'insensitive' } }, { name: { contains: q, mode: 'insensitive' } }] } : {},
      select: {
        id: true,
        name: true,
        email: true,
        platformRole: true,
        isActive: true,
        lastLoginAt: true,
        createdAt: true,
        memberships: { select: { role: true, company: { select: { id: true, name: true } } } },
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    return c.json(users);
  })

  /** One-time password reset link for an admin to copy and share manually (no email in v1). */
  .post('/:id/reset-link', requirePlatform('user.reset_password'), async (c) => {
    const db = c.get('db')!;
    const id = c.req.param('id');
    const user = await db.user.findUnique({ where: { id }, select: { id: true, platformRole: true } });
    if (!user) throw notFound('user');
    const auth = c.get('auth')!;
    // staff cannot reset super_admin passwords
    if (user.platformRole === 'super_admin' && auth.user.platformRole !== 'super_admin') throw notFound('user');
    const { token, hash } = await newToken();
    const expiresAt = new Date(Date.now() + RESET_TTL_HOURS * 3_600_000);
    await db.$transaction(async (tx) => {
      await tx.passwordReset.create({ data: { tokenHash: hash, userId: id, createdById: auth.user.id, expiresAt } });
      await appendAudit(tx, { ...actor(c), companyId: null, action: 'user.reset_link_created', entityType: 'user', entityId: id, data: { expiresAt } });
    });
    return c.json({ resetUrl: `${c.env.APP_ORIGIN}/reset/${token}`, expiresAt }, 201);
  });
