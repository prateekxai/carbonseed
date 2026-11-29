import { DOCUMENT_KINDS, SIGNED_URL_TTL_SECONDS, dateStr, manualEntrySchema, parseIsoDate, sha256Hex } from '@carbonseed/shared';
import { Hono } from 'hono';
import { z } from 'zod';
import { actor, appendAudit } from '../../lib/audit';
import { signFileUrl } from '../../lib/crypto';
import { ApiError, badRequest, conflict, notFound } from '../../lib/errors';
import { v } from '../../lib/validate';
import { requirePermission, siteScope } from '../../middleware/company';
import { METER_TEMPLATE_CSV } from '../../parsers/csv';
import { enqueueJob } from '../../services/jobs';
import { bucket, checkUpload, documentKey, putObject } from '../../services/storage';
import type { AppEnv } from '../../types';

const JOB_FOR_KIND: Partial<Record<(typeof DOCUMENT_KINDS)[number], 'extraction' | 'tally_import' | 'meter_import'>> = {
  electricity_bill: 'extraction',
  fuel_invoice: 'extraction',
  tally_export: 'tally_import',
  meter_csv: 'meter_import',
};

function secret(env: AppEnv['Bindings']): string {
  if (env.SESSION_SECRET) return env.SESSION_SECRET;
  if (env.APP_ENV === 'production') throw new ApiError(500, 'server_misconfigured', 'SESSION_SECRET is not configured.');
  return 'dev-only-session-secret';
}
export const signingSecret = secret;

const uploadMeta = z.object({
  kind: z.enum(DOCUMENT_KINDS),
  siteId: z.string().max(64).optional(),
  periodStart: dateStr.optional(),
  periodEnd: dateStr.optional(),
});

/** Documents (upload to private R2, evidence library) and manual entries. Mounted under /api/c/:companyId. */
export const documentRoutes = new Hono<AppEnv>()
  .post('/documents', requirePermission('document.upload'), async (c) => {
    const db = c.get('db')!;
    const { companyId } = c.get('company');
    bucket(c.env); // 503 early when R2 is not bound yet
    const body = await c.req.parseBody();
    const file = body.file;
    if (!(file instanceof File)) throw badRequest('file_required', 'Choose a file to upload.');
    const meta = uploadMeta.safeParse({
      kind: body.kind,
      siteId: typeof body.siteId === 'string' && body.siteId ? body.siteId : undefined,
      periodStart: typeof body.periodStart === 'string' && body.periodStart ? body.periodStart : undefined,
      periodEnd: typeof body.periodEnd === 'string' && body.periodEnd ? body.periodEnd : undefined,
    });
    if (!meta.success) throw badRequest('validation_error', 'Some fields need attention.', meta.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })));
    const { kind, siteId, periodStart, periodEnd } = meta.data;
    if (periodStart && periodEnd && periodStart > periodEnd) throw badRequest('period_order');
    if (siteId && !(await db.site.findFirst({ where: { id: siteId, companyId }, select: { id: true } }))) throw badRequest('invalid_site');

    const bytes = new Uint8Array(await file.arrayBuffer());
    const { mimeType } = checkUpload(file.name, file.type || 'application/octet-stream', bytes);
    const sha256 = await sha256Hex(bytes);
    const dup = await db.document.findFirst({ where: { companyId, sha256 }, select: { id: true, filename: true } });
    if (dup) throw conflict('duplicate_document', `This file was already uploaded as "${dup.filename}".`);

    const id = crypto.randomUUID();
    const r2Key = documentKey(companyId, id, file.name);
    await putObject(c.env, r2Key, bytes, mimeType, { companyId, sha256 });
    const auth = c.get('auth')!;
    const doc = await db.$transaction(async (tx) => {
      const doc = await tx.document.create({
        data: {
          id,
          companyId,
          siteId: siteId ?? null,
          kind,
          filename: file.name.slice(0, 200),
          mimeType,
          sizeBytes: bytes.byteLength,
          r2Key,
          sha256,
          periodStart: periodStart ? parseIsoDate(periodStart) : null,
          periodEnd: periodEnd ? parseIsoDate(periodEnd) : null,
          uploadedById: auth.user.id,
        },
      });
      await tx.company.update({ where: { id: companyId }, data: { lastActivityAt: new Date() } });
      await appendAudit(tx, {
        ...actor(c),
        companyId,
        action: 'document.uploaded',
        entityType: 'document',
        entityId: doc.id,
        data: { filename: doc.filename, kind, sha256, sizeBytes: doc.sizeBytes },
      });
      return doc;
    });
    const jobType = JOB_FOR_KIND[kind];
    const jobId = jobType ? await enqueueJob(c.env, db, { type: jobType, companyId, payload: { documentId: doc.id }, createdById: auth.user.id }) : null;
    return c.json({ id: doc.id, filename: doc.filename, kind: doc.kind, sha256, status: doc.status, jobId }, 201);
  })

  .get(
    '/documents',
    requirePermission('document.read'),
    v('query', z.object({ kind: z.enum(DOCUMENT_KINDS).optional(), q: z.string().max(100).optional(), take: z.coerce.number().int().min(1).max(200).default(100) })),
    async (c) => {
      const db = c.get('db')!;
      const { companyId } = c.get('company');
      const { kind, q, take } = c.req.valid('query');
      const docs = await db.document.findMany({
        where: { companyId, ...siteScope(c), ...(kind ? { kind } : {}), ...(q ? { filename: { contains: q, mode: 'insensitive' as const } } : {}) },
        orderBy: { createdAt: 'desc' },
        take,
        include: {
          site: { select: { name: true } },
          _count: { select: { extractions: true, activityData: true } },
          extractions: { select: { status: true } },
        },
      });
      return c.json(
        docs.map((d) => ({
          id: d.id,
          filename: d.filename,
          kind: d.kind,
          status: d.status,
          mimeType: d.mimeType,
          sizeBytes: d.sizeBytes,
          sha256: d.sha256,
          siteName: d.site?.name ?? null,
          periodStart: d.periodStart,
          periodEnd: d.periodEnd,
          createdAt: d.createdAt,
          extractions: d._count.extractions,
          pending: d.extractions.filter((e) => e.status === 'pending').length,
          activityRows: d._count.activityData,
        })),
      );
    },
  )

  .get('/documents/:id/url', requirePermission('document.read'), async (c) => {
    const db = c.get('db')!;
    const { companyId } = c.get('company');
    const doc = await db.document.findFirst({ where: { id: c.req.param('id'), companyId, ...siteScope(c) }, select: { id: true, filename: true, mimeType: true } });
    if (!doc) throw notFound('document');
    return c.json({ url: await signFileUrl(secret(c.env), 'document', doc.id, SIGNED_URL_TTL_SECONDS), filename: doc.filename, mimeType: doc.mimeType, expiresIn: SIGNED_URL_TTL_SECONDS });
  })

  .get('/meter-template.csv', requirePermission('document.read'), (c) => {
    c.header('Content-Type', 'text/csv; charset=utf-8');
    c.header('Content-Disposition', 'attachment; filename="carbonseed-meter-template.csv"');
    return c.body(METER_TEMPLATE_CSV);
  })

  /** Manual entry with required evidence → pending extraction (still needs approval). */
  .post('/manual', requirePermission('manual.create'), v('json', manualEntrySchema), async (c) => {
    const db = c.get('db')!;
    const { companyId } = c.get('company');
    const input = c.req.valid('json');
    const evidence = await db.document.findFirst({ where: { id: input.evidenceDocumentId, companyId }, select: { id: true } });
    if (!evidence) throw badRequest('evidence_required', 'Attach an evidence document from this company.');
    if (input.siteId && !(await db.site.findFirst({ where: { id: input.siteId, companyId }, select: { id: true } }))) throw badRequest('invalid_site');
    if (input.productId && !(await db.product.findFirst({ where: { id: input.productId, companyId }, select: { id: true } }))) throw badRequest('invalid_product');
    const fields = {
      kind: input.kind,
      category: input.category,
      quantity: input.quantity,
      unit: input.unit,
      costInr: input.costInr ?? null,
      periodStart: input.periodStart,
      periodEnd: input.periodEnd,
      process: input.process ?? null,
      productId: input.productId ?? null,
      dataQuality: input.dataQuality,
      note: input.note ?? null,
    };
    const ex = await db.$transaction(async (tx) => {
      const ex = await tx.extraction.create({
        data: {
          companyId,
          siteId: input.siteId ?? null,
          documentId: evidence.id,
          source: 'manual',
          provider: 'manual',
          docType: 'manual',
          fields,
          confidence: Object.fromEntries(Object.keys(fields).map((k) => [k, 1])),
          overallConfidence: 1,
          periodStart: parseIsoDate(input.periodStart),
          periodEnd: parseIsoDate(input.periodEnd),
          createdById: c.get('auth')!.user.id,
        },
      });
      await appendAudit(tx, { ...actor(c), companyId, action: 'manual.created', entityType: 'extraction', entityId: ex.id, data: { kind: input.kind, category: input.category } });
      return ex;
    });
    return c.json({ id: ex.id, status: ex.status }, 201);
  })

  .get('/jobs/:id', requirePermission('document.read'), async (c) => {
    const db = c.get('db')!;
    const { companyId } = c.get('company');
    const job = await db.job.findFirst({
      where: { id: c.req.param('id'), companyId },
      select: { id: true, type: true, status: true, attempts: true, lastError: true, result: true, createdAt: true, finishedAt: true },
    });
    if (!job) throw notFound('job');
    return c.json(job);
  });
