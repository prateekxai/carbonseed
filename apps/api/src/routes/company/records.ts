import { SIGNED_URL_TTL_SECONDS, complianceSchema, parseIsoDate, reportRequestSchema } from '@carbonseed/shared';
import { Hono } from 'hono';
import { z } from 'zod';
import { actor, appendAudit } from '../../lib/audit';
import { signFileUrl } from '../../lib/crypto';
import { badRequest, notFound } from '../../lib/errors';
import { v } from '../../lib/validate';
import { requirePermission, siteScope } from '../../middleware/company';
import { enqueueJob } from '../../services/jobs';
import type { AppEnv } from '../../types';
import { signingSecret } from './documents';

type StoredFile = { name: string; sha256: string; sizeBytes: number; mimeType: string };

/** Reports (generated in the queue) and compliance records. Mounted under /api/c/:companyId. */
export const recordRoutes = new Hono<AppEnv>()
  .get('/reports', requirePermission('report.read'), async (c) => {
    const db = c.get('db')!;
    const { companyId } = c.get('company');
    const reports = await db.report.findMany({ where: { companyId }, orderBy: { createdAt: 'desc' }, take: 100 });
    return c.json(
      reports.map((r) => ({
        id: r.id,
        type: r.type,
        status: r.status,
        periodStart: r.periodStart,
        periodEnd: r.periodEnd,
        calculationRunId: r.calculationRunId,
        error: r.error,
        createdAt: r.createdAt,
        completedAt: r.completedAt,
        files: ((r.files as StoredFile[]) ?? []).map((f) => ({ name: f.name, sha256: f.sha256, sizeBytes: f.sizeBytes, mimeType: f.mimeType })),
      })),
    );
  })

  .post('/reports', requirePermission('report.generate'), v('json', reportRequestSchema), async (c) => {
    const db = c.get('db')!;
    const { companyId } = c.get('company');
    const input = c.req.valid('json');
    if (input.periodStart > input.periodEnd) throw badRequest('period_order');
    if (input.calculationRunId && !(await db.calculationRun.findFirst({ where: { id: input.calculationRunId, companyId }, select: { id: true } }))) throw notFound('calculation');
    const auth = c.get('auth')!;
    const report = await db.$transaction(async (tx) => {
      const report = await tx.report.create({
        data: {
          companyId,
          type: input.type,
          periodStart: parseIsoDate(input.periodStart),
          periodEnd: parseIsoDate(input.periodEnd),
          calculationRunId: input.calculationRunId ?? null,
          requestedById: auth.user.id,
        },
      });
      await appendAudit(tx, { ...actor(c), companyId, action: 'report.requested', entityType: 'report', entityId: report.id, data: input });
      return report;
    });
    const jobId = await enqueueJob(c.env, db, { type: 'report', companyId, payload: { reportId: report.id }, createdById: auth.user.id });
    await db.report.update({ where: { id: report.id }, data: { jobId } });
    return c.json({ id: report.id, status: report.status, jobId }, 201);
  })

  .get('/reports/:id/url', requirePermission('report.read'), v('query', z.object({ i: z.coerce.number().int().min(0).max(20).default(0) })), async (c) => {
    const db = c.get('db')!;
    const { companyId } = c.get('company');
    const { i } = c.req.valid('query');
    const report = await db.report.findFirst({ where: { id: c.req.param('id'), companyId, status: 'ready' } });
    const file = (report?.files as StoredFile[] | undefined)?.[i];
    if (!report || !file) throw notFound('report file');
    return c.json({ url: await signFileUrl(signingSecret(c.env), 'report', report.id, SIGNED_URL_TTL_SECONDS, i), name: file.name });
  })

  .get('/compliance', requirePermission('compliance.read'), async (c) => {
    const db = c.get('db')!;
    const { companyId } = c.get('company');
    const rows = await db.complianceRecord.findMany({
      where: { companyId, ...siteScope(c) },
      orderBy: [{ validUntil: 'asc' }, { createdAt: 'desc' }],
      include: { site: { select: { name: true } }, document: { select: { id: true, filename: true } } },
    });
    return c.json(rows);
  })

  .post('/compliance', requirePermission('compliance.write'), v('json', complianceSchema), async (c) => {
    const db = c.get('db')!;
    const { companyId } = c.get('company');
    const input = c.req.valid('json');
    if (input.siteId && !(await db.site.findFirst({ where: { id: input.siteId, companyId }, select: { id: true } }))) throw badRequest('invalid_site');
    if (input.documentId && !(await db.document.findFirst({ where: { id: input.documentId, companyId }, select: { id: true } }))) throw badRequest('invalid_document');
    const rec = await db.$transaction(async (tx) => {
      const rec = await tx.complianceRecord.create({
        data: {
          companyId,
          kind: input.kind,
          title: input.title,
          siteId: input.siteId ?? null,
          referenceNo: input.referenceNo ?? null,
          issuedAt: input.issuedAt ? parseIsoDate(input.issuedAt) : null,
          validUntil: input.validUntil ? parseIsoDate(input.validUntil) : null,
          documentId: input.documentId ?? null,
          notes: input.notes ?? null,
          createdById: c.get('auth')!.user.id,
        },
      });
      await appendAudit(tx, { ...actor(c), companyId, action: 'compliance.created', entityType: 'compliance_record', entityId: rec.id, data: { kind: rec.kind, title: rec.title } });
      return rec;
    });
    return c.json(rec, 201);
  })

  .patch('/compliance/:id', requirePermission('compliance.write'), v('json', complianceSchema.partial()), async (c) => {
    const db = c.get('db')!;
    const { companyId } = c.get('company');
    const id = c.req.param('id');
    const input = c.req.valid('json');
    if (!(await db.complianceRecord.findFirst({ where: { id, companyId }, select: { id: true } }))) throw notFound('compliance record');
    const { issuedAt, validUntil, ...rest } = input;
    const rec = await db.$transaction(async (tx) => {
      const rec = await tx.complianceRecord.update({
        where: { id },
        data: { ...rest, ...(issuedAt !== undefined ? { issuedAt: issuedAt ? parseIsoDate(issuedAt) : null } : {}), ...(validUntil !== undefined ? { validUntil: validUntil ? parseIsoDate(validUntil) : null } : {}) },
      });
      await appendAudit(tx, { ...actor(c), companyId, action: 'compliance.updated', entityType: 'compliance_record', entityId: id, data: input });
      return rec;
    });
    return c.json(rec);
  });
