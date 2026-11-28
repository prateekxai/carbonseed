import { SIGNED_URL_TTL_SECONDS, activityCorrectionSchema, extractionApproveSchema, extractionRejectSchema, verifyAuditChain, type StoredAuditEvent } from '@carbonseed/shared';
import { Hono } from 'hono';
import { z } from 'zod';
import { actor } from '../../lib/audit';
import { signFileUrl } from '../../lib/crypto';
import { notFound } from '../../lib/errors';
import { v } from '../../lib/validate';
import { requirePermission, scopeWhere } from '../../middleware/company';
import { approveExtraction, correctActivity, rejectExtraction } from '../../services/review';
import type { AppEnv } from '../../types';
import { signingSecret } from './documents';

/** Review queue, activity data and audit log. Mounted under /api/c/:companyId. */
export const reviewRoutes = new Hono<AppEnv>()
  .get(
    '/extractions',
    requirePermission('document.read'),
    v('query', z.object({ status: z.enum(['pending', 'approved', 'rejected']).default('pending'), take: z.coerce.number().int().min(1).max(500).default(200) })),
    async (c) => {
      const db = c.get('db')!;
      const { companyId } = c.get('company');
      const { status, take } = c.req.valid('query');
      const rows = await db.extraction.findMany({
        where: { companyId, status, ...scopeWhere(c) },
        orderBy: [{ periodStart: 'desc' }, { createdAt: 'desc' }],
        take,
        include: { document: { select: { id: true, filename: true, kind: true } }, site: { select: { name: true } } },
      });
      return c.json(
        rows.map((r) => ({
          id: r.id,
          docType: r.docType,
          source: r.source,
          provider: r.provider,
          status: r.status,
          overallConfidence: r.overallConfidence,
          periodStart: r.periodStart,
          periodEnd: r.periodEnd,
          createdAt: r.createdAt,
          reviewedAt: r.reviewedAt,
          document: r.document,
          siteName: r.site?.name ?? null,
          summary: summarise(r.docType, r.fields as Record<string, unknown>),
        })),
      );
    },
  )

  .get('/extractions/:id', requirePermission('document.read'), async (c) => {
    const db = c.get('db')!;
    const { companyId } = c.get('company');
    const ex = await db.extraction.findFirst({
      where: { id: c.req.param('id'), companyId, ...scopeWhere(c) },
      include: {
        document: { select: { id: true, filename: true, kind: true, mimeType: true, sha256: true, createdAt: true } },
        corrections: { orderBy: { createdAt: 'asc' } },
        activityData: { select: { id: true, kind: true, category: true, quantity: true, unit: true } },
        site: { select: { id: true, name: true } },
        meterImport: { select: { id: true, rowCount: true, errors: true, status: true } },
      },
    });
    if (!ex) throw notFound('extraction');
    const fileUrl = ex.document ? await signFileUrl(signingSecret(c.env), 'document', ex.document.id, SIGNED_URL_TTL_SECONDS) : null;
    const userIds = [ex.reviewerId, ex.createdById, ...ex.corrections.map((x) => x.userId)].filter(Boolean) as string[];
    const users = await db.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } });
    const names = Object.fromEntries(users.map((u) => [u.id, u.name]));
    return c.json({
      ...ex,
      fields: ex.fields as Record<string, string | number | null>,
      confidence: ex.confidence as Record<string, number>,
      fileUrl,
      reviewerName: ex.reviewerId ? (names[ex.reviewerId] ?? null) : null,
      createdByName: ex.createdById ? (names[ex.createdById] ?? null) : null,
      corrections: ex.corrections.map((x) => ({ ...x, userName: names[x.userId] ?? null })),
    });
  })

  .post('/extractions/:id/approve', requirePermission('review.decide'), v('json', extractionApproveSchema), async (c) => {
    const { companyId } = c.get('company');
    const r = await approveExtraction(c.get('db')!, companyId, c.req.param('id'), c.req.valid('json'), actor(c));
    return c.json({ ok: true, activityIds: r.activityIds });
  })

  .post('/extractions/:id/reject', requirePermission('review.decide'), v('json', extractionRejectSchema), async (c) => {
    const { companyId } = c.get('company');
    await rejectExtraction(c.get('db')!, companyId, c.req.param('id'), c.req.valid('json').reason, actor(c));
    return c.json({ ok: true });
  })

  .get(
    '/activity',
    requirePermission('activity.read'),
    v(
      'query',
      z.object({
        kind: z.enum(['electricity', 'fuel', 'production', 'other']).optional(),
        from: z.iso.date().optional(),
        to: z.iso.date().optional(),
        siteId: z.string().max(64).optional(),
        includeSuperseded: z.enum(['true', 'false']).optional(),
      }),
    ),
    async (c) => {
      const db = c.get('db')!;
      const { companyId } = c.get('company');
      const q = c.req.valid('query');
      const scope = scopeWhere(c);
      const rows = await db.activityData.findMany({
        where: {
          companyId,
          ...(q.kind ? { kind: q.kind } : {}),
          ...(q.siteId ? { siteId: q.siteId } : {}),
          ...(q.from ? { periodStart: { gte: new Date(`${q.from}T00:00:00Z`) } } : {}),
          ...(q.to ? { periodEnd: { lte: new Date(`${q.to}T00:00:00Z`) } } : {}),
          ...scope,
          ...(q.includeSuperseded === 'true' ? {} : { supersededBy: { is: null } }),
        },
        orderBy: [{ periodStart: 'desc' }, { kind: 'asc' }],
        take: 1000,
        include: {
          document: { select: { id: true, filename: true } },
          product: { select: { id: true, name: true, cnCode: true } },
          site: { select: { name: true } },
          supersededBy: { select: { id: true } },
          _count: { select: { corrections: true } },
        },
      });
      return c.json(
        rows.map((r) => ({
          id: r.id,
          kind: r.kind,
          category: r.category,
          quantity: r.quantity,
          unit: r.unit,
          costInr: r.costInr,
          periodStart: r.periodStart,
          periodEnd: r.periodEnd,
          process: r.process,
          source: r.source,
          dataQuality: r.dataQuality,
          siteName: r.site?.name ?? null,
          product: r.product,
          document: r.document,
          extractionId: r.extractionId,
          supersedesId: r.supersedesId,
          superseded: !!r.supersededBy,
          corrections: r._count.corrections,
          meta: r.meta as Record<string, unknown>,
        })),
      );
    },
  )

  .get('/activity/:id', requirePermission('activity.read'), async (c) => {
    const db = c.get('db')!;
    const { companyId } = c.get('company');
    const row = await db.activityData.findFirst({ where: { id: c.req.param('id'), companyId, ...scopeWhere(c) } });
    if (!row) throw notFound('activity');
    // walk the supersede chain backwards for history
    const history = [];
    let cur: typeof row | null = row;
    while (cur) {
      const corrections = await db.correction.findMany({ where: { activityDataId: cur.id }, orderBy: { createdAt: 'asc' } });
      history.push({ id: cur.id, quantity: cur.quantity, costInr: cur.costInr, periodStart: cur.periodStart, periodEnd: cur.periodEnd, createdAt: cur.createdAt, corrections });
      cur = cur.supersedesId ? await db.activityData.findFirst({ where: { id: cur.supersedesId, companyId } }) : null;
    }
    return c.json({ row, history });
  })

  .post('/activity/:id/correct', requirePermission('activity.correct'), v('json', activityCorrectionSchema), async (c) => {
    const { companyId } = c.get('company');
    const r = await correctActivity(c.get('db')!, companyId, c.req.param('id'), c.req.valid('json'), actor(c));
    return c.json({ ok: true, id: r.id });
  })

  .get(
    '/audit',
    requirePermission('audit.read'),
    v('query', z.object({ before: z.coerce.number().int().optional(), take: z.coerce.number().int().min(1).max(200).default(50), action: z.string().max(60).optional() })),
    async (c) => {
      const db = c.get('db')!;
      const { companyId } = c.get('company');
      const { before, take, action } = c.req.valid('query');
      const events = await db.auditEvent.findMany({
        where: { chain: companyId, ...(before ? { seq: { lt: before } } : {}), ...(action ? { action: { startsWith: action } } : {}) },
        orderBy: { seq: 'desc' },
        take,
      });
      const userIds = [...new Set(events.map((e) => e.actorUserId).filter(Boolean))] as string[];
      const users = await db.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } });
      const names = Object.fromEntries(users.map((u) => [u.id, u.name]));
      return c.json({
        events: events.map((e) => ({ ...e, data: e.data as Record<string, unknown>, actorName: e.actorUserId ? (names[e.actorUserId] ?? null) : null })),
        nextBefore: events.length === take ? events[events.length - 1]!.seq : null,
      });
    },
  )

  .get('/audit/verify', requirePermission('audit.read'), async (c) => {
    const db = c.get('db')!;
    const { companyId } = c.get('company');
    const events = await db.auditEvent.findMany({ where: { chain: companyId }, orderBy: { seq: 'asc' } });
    const result = await verifyAuditChain(
      events.map(
        (e): StoredAuditEvent => ({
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
        }),
      ),
    );
    return c.json({ ...result, headHash: events.length ? events[events.length - 1]!.hash : null });
  });

/** One-line summary for list views. */
function summarise(docType: string, f: Record<string, unknown>): string {
  const n = (x: unknown) => (typeof x === 'number' ? x.toLocaleString('en-IN') : (x ?? '?'));
  switch (docType) {
    case 'electricity_bill':
      return `${n(f.unitsKwh)} kWh · ₹${n(f.totalAmount)}`;
    case 'fuel_invoice':
      return `${f.fuelType ?? '?'} · ${n(f.quantity)} ${f.unit ?? ''} · ₹${n(f.totalAmount)}`;
    case 'tally_voucher':
      return `${f.category ?? '?'} · ${f.quantity == null ? 'qty ?' : `${n(f.quantity)} ${f.unit ?? ''}`} · ₹${n(f.amount)}`;
    case 'meter_summary':
      return `${f.meterId ?? '?'} · ${n(f.unitsKwh)} kWh`;
    case 'manual':
      return `${f.kind ?? '?'} · ${f.category ?? ''} · ${n(f.quantity)} ${f.unit ?? ''}`;
    default:
      return docType;
  }
}
