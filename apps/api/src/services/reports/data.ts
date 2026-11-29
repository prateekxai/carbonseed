import * as XLSX from 'xlsx';
import type { Db } from '../../lib/db';
import type { CalcOutput } from '../calc';
import { buildSnapshot, loadInputs, runCalculation } from '../runs';

export interface ReportRow {
  id: string;
  companyId: string;
  type: 'cbam_pack' | 'monitoring_plan' | 'brsr_supplier' | 'monthly_energy' | 'verification_pack';
  periodStart: Date;
  periodEnd: Date;
  calculationRunId: string | null;
}

export type FactorVersion = ReturnType<typeof buildSnapshot>['factorVersions'][number];

/** Everything a report needs, loaded once. Uses the chosen (or latest locked) run when there is one. */
export async function gatherReportData(db: Db, report: ReportRow) {
  const company = await db.company.findUniqueOrThrow({
    where: { id: report.companyId },
    include: {
      sites: { orderBy: { createdAt: 'asc' } },
      products: { orderBy: [{ isMain: 'desc' }, { createdAt: 'asc' }] },
      memberships: { include: { user: { select: { name: true, email: true } } } },
    },
  });
  const run =
    (report.calculationRunId
      ? await db.calculationRun.findFirst({ where: { id: report.calculationRunId, companyId: report.companyId } })
      : null) ??
    (await db.calculationRun.findFirst({
      where: { companyId: report.companyId, status: 'locked', periodStart: report.periodStart, periodEnd: report.periodEnd },
      orderBy: { lockedAt: 'desc' },
    }));
  const inputs = await loadInputs(db, report.companyId, { start: report.periodStart, end: report.periodEnd, siteId: run?.siteId ?? null });
  const live = runCalculation(inputs);
  const outputs: CalcOutput = run ? (run.outputs as unknown as CalcOutput) : live;
  const factorVersions: FactorVersion[] = run ? (run.factorVersions as unknown as FactorVersion[]) : buildSnapshot(inputs, live).factorVersions;
  const docIds = [...new Set(inputs.activities.map((a) => a.documentId).filter(Boolean))] as string[];
  const documents = await db.document.findMany({ where: { id: { in: docIds }, companyId: report.companyId } });
  const templates = await db.template.findMany({ where: { isActive: true }, orderBy: { version: 'desc' } });
  const tpl = <T>(kind: string): T | null => (templates.find((t) => t.kind === kind)?.data as T) ?? null;
  return {
    company,
    run: run ? { id: run.id, status: run.status, hash: run.hash, lockedAt: run.lockedAt, createdAt: run.createdAt } : null,
    outputs,
    factorVersions,
    activities: inputs.activities,
    settings: inputs.settings,
    documents,
    pendingReviews: inputs.pendingReviews,
    cbamMapping: tpl<{ note: string; columns: { header: string; field: string }[] }>('cbam_column_mapping'),
    reportTemplates: tpl<Record<string, { title?: string; disclaimer?: string; watermark?: string; sections?: string[]; readme?: string }>>('report_template') ?? {},
  };
}

export type ReportData = Awaited<ReturnType<typeof gatherReportData>>;

export const ymd = (d: Date | string | null | undefined) => (d ? (typeof d === 'string' ? d.slice(0, 10) : d.toISOString().slice(0, 10)) : '');
export const r = (n: number | null | undefined, digits = 3) => (n === null || n === undefined || !Number.isFinite(n) ? null : Math.round(n * 10 ** digits) / 10 ** digits);

export function periodLabel(d: ReportData['company'] | null, start: Date, end: Date) {
  return `${ymd(start)} to ${ymd(end)}${d ? ` · ${d.name}` : ''}`;
}

export function runNote(data: ReportData): string {
  if (!data.run) return 'Based on live approved data — no locked calculation run for this exact period.';
  return `Calculation run ${data.run.id} (${data.run.status}), SHA-256 ${data.run.hash}.`;
}

/** Build an .xlsx from sheets of rows (SheetJS, Workers-compatible). */
export function workbook(sheets: { name: string; rows: (string | number | null | undefined)[][]; widths?: number[] }[]): Uint8Array {
  const wb = XLSX.utils.book_new();
  for (const s of sheets) {
    const ws = XLSX.utils.aoa_to_sheet(s.rows.map((row) => row.map((c) => (c === undefined ? null : c))));
    if (s.widths) ws['!cols'] = s.widths.map((w) => ({ wch: w }));
    XLSX.utils.book_append_sheet(wb, ws, s.name.slice(0, 31));
  }
  return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx', compression: true }) as ArrayBuffer);
}

export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
