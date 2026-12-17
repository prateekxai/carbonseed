'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Alert, api, Comparison, Factory, Overview, SeriesItem, withFactory } from '@/lib/api';
import { fmtCO2, fmtDateTime, fmtNum, fmtPct, fmtT, SCOPE1_COLOR, SCOPE2_COLOR, timeAgo } from '@/lib/format';
import {
  Badge, Button, Card, CardHeader, ChangePill, Field, inputCls, LimitBar, Notice, Spinner, Stat, Toggle, useToast,
} from '@/app/components/panel/ui';
import { Icons } from '@/app/components/panel/Shell';
import { ReportsTab } from '@/app/components/panel/tabs/ReportsTab';

type View = 'summary' | 'reports' | 'compliance';

const cap = (s: string | null | undefined) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : '—');

/**
 * Super-admin view of one industry: how much CO2 it emitted, its compliance outlook,
 * alerts, reports and the limits / thresholds the admin sets. Devices are managed by the
 * industry itself and are not shown here (only how many are working).
 */
export function IndustryView({ factoryId, owner, onChanged }: { factoryId: number; owner: string | null; onChanged: () => void }) {
  const [view, setView] = useState<View>('summary');
  const [factory, setFactory] = useState<Factory | null>(null);
  const [error, setError] = useState('');

  const loadFactory = useCallback(() => {
    api<Factory>(`/factories/${factoryId}`).then((f) => { setFactory(f); setError(''); }).catch((e) => setError(e.message));
  }, [factoryId]);
  useEffect(loadFactory, [loadFactory]);

  if (error && !factory) return <Notice tone="red">{error}</Notice>;
  if (!factory) return <Spinner label="Loading industry…" />;

  const pcbTone = factory.pcb_category === 'red' ? 'red' : factory.pcb_category === 'orange' ? 'amber' : factory.pcb_category === 'green' ? 'green' : 'slate';

  return (
    <div className="space-y-6">
      <Card className="p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-lg font-semibold text-ink">{factory.name}</h2>
              {factory.pcb_category && <Badge tone={pcbTone}>{cap(factory.pcb_category)} category</Badge>}
            </div>
            <div className="text-sm text-ink-muted mt-1">
              {cap(factory.industry)}{factory.location ? ` · ${factory.location}` : ''}
            </div>
            <div className="text-xs text-ink-faint mt-1">
              Owner {owner ?? factory.contact_email ?? '—'}{factory.cto_number ? ` · CTO ${factory.cto_number}` : ''}
            </div>
          </div>
          <div className="flex rounded-lg border border-border p-0.5 bg-surface-muted text-sm">
            {([['summary', 'Summary'], ['reports', 'Reports'], ['compliance', 'Limits & thresholds']] as [View, string][]).map(([v, label]) => (
              <button key={v} onClick={() => setView(v)}
                className={`px-3 py-1.5 rounded-md transition-colors ${view === v ? 'bg-surface-elevated text-ink shadow-sm font-medium' : 'text-ink-muted hover:text-ink'}`}>
                {label}
              </button>
            ))}
          </div>
        </div>
      </Card>

      {view === 'summary' && <Summary factoryId={factoryId} />}
      {view === 'reports' && <ReportsTab factoryId={factoryId} canManage isAdmin onNavigate={() => {}} />}
      {view === 'compliance' && <Compliance factory={factory} onSaved={() => { loadFactory(); onChanged(); }} />}
    </div>
  );
}

function Summary({ factoryId }: { factoryId: number }) {
  const [ov, setOv] = useState<Overview | null>(null);
  const [daily, setDaily] = useState<SeriesItem[]>([]);
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const [o, s, a] = await Promise.all([
        api<Overview>(withFactory('/emissions/overview', factoryId)),
        api<{ items: SeriesItem[] }>(withFactory('/emissions/series?period=daily&count=30', factoryId)),
        api<Alert[]>(withFactory('/alerts?limit=8', factoryId)),
      ]);
      setOv(o); setDaily(s.items); setAlerts(a); setError('');
    } catch (e: any) {
      setError(e.message);
    }
  }, [factoryId]);

  useEffect(() => {
    load();
    const t = setInterval(load, 30000);
    return () => clearInterval(t);
  }, [load]);

  if (error && !ov) return <Notice tone="red">{error}</Notice>;
  if (!ov) return <Spinner label="Loading emissions…" />;

  const a = ov.annual;
  const util = a.projected_utilisation_pct;
  const chart = daily.map((d) => ({ label: d.short_label, scope1: +(d.scope1_kg / 1000).toFixed(2) }));

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
        <PeriodStat title="Today so far" c={ov.today} />
        <PeriodStat title="This week" c={ov.week} />
        <PeriodStat title="This month" c={ov.month} />
        <Stat label="Devices working" icon={Icons.nodes}
          accent={ov.nodes_total && ov.nodes_online < ov.nodes_total ? 'amber' : 'green'}
          value={<>{ov.nodes_online}<span className="text-ink-faint text-lg"> / {ov.nodes_total}</span></>}
          sub={`live ${fmtNum(ov.live_rate_kg_h)} kg/h · ${ov.active_alerts} active ${ov.active_alerts === 1 ? 'alert' : 'alerts'}`} />
      </div>

      <div className="grid lg:grid-cols-3 gap-6">
        <Card className="p-6 lg:col-span-2">
          <CardHeader title="Daily emissions" subtitle="Last 30 days · tonnes CO2 (Scope 1)" />
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={chart}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" vertical={false} />
              <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#a3a3a3' }} interval={2} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 10, fill: '#a3a3a3' }} axisLine={false} tickLine={false} width={50} />
              <Tooltip formatter={(v: number) => [`${fmtNum(v, 1)} t`, 'Scope 1']} contentStyle={{ borderRadius: 12, fontSize: 12 }} />
              <Bar dataKey="scope1" fill={SCOPE1_COLOR} radius={[3, 3, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </Card>

        <Card className="p-6">
          <CardHeader title={`Annual compliance · ${a.fy_label}`} subtitle={`${a.fy_elapsed_pct}% of the financial year elapsed`} />
          <div className="text-3xl font-semibold text-ink">{fmtT(a.ytd_total_t)}</div>
          <div className="text-xs text-ink-muted mt-1">
            year to date · <span style={{ color: SCOPE1_COLOR }}>Scope 1 {fmtT(a.ytd_scope1_t)}</span> + <span style={{ color: SCOPE2_COLOR }}>Scope 2 {fmtT(a.ytd_scope2_t)}</span>
          </div>
          {a.annual_limit_t ? (
            <>
              <div className="mt-6 mb-2 flex justify-between text-xs text-ink-muted">
                <span>Used {fmtPct(a.ytd_utilisation_pct, 1, false)}</span>
                <span>Limit {fmtT(a.annual_limit_t, 0)}</span>
              </div>
              <LimitBar ytdPct={a.ytd_utilisation_pct} projectedPct={util} elapsedPct={a.fy_elapsed_pct} />
              <div className="mt-6 flex items-center justify-between">
                <div>
                  <div className="text-xs text-ink-muted">Projected year-end</div>
                  <div className="text-lg font-semibold">{fmtT(a.projected_total_t, 0)} <span className="text-sm font-normal text-ink-muted">({fmtPct(util, 1, false)})</span></div>
                </div>
                {util !== null && (util > 100 ? <Badge tone="red">Projected to exceed</Badge> : util >= 90 ? <Badge tone="amber">Approaching limit</Badge> : <Badge tone="green">On track</Badge>)}
              </div>
            </>
          ) : (
            <p className="text-sm text-ink-muted mt-6">No annual limit set. Set one under “Limits &amp; thresholds”.</p>
          )}
          {ov.scope2_pending_month && (
            <p className="text-[11px] text-amber-700 mt-4">Electricity for last month has not been entered by the industry yet.</p>
          )}
        </Card>
      </div>

      <Card className="p-6">
        <CardHeader title="Recent alerts" subtitle={`${ov.active_alerts} active`} />
        <div className="divide-y divide-border-muted">
          {alerts.map((al) => (
            <div key={al.id} className="py-3 flex items-start gap-3">
              <span className={`mt-1.5 w-2 h-2 rounded-full ${al.severity === 'critical' ? 'bg-red-500' : al.severity === 'warning' ? 'bg-amber-500' : 'bg-sky-500'}`} />
              <div className="flex-1 min-w-0">
                <div className="text-sm font-medium text-ink">{al.title}</div>
                <div className="text-xs text-ink-muted line-clamp-1">{al.message}</div>
              </div>
              <div className="text-right shrink-0">
                <div className="text-[11px] text-ink-faint">{fmtDateTime(al.triggered_at)}</div>
                <Badge tone={al.status === 'active' ? 'red' : al.status === 'acknowledged' ? 'amber' : 'slate'}>{al.status}</Badge>
              </div>
            </div>
          ))}
          {!alerts.length && <p className="text-sm text-ink-muted py-4">No alerts. Emissions are within thresholds.</p>}
        </div>
        <p className="text-[11px] text-ink-faint mt-3">Last data {timeAgo(ov.nodes.map((n) => n.last_seen).filter(Boolean).sort().pop() ?? null)}</p>
      </Card>
    </div>
  );
}

function PeriodStat({ title, c }: { title: string; c: Comparison }) {
  const above = c.status === 'above_threshold';
  return (
    <Stat label={title} accent={above ? 'red' : 'green'} value={fmtCO2(c.current_kg)}
      sub={
        <div className="flex items-center gap-2 flex-wrap">
          <ChangePill value={c.change_pct} threshold={c.threshold_pct} />
          <span>vs {c.kind === 'day' ? 'yesterday' : c.kind === 'week' ? 'last week' : 'last month'}</span>
        </div>
      } />
  );
}

function Compliance({ factory, onSaved }: { factory: Factory; onSaved: () => void }) {
  const toast = useToast();
  const str = (v: number | null | undefined) => (v === null || v === undefined ? '' : String(v));
  const [form, setForm] = useState({
    annual_co2_limit_t: str(factory.annual_co2_limit_t),
    daily_threshold_pct: str(factory.daily_threshold_pct),
    weekly_threshold_pct: str(factory.weekly_threshold_pct),
    monthly_threshold_pct: str(factory.monthly_threshold_pct),
  });
  const [sim, setSim] = useState(!!factory.simulation_enabled);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const num = (v: string) => (v.trim() === '' ? null : Number(v));

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      await api(`/factories/${factory.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          annual_co2_limit_t: num(form.annual_co2_limit_t),
          daily_threshold_pct: num(form.daily_threshold_pct),
          weekly_threshold_pct: num(form.weekly_threshold_pct),
          monthly_threshold_pct: num(form.monthly_threshold_pct),
        }),
      });
      toast('Limits saved');
      onSaved();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const toggleSim = async (v: boolean) => {
    setSim(v);
    try {
      await api(`/admin/industries/${factory.id}/simulation?enabled=${v}`, { method: 'POST' });
      toast(`Simulation ${v ? 'ON' : 'OFF'} for ${factory.name}`);
      onSaved();
    } catch (e: any) {
      setSim(!v);
      toast(e.message);
    }
  };

  return (
    <div className="grid lg:grid-cols-2 gap-6">
      <Card className="p-6">
        <CardHeader title="Annual limit & alert thresholds" subtitle="Set by the platform admin for this industry" />
        <form onSubmit={save} className="space-y-4">
          <Field label="Annual permitted CO2 (t)" hint="For the financial year (April–March). Leave blank if no cap applies.">
            <input className={inputCls} type="number" min={0} step="any" value={form.annual_co2_limit_t} onChange={set('annual_co2_limit_t')} />
          </Field>
          <div className="grid grid-cols-3 gap-4">
            <Field label="Daily %"><input className={inputCls} type="number" min={1} step="0.5" value={form.daily_threshold_pct} onChange={set('daily_threshold_pct')} /></Field>
            <Field label="Weekly %"><input className={inputCls} type="number" min={1} step="0.5" value={form.weekly_threshold_pct} onChange={set('weekly_threshold_pct')} /></Field>
            <Field label="Monthly %"><input className={inputCls} type="number" min={1} step="0.5" value={form.monthly_threshold_pct} onChange={set('monthly_threshold_pct')} /></Field>
          </div>
          <p className="text-[11px] text-ink-faint">An alert is raised when emissions rise more than these percentages over the previous day / week / month.</p>
          {error && <Notice tone="red">{error}</Notice>}
          <div className="flex justify-end"><Button type="submit" variant="primary" disabled={saving}>{saving ? 'Saving…' : 'Save'}</Button></div>
        </form>
      </Card>
      <Card className="p-6">
        <CardHeader title="Simulated data" subtitle="Synthetic readings for this industry until its devices are installed" />
        <div className="flex items-center justify-between gap-4 rounded-xl border border-border px-4 py-3">
          <span className="text-sm font-medium text-ink">{sim ? 'Simulation on for this industry' : 'Simulation off for this industry'}</span>
          <Toggle checked={sim} onChange={toggleSim} label="Simulation for this industry" />
        </div>
        <p className="text-[11px] text-ink-faint mt-3">Data flows only while the master switch in the Simulation section is also on.</p>
      </Card>
    </div>
  );
}
