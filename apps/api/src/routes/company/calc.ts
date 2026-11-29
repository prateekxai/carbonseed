import { monthKey, parseIsoDate, periodSchema } from '@carbonseed/shared';
import { Hono } from 'hono';
import { z } from 'zod';
import { actor, appendAudit } from '../../lib/audit';
import { ApiError, conflict, notFound } from '../../lib/errors';
import { v } from '../../lib/validate';
import { requirePermission, scopeWhere } from '../../middleware/company';
import { dataCompleteness } from '../../services/completeness';
import { billInsights, costTrend } from '../../services/insights';
import { buildSnapshot, fiscalYear, loadInputs, monthPeriod, runCalculation, runHash } from '../../services/runs';
import type { AppEnv } from '../../types';

const rangeQuery = z.object({ from: z.iso.date().optional(), to: z.iso.date().optional(), siteId: z.string().max(64).optional() });

function period(q: z.infer<typeof rangeQuery>) {
  const fy = fiscalYear();
  return { start: q.from ? parseIsoDate(q.from) : fy.start, end: q.to ? parseIsoDate(q.to) : fy.end, siteId: q.siteId ?? null };
}

/** Emissions, insights, overview and calculation runs. Mounted under /api/c/:companyId. */
export const calcRoutes = new Hono<AppEnv>()
  .get('/emissions', requirePermission('activity.read'), v('query', rangeQuery), async (c) => {
    const db = c.get('db')!;
    const { companyId } = c.get('company');
    const p = period(c.req.valid('query'));
    const inputs = await loadInputs(db, companyId, p, scopeWhere(c));
    const out = runCalculation(inputs);
    const docIds = [...new Set(out.lines.map((l) => l.documentId).filter(Boolean))] as string[];
    const docs = await db.document.findMany({ where: { id: { in: docIds }, companyId }, select: { id: true, filename: true } });
    const runs = await db.calculationRun.findMany({
      where: { companyId, periodStart: { lte: p.end }, periodEnd: { gte: p.start } },
      orderBy: { createdAt: 'desc' },
      take: 20,
      select: { id: true, status: true, periodStart: true, periodEnd: true, siteId: true, hash: true, createdAt: true, lockedAt: true, reviewedAt: true },
    });
    const usedFactorIds = new Set(out.lines.map((l) => l.factorId).filter(Boolean));
    const factors = inputs.factors.filter((f) => usedFactorIds.has(f.id)).map((f) => ({ id: f.id, key: f.key, name: f.name, version: f.version, value: f.value, unit: f.unit, sourceName: f.sourceName, sourceUrl: f.sourceUrl, isDemo: f.isDemo }));
    return c.json({ period: { start: p.start, end: p.end, siteId: p.siteId }, ...out, documents: Object.fromEntries(docs.map((d) => [d.id, d.filename])), factors, runs, pendingReviews: inputs.pendingReviews });
  })

  .get('/insights', requirePermission('activity.read'), v('query', rangeQuery), async (c) => {
    const db = c.get('db')!;
    const { companyId } = c.get('company');
    const p = period(c.req.valid('query'));
    const inputs = await loadInputs(db, companyId, p, scopeWhere(c));
    return c.json({
      period: { start: p.start, end: p.end },
      trend: costTrend(inputs.activities),
      insights: billInsights(inputs.activities, inputs.settings, inputs.siteContractDemand),
      settings: inputs.settings,
    });
  })

  .get('/overview', requirePermission('company.read'), async (c) => {
    const db = c.get('db')!;
    const ctx = c.get('company');
    const scope = scopeWhere(c);
    const latestOf = (kinds: ('electricity' | 'fuel')[]) =>
      db.activityData.findFirst({
        where: { companyId: ctx.companyId, supersededBy: { is: null }, kind: { in: kinds }, ...scope },
        orderBy: { periodStart: 'desc' },
        select: { periodStart: true },
      });
    // the latest month with an approved electricity bill; otherwise any energy data
    const latest = (await latestOf(['electricity'])) ?? (await latestOf(['electricity', 'fuel']));
    const month = latest ? monthPeriod(latest.periodStart) : monthPeriod(new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() - 1, 1)));
    const trendStart = new Date(Date.UTC(month.start.getUTCFullYear(), month.start.getUTCMonth() - 5, 1));
    const [monthInputs, trendInputs, completeness, pendingReviews, reminders, lockedRuns, failedJobs] = await Promise.all([
      loadInputs(db, ctx.companyId, month, scope),
      loadInputs(db, ctx.companyId, { start: trendStart, end: month.end }, scope),
      dataCompleteness(db, ctx.companyId),
      db.extraction.count({ where: { companyId: ctx.companyId, status: 'pending', ...scope } }),
      db.reminder.findMany({ where: { companyId: ctx.companyId, dismissedAt: null }, orderBy: { dueDate: 'asc' }, take: 10 }),
      db.calculationRun.findMany({ where: { companyId: ctx.companyId, status: 'locked' }, select: { periodStart: true, periodEnd: true } }),
      db.job.count({ where: { companyId: ctx.companyId, status: 'failed' } }),
    ]);
    const out = runCalculation(monthInputs);
    const trend = runCalculation(trendInputs).byMonth;
    const main = out.byProduct.find((p) => p.isMain) ?? out.byProduct[0] ?? null;
    const fuelByType = out.byCategory.filter((x) => x.category !== 'grid_electricity').map((x) => ({ category: x.category, quantity: x.quantity, unit: x.unit, costInr: x.costInr }));
    const isLocked = lockedRuns.some((r) => r.periodStart <= month.start && r.periodEnd >= month.end);
    // live compliance expiries (in case the daily cron has not run yet)
    const expiring = await db.complianceRecord.findMany({
      where: { companyId: ctx.companyId, kind: 'spcb_consent', validUntil: { lte: new Date(Date.now() + 30 * 86_400_000) } },
      select: { id: true, title: true, validUntil: true },
    });
    const actions: { code: string; count?: number; date?: string; title?: string; month?: string }[] = [];
    if (pendingReviews) actions.push({ code: 'pending_reviews', count: pendingReviews });
    for (const e of expiring) actions.push({ code: 'consent_expiring', title: e.title, date: e.validUntil!.toISOString() });
    for (const r of reminders) if (r.kind === 'pilot_end') actions.push({ code: 'pilot_ending', date: r.dueDate.toISOString() });
    for (const f of out.flags) if (f.code === 'factor_missing') actions.push({ code: 'factor_missing', title: f.category });
    const missingMonths = completeness.months.filter((m) => {
      const x = completeness.byMonth[m]!;
      return !(x.electricity && x.fuel && x.production);
    });
    if (missingMonths.length) actions.push({ code: 'data_missing', count: missingMonths.length, month: missingMonths[missingMonths.length - 1] });
    if (latest && !isLocked && !pendingReviews) actions.push({ code: 'lock_month', month: monthKey(month.start) });
    if (failedJobs) actions.push({ code: 'failed_jobs', count: failedJobs });
    return c.json({
      month: monthKey(month.start),
      hasData: !!latest,
      totals: out.totals,
      fuelByType,
      mainProduct: main,
      flags: out.flags,
      trend,
      completeness,
      actions,
      locked: isLocked,
    });
  })

  .get('/calculations', requirePermission('activity.read'), async (c) => {
    const db = c.get('db')!;
    const { companyId } = c.get('company');
    const runs = await db.calculationRun.findMany({
      where: { companyId },
      orderBy: { createdAt: 'desc' },
      take: 100,
      select: { id: true, status: true, periodStart: true, periodEnd: true, siteId: true, hash: true, createdAt: true, reviewedAt: true, lockedAt: true, outputs: true },
    });
    return c.json(
      runs.map((r) => {
        const o = r.outputs as { totals?: { scope1: number; scope2: number; total: number } };
        return { ...r, outputs: undefined, totals: o.totals ?? null };
      }),
    );
  })

  .post('/calculations', requirePermission('calc.run'), v('json', periodSchema), async (c) => {
    const db = c.get('db')!;
    const { companyId } = c.get('company');
    const input = c.req.valid('json');
    const p = { start: parseIsoDate(input.periodStart), end: parseIsoDate(input.periodEnd), siteId: input.siteId ?? null };
    if (p.siteId && !(await db.site.findFirst({ where: { id: p.siteId, companyId }, select: { id: true } }))) throw notFound('site');
    const inputs = await loadInputs(db, companyId, p);
    const outputs = runCalculation(inputs);
    const { inputSnapshot, factorVersions } = buildSnapshot(inputs, outputs);
    const record = { companyId, siteId: p.siteId, periodStart: p.start, periodEnd: p.end, inputSnapshot, factorVersions, outputs };
    const hash = await runHash(record);
    const run = await db.$transaction(async (tx) => {
      const run = await tx.calculationRun.create({
        data: {
          ...record,
          inputSnapshot: inputSnapshot as object,
          factorVersions: factorVersions as object,
          outputs: outputs as object,
          flags: outputs.flags as object,
          hash,
          createdById: c.get('auth')!.user.id,
        },
        select: { id: true, status: true, hash: true },
      });
      await appendAudit(tx, {
        ...actor(c),
        companyId,
        action: 'calculation.created',
        entityType: 'calculation_run',
        entityId: run.id,
        data: { periodStart: input.periodStart, periodEnd: input.periodEnd, hash, totals: outputs.totals, flags: outputs.flags.map((f) => f.code) },
      });
      return run;
    });
    return c.json(run, 201);
  })

  .get('/calculations/:id', requirePermission('activity.read'), async (c) => {
    const db = c.get('db')!;
    const { companyId } = c.get('company');
    const run = await db.calculationRun.findFirst({ where: { id: c.req.param('id'), companyId } });
    if (!run) throw notFound('calculation');
    const recomputed = await runHash(run);
    return c.json({ ...run, outputs: run.outputs as unknown as ReturnType<typeof runCalculation>, hashValid: recomputed === run.hash });
  })

  .post('/calculations/:id/review', requirePermission('calc.review'), async (c) => {
    const db = c.get('db')!;
    const { companyId } = c.get('company');
    const id = c.req.param('id');
    await db.$transaction(async (tx) => {
      const r = await tx.calculationRun.updateMany({ where: { id, companyId, status: 'draft' }, data: { status: 'reviewed', reviewedById: c.get('auth')!.user.id, reviewedAt: new Date() } });
      if (r.count !== 1) throw conflict('invalid_state', 'Only draft runs can be marked reviewed.');
      await appendAudit(tx, { ...actor(c), companyId, action: 'calculation.reviewed', entityType: 'calculation_run', entityId: id });
    });
    return c.json({ ok: true });
  })

  /** Lock a reviewed run. Refused while any extraction for the period is still pending review. */
  .post('/calculations/:id/lock', requirePermission('calc.lock'), async (c) => {
    const db = c.get('db')!;
    const { companyId } = c.get('company');
    const id = c.req.param('id');
    const run = await db.calculationRun.findFirst({ where: { id, companyId } });
    if (!run) throw notFound('calculation');
    if (run.status !== 'reviewed') throw conflict('invalid_state', 'Mark the run as reviewed before locking it.');
    const open = await db.extraction.count({ where: { companyId, status: 'pending', periodStart: { lte: run.periodEnd }, periodEnd: { gte: run.periodStart } } });
    if (open > 0) throw new ApiError(409, 'reviews_open', `This period still has ${open} document(s) waiting for review. Approve or reject them before locking.`);
    if ((await runHash(run)) !== run.hash) throw new ApiError(409, 'hash_mismatch', 'Run contents do not match the stored hash.');
    // the data must not have changed since the run was created
    const inputs = await loadInputs(db, companyId, { start: run.periodStart, end: run.periodEnd, siteId: run.siteId });
    const current = buildSnapshot(inputs, runCalculation(inputs)).inputSnapshot.map((a) => a.id).sort().join(',');
    const snap = (run.inputSnapshot as { id: string }[]).map((a) => a.id).sort().join(',');
    if (current !== snap) throw new ApiError(409, 'stale_run', 'Approved data changed after this run was created. Run the calculation again, then lock the new run.');
    await db.$transaction(async (tx) => {
      const r = await tx.calculationRun.updateMany({ where: { id, status: 'reviewed' }, data: { status: 'locked', lockedById: c.get('auth')!.user.id, lockedAt: new Date() } });
      if (r.count !== 1) throw conflict('invalid_state');
      await appendAudit(tx, { ...actor(c), companyId, action: 'calculation.locked', entityType: 'calculation_run', entityId: id, data: { hash: run.hash } });
    });
    return c.json({ ok: true });
  });
