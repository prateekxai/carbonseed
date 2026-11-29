import { canonicalJson, companySettingsSchema, monthBounds, sha256Hex } from '@carbonseed/shared';
import type { Tx } from '../lib/audit';
import type { Db } from '../lib/db';
import { calculate, type CalcActivity, type CalcFactor, type CalcOutput, type Flag } from './calc';

export interface Period {
  start: Date;
  end: Date;
  siteId?: string | null;
}

export interface Scope {
  siteId?: string;
  periodStart?: { gte: Date };
  periodEnd?: { lte: Date };
}

/** Current (non-superseded) approved activity data overlapping the period, plus factors and products. */
export async function loadInputs(db: Db | Tx, companyId: string, p: Period, scope: Scope = {}) {
  const [company, activities, factors, products, pendingReviews] = await Promise.all([
    db.company.findUniqueOrThrow({ where: { id: companyId }, select: { isDemo: true, settings: true, sites: { select: { id: true, contractDemandKva: true } } } }),
    db.activityData.findMany({
      where: {
        companyId,
        supersededBy: { is: null },
        periodStart: { gte: scope.periodStart && scope.periodStart.gte > p.start ? scope.periodStart.gte : p.start, lte: p.end },
        ...(scope.periodEnd ? { periodEnd: scope.periodEnd } : {}),
        ...(p.siteId ? { siteId: p.siteId } : scope.siteId ? { siteId: scope.siteId } : {}),
      },
      orderBy: [{ periodStart: 'asc' }, { id: 'asc' }],
    }),
    db.emissionFactor.findMany({ orderBy: [{ key: 'asc' }, { validFrom: 'desc' }] }),
    db.product.findMany({ where: { companyId }, select: { id: true, name: true, cnCode: true, isMain: true } }),
    db.extraction.count({ where: { companyId, status: 'pending', periodStart: { lte: p.end }, periodEnd: { gte: p.start } } }),
  ]);
  const calcActivities: CalcActivity[] = activities.map((a) => ({
    id: a.id,
    kind: a.kind,
    category: a.category,
    quantity: a.quantity,
    unit: a.unit,
    costInr: a.costInr,
    periodStart: a.periodStart,
    periodEnd: a.periodEnd,
    process: a.process,
    productId: a.productId,
    siteId: a.siteId,
    dataQuality: a.dataQuality,
    documentId: a.documentId,
    meta: a.meta,
  }));
  const calcFactors: CalcFactor[] = factors.map((f) => ({ ...f }));
  return {
    isDemo: company.isDemo,
    settings: companySettingsSchema.parse(company.settings ?? {}),
    siteContractDemand: new Map(company.sites.filter((s) => s.contractDemandKva).map((s) => [s.id, s.contractDemandKva!])),
    activities: calcActivities,
    factors: calcFactors,
    products,
    pendingReviews,
  };
}

export function runCalculation(inputs: Awaited<ReturnType<typeof loadInputs>>): CalcOutput {
  const out = calculate({ activities: inputs.activities, factors: inputs.factors, products: inputs.products, isDemo: inputs.isDemo });
  if (inputs.pendingReviews > 0) out.flags.unshift({ code: 'pending_reviews', severity: 'warning', count: inputs.pendingReviews } satisfies Flag);
  return out;
}

/** Snapshot used for the run hash: exactly what went in and what came out. */
export function buildSnapshot(inputs: Awaited<ReturnType<typeof loadInputs>>, out: CalcOutput) {
  const used = new Set(out.lines.map((l) => l.factorId).filter(Boolean));
  const inputSnapshot = inputs.activities.map((a) => ({
    id: a.id,
    kind: a.kind,
    category: a.category,
    quantity: a.quantity,
    unit: a.unit,
    costInr: a.costInr,
    periodStart: a.periodStart.toISOString().slice(0, 10),
    periodEnd: a.periodEnd.toISOString().slice(0, 10),
    process: a.process,
    productId: a.productId,
    siteId: a.siteId,
    dataQuality: a.dataQuality,
    documentId: a.documentId,
  }));
  const factorVersions = inputs.factors
    .filter((f) => used.has(f.id))
    .map((f) => ({ id: f.id, key: f.key, name: f.name, version: f.version, value: f.value, unit: f.unit, activityUnit: f.activityUnit, scope: f.scope, sourceName: f.sourceName, sourceUrl: f.sourceUrl, isDemo: f.isDemo, validFrom: f.validFrom.toISOString().slice(0, 10) }));
  return { inputSnapshot, factorVersions };
}

export async function runHash(r: { companyId: string; siteId: string | null; periodStart: Date; periodEnd: Date; inputSnapshot: unknown; factorVersions: unknown; outputs: unknown }) {
  return sha256Hex(
    canonicalJson({
      companyId: r.companyId,
      siteId: r.siteId,
      periodStart: r.periodStart.toISOString().slice(0, 10),
      periodEnd: r.periodEnd.toISOString().slice(0, 10),
      inputSnapshot: r.inputSnapshot,
      factorVersions: r.factorVersions,
      outputs: r.outputs,
    }),
  );
}

/** Default period: Indian fiscal year containing `d` (1 April – 31 March). */
export function fiscalYear(d = new Date()): Period {
  const y = d.getUTCMonth() >= 3 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
  return { start: new Date(Date.UTC(y, 3, 1)), end: new Date(Date.UTC(y + 1, 2, 31)) };
}

export function monthPeriod(d: Date): Period {
  const { start, end } = monthBounds(d);
  return { start, end };
}
