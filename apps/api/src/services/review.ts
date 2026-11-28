import {
  DOC_FIELDS,
  applyEdits,
  coerceField,
  extractionToActivities,
  missingRequired,
  parseIsoDate,
  type DocType,
  type FieldMap,
} from '@carbonseed/shared';
import { appendAudit, type AuditInput, type Tx } from '../lib/audit';
import type { Db } from '../lib/db';
import { ApiError, badRequest, conflict, notFound } from '../lib/errors';

/** 409 when a locked calculation run covers any part of the period. */
export async function assertPeriodOpen(db: Tx, companyId: string, start: Date, end: Date): Promise<void> {
  const locked = await db.calculationRun.findFirst({
    where: { companyId, status: 'locked', periodStart: { lte: end }, periodEnd: { gte: start } },
    select: { id: true, periodStart: true, periodEnd: true },
  });
  if (locked) {
    throw new ApiError(
      409,
      'period_locked',
      `This period is locked by calculation run ${locked.id.slice(0, 8)} (${locked.periodStart.toISOString().slice(0, 10)} – ${locked.periodEnd.toISOString().slice(0, 10)}).`,
    );
  }
}

export interface ApproveInput {
  edits: { field: string; value: string | number | null; reason: string }[];
  siteId?: string;
}

type Actor = Pick<AuditInput, 'actorUserId' | 'actorRole' | 'ip'>;

const sourceFor = (source: string, docType: string) =>
  source === 'ai' ? (docType === 'electricity_bill' ? 'bill' : 'invoice') : source === 'meter_csv' ? 'meter_csv' : source;

/**
 * Approve an extraction: record each edit as a Correction (the original fields are never changed),
 * then create activity data from the effective values. Runs in one transaction with its audit event.
 */
export async function approveExtraction(db: Db, companyId: string, extractionId: string, input: ApproveInput, actor: Actor) {
  const ex = await db.extraction.findFirst({ where: { id: extractionId, companyId }, include: { document: { select: { siteId: true } } } });
  if (!ex) throw notFound('extraction');
  if (ex.status !== 'pending') throw conflict('already_reviewed', 'This extraction has already been reviewed.');
  const docType = ex.docType as DocType;
  const defs = DOC_FIELDS[docType];
  if (!defs) throw badRequest('unknown_doc_type');

  const original = (ex.fields ?? {}) as FieldMap;
  const edits = input.edits.map((e) => {
    const def = defs.find((d) => d.key === e.field);
    if (!def) throw badRequest('unknown_field', `Unknown field ${e.field}`);
    const value = coerceField(def, e.value);
    if (value === undefined) throw badRequest('invalid_value', `Invalid value for ${e.field}`);
    return { field: e.field, value, reason: e.reason };
  });
  const effective = applyEdits(original, edits);
  const missing = missingRequired(docType, effective);
  if (missing.length) throw badRequest('missing_fields', `Fill in: ${missing.join(', ')}`, missing);

  const siteId = input.siteId ?? ex.siteId ?? ex.document?.siteId ?? null;
  if (siteId && !(await db.site.findFirst({ where: { id: siteId, companyId }, select: { id: true } }))) throw badRequest('invalid_site');

  const drafts = extractionToActivities(docType, effective);
  for (const d of drafts) {
    if (d.productId && !(await db.product.findFirst({ where: { id: d.productId, companyId }, select: { id: true } }))) {
      throw badRequest('invalid_product', 'Product not found for this company.');
    }
  }

  return db.$transaction(async (tx) => {
    for (const d of drafts) await assertPeriodOpen(tx, companyId, parseIsoDate(d.periodStart), parseIsoDate(d.periodEnd));
    const claimed = await tx.extraction.updateMany({
      where: { id: ex.id, status: 'pending' },
      data: { status: 'approved', reviewerId: actor.actorUserId, reviewedAt: new Date(), siteId },
    });
    if (claimed.count !== 1) throw conflict('already_reviewed', 'This extraction has already been reviewed.');
    for (const e of edits) {
      await tx.correction.create({
        data: {
          companyId,
          extractionId: ex.id,
          field: e.field,
          oldValue: (original[e.field] ?? null) as never,
          newValue: e.value as never,
          reason: e.reason,
          userId: actor.actorUserId!,
        },
      });
    }
    const activityIds: string[] = [];
    for (const d of drafts) {
      const row = await tx.activityData.create({
        data: {
          companyId,
          siteId,
          kind: d.kind,
          category: d.category,
          quantity: d.quantity,
          unit: d.unit,
          costInr: d.costInr,
          periodStart: parseIsoDate(d.periodStart),
          periodEnd: parseIsoDate(d.periodEnd),
          process: d.process,
          productId: d.productId,
          documentId: ex.documentId,
          extractionId: ex.id,
          source: sourceFor(ex.source, ex.docType),
          dataQuality: d.dataQuality,
          meta: d.meta as object,
          createdById: ex.createdById,
          approvedById: actor.actorUserId,
        },
        select: { id: true },
      });
      activityIds.push(row.id);
    }
    await tx.company.update({ where: { id: companyId }, data: { lastActivityAt: new Date() } });
    await appendAudit(tx, {
      ...actor,
      companyId,
      action: 'extraction.approved',
      entityType: 'extraction',
      entityId: ex.id,
      data: { docType, edits: edits.map((e) => ({ field: e.field, reason: e.reason })), activityIds },
    });
    return { activityIds };
  });
}

export async function rejectExtraction(db: Db, companyId: string, extractionId: string, reason: string, actor: Actor) {
  return db.$transaction(async (tx) => {
    const r = await tx.extraction.updateMany({
      where: { id: extractionId, companyId, status: 'pending' },
      data: { status: 'rejected', reviewerId: actor.actorUserId, reviewedAt: new Date(), rejectReason: reason },
    });
    if (r.count !== 1) throw conflict('already_reviewed', 'This extraction has already been reviewed or does not exist.');
    await appendAudit(tx, { ...actor, companyId, action: 'extraction.rejected', entityType: 'extraction', entityId: extractionId, data: { reason } });
  });
}

/** Correct approved activity data without editing it: insert a superseding row plus Correction rows. */
export async function correctActivity(
  db: Db,
  companyId: string,
  activityId: string,
  input: { quantity?: number; costInr?: number; periodStart?: string; periodEnd?: string; reason: string },
  actor: Actor,
) {
  const old = await db.activityData.findFirst({ where: { id: activityId, companyId }, include: { supersededBy: { select: { id: true } } } });
  if (!old) throw notFound('activity');
  if (old.supersededBy) throw conflict('already_superseded', 'This row has already been corrected; correct the latest version.');
  const changes: { field: string; from: unknown; to: unknown }[] = [];
  const next = {
    quantity: input.quantity ?? old.quantity,
    costInr: input.costInr ?? old.costInr,
    periodStart: input.periodStart ? parseIsoDate(input.periodStart) : old.periodStart,
    periodEnd: input.periodEnd ? parseIsoDate(input.periodEnd) : old.periodEnd,
  };
  if (next.quantity !== old.quantity) changes.push({ field: 'quantity', from: old.quantity, to: next.quantity });
  if (next.costInr !== old.costInr) changes.push({ field: 'costInr', from: old.costInr, to: next.costInr });
  if (next.periodStart.getTime() !== old.periodStart.getTime()) changes.push({ field: 'periodStart', from: old.periodStart, to: next.periodStart });
  if (next.periodEnd.getTime() !== old.periodEnd.getTime()) changes.push({ field: 'periodEnd', from: old.periodEnd, to: next.periodEnd });
  if (!changes.length) throw badRequest('no_changes', 'Nothing changed.');
  if (next.periodStart > next.periodEnd) throw badRequest('period_order');

  return db.$transaction(async (tx) => {
    await assertPeriodOpen(tx, companyId, old.periodStart, old.periodEnd);
    await assertPeriodOpen(tx, companyId, next.periodStart, next.periodEnd);
    const row = await tx.activityData.create({
      data: {
        companyId,
        siteId: old.siteId,
        kind: old.kind,
        category: old.category,
        quantity: next.quantity,
        unit: old.unit,
        costInr: next.costInr,
        periodStart: next.periodStart,
        periodEnd: next.periodEnd,
        process: old.process,
        productId: old.productId,
        documentId: old.documentId,
        extractionId: old.extractionId,
        source: old.source,
        dataQuality: old.dataQuality,
        meta: old.meta as object,
        supersedesId: old.id,
        createdById: actor.actorUserId,
        approvedById: actor.actorUserId,
      },
      select: { id: true },
    });
    for (const ch of changes) {
      await tx.correction.create({
        data: {
          companyId,
          activityDataId: old.id,
          field: ch.field,
          oldValue: (ch.from instanceof Date ? ch.from.toISOString().slice(0, 10) : ch.from) as never,
          newValue: (ch.to instanceof Date ? ch.to.toISOString().slice(0, 10) : ch.to) as never,
          reason: input.reason,
          userId: actor.actorUserId!,
        },
      });
    }
    await appendAudit(tx, {
      ...actor,
      companyId,
      action: 'activity.corrected',
      entityType: 'activity_data',
      entityId: old.id,
      data: { newId: row.id, changes: changes.map((c) => c.field), reason: input.reason },
    });
    return { id: row.id };
  });
}
