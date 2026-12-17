'use client';

import { useCallback, useEffect, useState } from 'react';
import { api, downloadCsv, openPrintable, withFactory } from '@/lib/api';
import { fmtDateTime, fmtNum, fmtPct, istToday } from '@/lib/format';
import { Badge, Button, Card, CardHeader, ChangePill, Field, inputCls, Notice, Spinner, useToast } from '../ui';
import type { TabProps } from '../IndustryWorkspace';

type Kind = 'daily' | 'weekly' | 'monthly' | 'annual';

interface ReportJson {
  title: string;
  period: { label: string; start: string; end: string; in_progress: boolean };
  summary: { scope1_t: number; scope2_t: number | null; total_t: number; change_pct: number | null; threshold_pct: number | null; previous_period_label: string; scope2_note: string | null };
  compliance: { status?: string; annual_limit_t?: number; projected_utilisation_pct?: number; utilisation_pct?: number } | null;
  nodes: { name: string; co2_t: number; share_pct: number; data_availability_pct: number }[];
  alerts: unknown[];
}

const META: Record<Kind, { title: string; desc: string }> = {
  daily: { title: 'Daily report', desc: 'One day of chimney emissions, hour by hour, compared with the previous day.' },
  weekly: { title: 'Weekly report', desc: 'Monday–Sunday totals per device and per day, compared with the previous week.' },
  monthly: { title: 'Monthly report', desc: 'Scope 1 + Scope 2 for a calendar month, day-wise, with pro-rata limit check.' },
  annual: { title: 'Annual compliance report', desc: 'Financial-year (Apr–Mar) Scope 1 + Scope 2 by month, limit status, alerts and declaration.' },
};

function daysAgo(n: number) {
  const d = new Date(istToday() + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}

function defaults(): Record<Kind, string> {
  const today = istToday();
  const dow = (new Date(today + 'T00:00:00Z').getUTCDay() + 6) % 7; // 0 = Monday
  const [y, m] = today.split('-').map(Number);
  const lastMonth = new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7);
  return { daily: daysAgo(1), weekly: daysAgo(dow + 7), monthly: lastMonth, annual: String(m >= 4 ? y : y - 1) };
}

function anchorFor(kind: Kind, v: string) {
  if (kind === 'monthly') return `${v}-01`;
  if (kind === 'annual') {
    const y = Number(v);
    const today = istToday();
    const end = `${y + 1}-03-31`;
    return end < today ? end : today;
  }
  return v;
}

export function ReportsTab({ factoryId }: TabProps) {
  const [sel, setSel] = useState<Record<Kind, string>>(defaults);
  const [preview, setPreview] = useState<Partial<Record<Kind, ReportJson | 'loading' | string>>>({});
  const [history, setHistory] = useState<any[] | null>(null);
  const [busy, setBusy] = useState('');
  const toast = useToast();

  const path = (kind: Kind, format: string) => withFactory(`/reports/${kind}?date=${anchorFor(kind, sel[kind])}&format=${format}`, factoryId);

  const loadHistory = useCallback(() => {
    api<any[]>(withFactory('/reports/history', factoryId)).then(setHistory).catch(() => setHistory([]));
  }, [factoryId]);
  useEffect(loadHistory, [loadHistory]);

  const loadPreview = useCallback(async (kind: Kind) => {
    setPreview((p) => ({ ...p, [kind]: 'loading' }));
    try {
      const r = await api<ReportJson>(path(kind, 'json'));
      setPreview((p) => ({ ...p, [kind]: r }));
      loadHistory();
    } catch (e: any) {
      setPreview((p) => ({ ...p, [kind]: e.message }));
    }
  }, [sel, factoryId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { (['daily', 'weekly', 'monthly', 'annual'] as Kind[]).forEach(loadPreview); }, [factoryId]); // eslint-disable-line react-hooks/exhaustive-deps

  const pdf = async (kind: Kind) => {
    setBusy(kind + 'pdf');
    try { await openPrintable(path(kind, 'html')); loadHistory(); } catch (e: any) { toast(e.message); } finally { setBusy(''); }
  };
  const csv = async (kind: Kind) => {
    setBusy(kind + 'csv');
    try { await downloadCsv(path(kind, 'csv'), `carbonseed-${kind}-${anchorFor(kind, sel[kind])}.csv`); loadHistory(); } catch (e: any) { toast(e.message); } finally { setBusy(''); }
  };

  const fyOptions = (() => {
    const t = istToday(); const y = Number(t.slice(0, 4)); const m = Number(t.slice(5, 7));
    const cur = m >= 4 ? y : y - 1;
    return [cur, cur - 1, cur - 2];
  })();

  return (
    <div className="space-y-6">
      <div className="grid md:grid-cols-2 gap-6">
        {(['daily', 'weekly', 'monthly', 'annual'] as Kind[]).map((kind) => {
          const p = preview[kind];
          return (
            <Card key={kind} className={`p-6 ${kind === 'annual' ? 'ring-1 ring-accent-green/30' : ''}`}>
              <CardHeader title={META[kind].title} subtitle={META[kind].desc} right={kind === 'annual' ? <Badge tone="green">Compliance</Badge> : undefined} />
              <div className="flex items-end gap-2 mb-4">
                <div className="flex-1">
                  <Field label={kind === 'daily' ? 'Date' : kind === 'weekly' ? 'Any day in the week' : kind === 'monthly' ? 'Month' : 'Financial year'}>
                    {kind === 'annual' ? (
                      <select className={inputCls} value={sel.annual} onChange={(e) => setSel((s) => ({ ...s, annual: e.target.value }))}>
                        {fyOptions.map((y) => <option key={y} value={y}>FY {y}-{String(y + 1).slice(2)}</option>)}
                      </select>
                    ) : (
                      <input className={inputCls} type={kind === 'monthly' ? 'month' : 'date'} value={sel[kind]}
                        max={kind === 'monthly' ? istToday().slice(0, 7) : istToday()}
                        onChange={(e) => setSel((s) => ({ ...s, [kind]: e.target.value }))} />
                    )}
                  </Field>
                </div>
                <Button onClick={() => loadPreview(kind)}>Preview</Button>
              </div>

              <div className="rounded-xl bg-surface-muted p-4 min-h-[120px]">
                {p === 'loading' || p === undefined ? <Spinner /> : typeof p === 'string' ? <p className="text-sm text-red-600">{p}</p> : (
                  <div>
                    <div className="flex items-center justify-between mb-3">
                      <span className="text-sm font-medium">{p.period.label}{p.period.in_progress && <span className="text-xs text-ink-faint"> · to date</span>}</span>
                      {p.compliance?.status && (
                        <Badge tone={/EXCEED|ABOVE|RISK/.test(p.compliance.status) ? 'red' : 'green'}>{p.compliance.status}</Badge>
                      )}
                    </div>
                    <div className="grid grid-cols-3 gap-3 text-center">
                      <Mini label="Scope 1" v={`${fmtNum(p.summary.scope1_t, p.summary.scope1_t >= 1000 ? 0 : 1)} t`} />
                      <Mini label="Scope 2" v={p.summary.scope2_t !== null ? `${fmtNum(p.summary.scope2_t, p.summary.scope2_t >= 1000 ? 0 : 1)} t` : '—'} />
                      <Mini label="Total" v={`${fmtNum(p.summary.total_t, p.summary.total_t >= 1000 ? 0 : 1)} t`} strong />
                    </div>
                    <div className="flex items-center justify-between mt-3 text-xs text-ink-muted">
                      <span>vs {p.summary.previous_period_label}</span>
                      <ChangePill value={p.summary.change_pct} threshold={p.summary.threshold_pct} size="xs" />
                    </div>
                    {kind === 'annual' && p.compliance?.annual_limit_t && (
                      <div className="text-xs text-ink-muted mt-2">
                        Limit {fmtNum(p.compliance.annual_limit_t)} t · projected {fmtPct(p.compliance.projected_utilisation_pct, 1, false)}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="flex gap-2 mt-4">
                <Button variant="primary" onClick={() => pdf(kind)} disabled={!!busy}>{busy === kind + 'pdf' ? 'Preparing…' : 'Download PDF'}</Button>
                <Button onClick={() => csv(kind)} disabled={!!busy}>{busy === kind + 'csv' ? 'Preparing…' : 'CSV'}</Button>
              </div>
            </Card>
          );
        })}
      </div>

      <Notice tone="slate">
        <b>PDF</b> opens a print-ready report in a new tab — choose “Save as PDF” in the print dialog. <b>CSV</b> contains the same figures for spreadsheets.
        Reports are generated automatically from the device data and electricity entries; nothing needs to be compiled by hand.
      </Notice>

      <Card className="p-6 overflow-x-auto">
        <CardHeader title="Generation log" subtitle="Every report generated or downloaded is recorded" />
        {!history ? <Spinner /> : (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wider text-ink-faint border-b border-border">
                <th className="py-2 pr-3 font-medium">Generated</th><th className="py-2 px-3 font-medium">Type</th>
                <th className="py-2 px-3 font-medium">Period</th><th className="py-2 px-3 font-medium">Format</th>
                <th className="py-2 pl-3 font-medium text-right">Total CO2</th>
              </tr>
            </thead>
            <tbody>
              {history.slice(0, 15).map((h) => (
                <tr key={h.id} className="border-b border-border-muted">
                  <td className="py-2 pr-3 text-ink-muted">{fmtDateTime(h.generated_at)}</td>
                  <td className="py-2 px-3 capitalize">{h.report_type}</td>
                  <td className="py-2 px-3">{h.summary?.label}</td>
                  <td className="py-2 px-3 uppercase text-xs text-ink-muted">{h.summary?.format === 'html' ? 'pdf' : h.summary?.format}</td>
                  <td className="py-2 pl-3 text-right tabular-nums">{h.summary?.total_t !== undefined ? `${fmtNum(h.summary.total_t, 1)} t` : '—'}</td>
                </tr>
              ))}
              {!history.length && <tr><td colSpan={5} className="py-6 text-center text-ink-muted">No reports generated yet.</td></tr>}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}

function Mini({ label, v, strong }: { label: string; v: string; strong?: boolean }) {
  return (
    <div>
      <div className="text-[10px] uppercase tracking-wider text-ink-faint">{label}</div>
      <div className={`text-sm ${strong ? 'font-semibold text-ink' : 'text-ink'}`}>{v}</div>
    </div>
  );
}
