import { type FieldMap } from '@carbonseed/shared';
import { appendAudit } from '../lib/audit';
import { summariseMeterCsv } from '../parsers/csv';
import { parseTallyExcel, parseTallyXml, type TallyPreset } from '../parsers/tally';
import { getProvider } from '../providers/mock';
import { getObjectBytes } from '../services/storage';
import { registerHandler, type JobContext } from './handlers';
import { runReportJob, failReport } from '../services/reports/run';

const SYSTEM = { actorUserId: null, actorRole: 'system', ip: null };
const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

function payloadDocId(ctx: JobContext): string {
  const id = (ctx.job.payload as { documentId?: string })?.documentId;
  if (!id) throw new Error('job payload missing documentId');
  return id;
}

/** AI extraction (MockProvider) for bills and invoices. */
async function extractionJob(ctx: JobContext) {
  const { db, env } = ctx;
  const doc = await db.document.findUnique({ where: { id: payloadDocId(ctx) }, include: { site: true } });
  if (!doc) throw new Error('document not found');
  if (doc.kind !== 'electricity_bill' && doc.kind !== 'fuel_invoice') throw new Error(`not extractable: ${doc.kind}`);
  const existing = await db.extraction.findFirst({ where: { documentId: doc.id, source: 'ai' }, select: { id: true } });
  if (existing) return { extractionId: existing.id, skipped: true };
  await db.document.update({ where: { id: doc.id }, data: { status: 'processing' } });
  const bytes = await getObjectBytes(env, doc.r2Key);
  const out = await getProvider().extract({
    documentId: doc.id,
    filename: doc.filename,
    mimeType: doc.mimeType,
    sizeBytes: doc.sizeBytes,
    sha256: doc.sha256,
    kind: doc.kind,
    periodStart: iso(doc.periodStart),
    periodEnd: iso(doc.periodEnd),
    site: doc.site
      ? { discom: doc.site.discom, consumerNumber: doc.site.consumerNumber, tariffCategory: doc.site.tariffCategory, contractDemandKva: doc.site.contractDemandKva }
      : null,
    bytes,
  });
  const values = Object.values(out.confidence);
  const ex = await db.$transaction(async (tx) => {
    const ex = await tx.extraction.create({
      data: {
        companyId: doc.companyId,
        siteId: doc.siteId,
        documentId: doc.id,
        source: 'ai',
        provider: out.provider,
        docType: out.docType,
        fields: out.fields,
        confidence: out.confidence,
        overallConfidence: values.length ? Math.min(...values) : 0,
        periodStart: out.fields.periodStart ? new Date(`${out.fields.periodStart}T00:00:00Z`) : null,
        periodEnd: out.fields.periodEnd ? new Date(`${out.fields.periodEnd}T00:00:00Z`) : null,
        createdById: doc.uploadedById,
      },
    });
    await tx.document.update({ where: { id: doc.id }, data: { status: 'extracted' } });
    await appendAudit(tx, { ...SYSTEM, companyId: doc.companyId, action: 'extraction.created', entityType: 'extraction', entityId: ex.id, data: { documentId: doc.id, provider: out.provider, docType: out.docType } });
    return ex;
  });
  return { extractionId: ex.id };
}

async function markDocFailed(ctx: JobContext, message: string) {
  const id = (ctx.job.payload as { documentId?: string })?.documentId;
  if (id) await ctx.db.document.update({ where: { id }, data: { status: 'failed' } }).catch(() => undefined);
  if (ctx.job.companyId) {
    await ctx.db.$transaction((tx) =>
      appendAudit(tx, { ...SYSTEM, companyId: ctx.job.companyId, action: 'job.failed', entityType: 'job', entityId: ctx.job.id, data: { type: ctx.job.type, message: message.slice(0, 300) } }),
    );
  }
}

async function loadTallyPreset(ctx: JobContext): Promise<TallyPreset> {
  const t = await ctx.db.template.findFirst({ where: { kind: 'tally_ledger_preset', isActive: true }, orderBy: { version: 'desc' } });
  const data = (t?.data ?? null) as TallyPreset | null;
  if (!data?.rules?.length) throw new Error('No active Tally ledger preset template');
  return data;
}

/** Tally XML / Excel import → one pending extraction per energy-relevant voucher entry. */
async function tallyJob(ctx: JobContext) {
  const { db, env } = ctx;
  const doc = await db.document.findUnique({ where: { id: payloadDocId(ctx) } });
  if (!doc) throw new Error('document not found');
  const bytes = await getObjectBytes(env, doc.r2Key);
  if (!bytes) throw new Error('file missing from storage');
  const preset = await loadTallyPreset(ctx);
  const isXml = doc.mimeType.includes('xml') || doc.filename.toLowerCase().endsWith('.xml');
  const parsed = isXml ? parseTallyXml(new TextDecoder().decode(bytes), preset) : parseTallyExcel(bytes, preset);
  const already = await db.extraction.count({ where: { documentId: doc.id } });
  if (already) return { skipped: true, extractions: already };
  await db.$transaction(async (tx) => {
    for (const e of parsed.entries) {
      const fields: FieldMap = {
        voucherNumber: e.voucherNumber,
        voucherDate: e.voucherDate,
        voucherType: e.voucherType,
        ledgerName: e.ledgerName,
        stockItem: e.stockItem,
        category: e.category,
        quantity: e.quantity,
        unit: e.unit,
        amount: e.amount,
        periodStart: e.periodStart,
        periodEnd: e.periodEnd,
      };
      const confidence = Object.fromEntries(Object.keys(fields).map((k) => [k, k === 'quantity' && e.quantity === null ? 0 : k === 'category' ? 0.9 : 1]));
      await tx.extraction.create({
        data: {
          companyId: doc.companyId,
          siteId: doc.siteId,
          documentId: doc.id,
          source: 'tally',
          provider: 'tally-parser',
          docType: 'tally_voucher',
          fields,
          confidence,
          overallConfidence: Math.min(...Object.values(confidence)),
          periodStart: new Date(`${e.periodStart}T00:00:00Z`),
          periodEnd: new Date(`${e.periodEnd}T00:00:00Z`),
          createdById: doc.uploadedById,
        },
      });
    }
    await tx.document.update({ where: { id: doc.id }, data: { status: 'extracted' } });
    await appendAudit(tx, {
      ...SYSTEM,
      companyId: doc.companyId,
      action: 'tally.imported',
      entityType: 'document',
      entityId: doc.id,
      data: { vouchers: parsed.vouchers, matched: parsed.entries.length },
    });
  });
  return { vouchers: parsed.vouchers, matched: parsed.entries.length };
}

/** Meter CSV → MeterImport + one pending extraction per meter per month. */
async function meterJob(ctx: JobContext) {
  const { db, env } = ctx;
  const doc = await db.document.findUnique({ where: { id: payloadDocId(ctx) } });
  if (!doc) throw new Error('document not found');
  const bytes = await getObjectBytes(env, doc.r2Key);
  if (!bytes) throw new Error('file missing from storage');
  if (await db.meterImport.findFirst({ where: { documentId: doc.id }, select: { id: true } })) return { skipped: true };
  const { summaries, errors, rowCount } = summariseMeterCsv(new TextDecoder().decode(bytes));
  const result = await db.$transaction(async (tx) => {
    const mi = await tx.meterImport.create({
      data: {
        companyId: doc.companyId,
        siteId: doc.siteId,
        documentId: doc.id,
        rowCount,
        periodStart: summaries[0] ? new Date(`${summaries[0].periodStart}T00:00:00Z`) : null,
        periodEnd: summaries.length ? new Date(`${summaries[summaries.length - 1]!.periodEnd}T00:00:00Z`) : null,
        status: errors.length ? (summaries.length ? 'parsed_with_errors' : 'failed') : 'parsed',
        errors: errors as object,
        createdById: doc.uploadedById,
      },
    });
    for (const s of summaries) {
      const fields: FieldMap = {
        meterId: s.meterId,
        periodStart: s.periodStart,
        periodEnd: s.periodEnd,
        unitsKwh: s.unitsKwh,
        maxDemandKva: s.maxDemandKva,
        powerFactor: s.powerFactor,
        rowCount: s.rowCount,
      };
      const c = errors.length ? 0.8 : 1;
      await tx.extraction.create({
        data: {
          companyId: doc.companyId,
          siteId: doc.siteId,
          documentId: doc.id,
          meterImportId: mi.id,
          source: 'meter_csv',
          provider: 'csv-parser',
          docType: 'meter_summary',
          fields,
          confidence: Object.fromEntries(Object.keys(fields).map((k) => [k, c])),
          overallConfidence: c,
          periodStart: new Date(`${s.periodStart}T00:00:00Z`),
          periodEnd: new Date(`${s.periodEnd}T00:00:00Z`),
          createdById: doc.uploadedById,
        },
      });
    }
    await tx.document.update({ where: { id: doc.id }, data: { status: summaries.length ? 'extracted' : 'failed' } });
    await appendAudit(tx, {
      ...SYSTEM,
      companyId: doc.companyId,
      action: 'meter.imported',
      entityType: 'meter_import',
      entityId: mi.id,
      data: { rows: rowCount, summaries: summaries.length, errors: errors.length },
    });
    return { meterImportId: mi.id, summaries: summaries.length, errors: errors.length };
  });
  return result;
}

let registered = false;
export function registerJobHandlers() {
  if (registered) return;
  registered = true;
  registerHandler('extraction', extractionJob, markDocFailed);
  registerHandler('tally_import', tallyJob, markDocFailed);
  registerHandler('meter_import', meterJob, markDocFailed);
  registerHandler('report', runReportJob, failReport);
}
