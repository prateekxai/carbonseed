import { JOB_TYPES, PLATFORM_CHAIN, TEMPLATE_KINDS, templateUpdateSchema, verifyAuditChain, type StoredAuditEvent } from '@carbonseed/shared';
import { Hono } from 'hono';
import { z } from 'zod';
import { actor, appendAudit } from '../../lib/audit';
import { badRequest, notFound } from '../../lib/errors';
import { v } from '../../lib/validate';
import { requirePlatform } from '../../middleware/auth';
import { retryJob } from '../../services/jobs';
import type { AppEnv } from '../../types';

/** Admin overview, cross-company review queue, templates, jobs and the global audit log. */
export const adminOpsRoutes = new Hono<AppEnv>()
  .get('/overview', async (c) => {
    const db = c.get('db')!;
    const [byStatus, pendingReviews, failedJobs, newLeads, pendingSignups, reminders] = await Promise.all([
      db.company.groupBy({ by: ['status'], _count: { _all: true } }),
      db.extraction.count({ where: { status: 'pending' } }),
      db.job.count({ where: { status: 'failed' } }),
      db.lead.count({ where: { status: 'new' } }),
      db.company.findMany({
        where: { status: 'pending' },
        orderBy: { createdAt: 'desc' },
        take: 20,
        select: { id: true, name: true, city: true, sector: true, createdAt: true, contactEmail: true },
      }),
      db.reminder.findMany({
        where: { dismissedAt: null, dueDate: { lte: new Date(Date.now() + 45 * 86_400_000) } },
        orderBy: { dueDate: 'asc' },
        take: 20,
        include: { company: { select: { id: true, name: true } } },
      }),
    ]);
    const companies: Record<string, number> = { pending: 0, lead: 0, pilot: 0, active: 0, paused: 0, rejected: 0 };
    for (const s of byStatus) companies[s.status] = s._count._all;
    return c.json({ companies, pendingReviews, failedJobs, newLeads, pendingSignups, reminders });
  })

  /** Review queue across all companies (done-for-you service). Decisions go through /api/c/:id/extractions/:id/*. */
  .get('/reviews', async (c) => {
    const db = c.get('db')!;
    const rows = await db.extraction.findMany({
      where: { status: 'pending' },
      orderBy: { createdAt: 'asc' },
      take: 300,
      include: { company: { select: { id: true, name: true } }, document: { select: { filename: true } } },
    });
    return c.json(
      rows.map((r) => ({
        id: r.id,
        companyId: r.companyId,
        companyName: r.company.name,
        docType: r.docType,
        source: r.source,
        overallConfidence: r.overallConfidence,
        periodStart: r.periodStart,
        createdAt: r.createdAt,
        filename: r.document?.filename ?? null,
      })),
    );
  })

  .get('/templates', async (c) => {
    const db = c.get('db')!;
    const rows = await db.template.findMany({ orderBy: [{ kind: 'asc' }, { key: 'asc' }, { version: 'desc' }] });
    return c.json(rows.map((t) => ({ ...t, data: t.data as unknown })));
  })

  /** Editing a template creates a new active version; previous versions stay for history. */
  .put('/templates/:id', requirePlatform('template.manage'), v('json', templateUpdateSchema), async (c) => {
    const db = c.get('db')!;
    const id = c.req.param('id');
    const input = c.req.valid('json');
    const current = await db.template.findUnique({ where: { id } });
    if (!current) throw notFound('template');
    if (input.data === undefined || input.data === null || typeof input.data !== 'object') throw badRequest('invalid_template', 'Template data must be a JSON object.');
    const latest = await db.template.findFirst({ where: { kind: current.kind, key: current.key }, orderBy: { version: 'desc' } });
    const next = await db.$transaction(async (tx) => {
      await tx.template.updateMany({ where: { kind: current.kind, key: current.key }, data: { isActive: false } });
      const next = await tx.template.create({
        data: {
          kind: current.kind,
          key: current.key,
          name: input.name ?? current.name,
          version: (latest?.version ?? current.version) + 1,
          data: input.data as object,
          isActive: input.isActive ?? true,
          updatedById: c.get('auth')!.user.id,
        },
      });
      await appendAudit(tx, { ...actor(c), companyId: null, action: 'template.updated', entityType: 'template', entityId: next.id, data: { kind: next.kind, key: next.key, version: next.version } });
      return next;
    });
    return c.json(next);
  })

  .get('/jobs', v('query', z.object({ status: z.enum(['queued', 'running', 'succeeded', 'failed']).optional(), type: z.enum(JOB_TYPES).optional() })), async (c) => {
    const db = c.get('db')!;
    const { status, type } = c.req.valid('query');
    const jobs = await db.job.findMany({
      where: { ...(status ? { status } : {}), ...(type ? { type } : {}) },
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: { company: { select: { id: true, name: true } } },
    });
    return c.json(jobs.map((j) => ({ ...j, payload: j.payload as Record<string, unknown>, result: j.result as Record<string, unknown> | null })));
  })

  .post('/jobs/:id/retry', requirePlatform('job.retry'), async (c) => {
    const db = c.get('db')!;
    const id = c.req.param('id');
    const job = await db.job.findUnique({ where: { id } });
    if (!job) throw notFound('job');
    if (job.status !== 'failed') throw badRequest('not_failed', 'Only failed jobs can be retried.');
    if (job.type === 'report') {
      const reportId = (job.payload as { reportId?: string }).reportId;
      if (reportId) await db.report.update({ where: { id: reportId }, data: { status: 'queued', error: null } });
    }
    await retryJob(c.env, db, id);
    await db.$transaction((tx) => appendAudit(tx, { ...actor(c), companyId: job.companyId, action: 'job.retried', entityType: 'job', entityId: id, data: { type: job.type } }));
    return c.json({ ok: true });
  })

  .get(
    '/audit',
    v('query', z.object({ chain: z.string().max(64).optional(), before: z.coerce.number().int().optional(), take: z.coerce.number().int().min(1).max(200).default(50), action: z.string().max(60).optional() })),
    async (c) => {
      const db = c.get('db')!;
      const { chain, before, take, action } = c.req.valid('query');
      const events = await db.auditEvent.findMany({
        where: { ...(chain ? { chain } : {}), ...(before ? { seq: { lt: before } } : {}), ...(action ? { action: { startsWith: action } } : {}) },
        orderBy: { seq: 'desc' },
        take,
      });
      const userIds = [...new Set(events.map((e) => e.actorUserId).filter(Boolean))] as string[];
      const companyIds = [...new Set(events.map((e) => e.companyId).filter(Boolean))] as string[];
      const [users, companies] = await Promise.all([
        db.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } }),
        db.company.findMany({ where: { id: { in: companyIds } }, select: { id: true, name: true } }),
      ]);
      const uname = Object.fromEntries(users.map((u) => [u.id, u.name]));
      const cname = Object.fromEntries(companies.map((x) => [x.id, x.name]));
      return c.json({
        events: events.map((e) => ({
          ...e,
          data: e.data as Record<string, unknown>,
          actorName: e.actorUserId ? (uname[e.actorUserId] ?? null) : null,
          companyName: e.companyId ? (cname[e.companyId] ?? null) : null,
        })),
        nextBefore: events.length === take ? events[events.length - 1]!.seq : null,
      });
    },
  )

  .get('/audit/verify', v('query', z.object({ chain: z.string().max(64).default(PLATFORM_CHAIN) })), async (c) => {
    const db = c.get('db')!;
    const { chain } = c.req.valid('query');
    const events = await db.auditEvent.findMany({ where: { chain }, orderBy: { seq: 'asc' } });
    const stored: StoredAuditEvent[] = events.map((e) => ({
      seq: e.seq,
      chain: e.chain,
      companyId: e.companyId,
      actorUserId: e.actorUserId,
      actorRole: e.actorRole,
      action: e.action,
      entityType: e.entityType,
      entityId: e.entityId,
      data: e.data,
      ip: e.ip,
      createdAt: e.createdAt.toISOString(),
      prevHash: e.prevHash,
      hash: e.hash,
    }));
    return c.json({ chain, ...(await verifyAuditChain(stored)) });
  })

  .get('/template-kinds', (c) => c.json(TEMPLATE_KINDS));
