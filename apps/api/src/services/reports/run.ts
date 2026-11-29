import { sha256Hex } from '@carbonseed/shared';
import { appendAudit } from '../../lib/audit';
import type { JobContext } from '../../queue/handlers';
import { billInsights } from '../insights';
import { putObject, reportKey } from '../storage';
import { gatherReportData, type ReportRow } from './data';
import { brsrSupplier, cbamPack, monitoringPlan, monthlyEnergy, type GeneratedFile } from './generators';
import { verificationPack } from './pack';

const SYSTEM = { actorUserId: null, actorRole: 'system', ip: null };

function reportId(ctx: JobContext): string {
  const id = (ctx.job.payload as { reportId?: string })?.reportId;
  if (!id) throw new Error('job payload missing reportId');
  return id;
}

/** Queue handler: generate a report's files, store them in R2, mark the report ready. */
export async function runReportJob(ctx: JobContext): Promise<unknown> {
  const { db, env } = ctx;
  const report = (await db.report.findUnique({ where: { id: reportId(ctx) } })) as (ReportRow & { status: string }) | null;
  if (!report) throw new Error('report not found');
  if (report.status === 'ready') return { skipped: true };
  await db.report.update({ where: { id: report.id }, data: { status: 'running', error: null } });

  const data = await gatherReportData(db, report);
  const { periodStart: s, periodEnd: e } = report;
  let files: GeneratedFile[];
  switch (report.type) {
    case 'cbam_pack':
      files = await cbamPack(data, s, e);
      break;
    case 'monitoring_plan':
      files = await monitoringPlan(data, s, e);
      break;
    case 'brsr_supplier':
      files = await brsrSupplier(data, s, e);
      break;
    case 'monthly_energy':
      files = await monthlyEnergy(data, s, e, billInsights(data.activities, data.settings));
      break;
    case 'verification_pack':
      files = await verificationPack(db, env, data, s, e);
      break;
  }

  const stored: { name: string; r2Key: string; sha256: string; sizeBytes: number; mimeType: string }[] = [];
  for (const f of files) {
    const key = reportKey(report.companyId, report.id, f.name);
    const sha256 = await sha256Hex(f.bytes);
    await putObject(env, key, f.bytes, f.mimeType, { companyId: report.companyId, reportId: report.id, sha256 });
    stored.push({ name: f.name, r2Key: key, sha256, sizeBytes: f.bytes.byteLength, mimeType: f.mimeType });
  }
  await db.$transaction(async (tx) => {
    await tx.report.update({
      where: { id: report.id },
      data: { status: 'ready', files: stored, completedAt: new Date(), calculationRunId: data.run?.id ?? null },
    });
    await appendAudit(tx, {
      ...SYSTEM,
      companyId: report.companyId,
      action: 'report.generated',
      entityType: 'report',
      entityId: report.id,
      data: { type: report.type, files: stored.map((f) => ({ name: f.name, sha256: f.sha256 })), runId: data.run?.id ?? null },
    });
  });
  return { files: stored.length };
}

export async function failReport(ctx: JobContext, message: string): Promise<void> {
  const id = (ctx.job.payload as { reportId?: string })?.reportId;
  if (!id) return;
  await ctx.db.report.update({ where: { id }, data: { status: 'failed', error: message.slice(0, 500) } }).catch(() => undefined);
}
