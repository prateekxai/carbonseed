'use client';

import { useCallback, useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Alert, api, Comparison, Overview, SeriesItem, withFactory } from '@/lib/api';
import { fmtCO2, fmtDateTime, fmtMonth, fmtNum, fmtPct, fmtT, NODE_COLORS, timeAgo } from '@/lib/format';
import { Badge, Card, CardHeader, ChangePill, LimitBar, Notice, Spinner, Stat, StatusDot } from '../ui';
import type { TabProps } from '../IndustryWorkspace';

interface LiveNode { id: number; device_name: string; status: string; points: { t: string; time: string; co2_kg_h: number }[] }

export function OverviewTab({ factoryId, onNavigate, canManage }: TabProps) {
  const [ov, setOv] = useState<Overview | null>(null);
  const [daily, setDaily] = useState<SeriesItem[]>([]);
  const [live, setLive] = useState<LiveNode[]>([]);
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const [o, s, l, a] = await Promise.all([
        api<Overview>(withFactory('/emissions/overview', factoryId)),
        api<{ items: SeriesItem[] }>(withFactory('/emissions/series?period=daily&count=30', factoryId)),
        api<{ nodes: LiveNode[] }>(withFactory('/emissions/live?minutes=60', factoryId)),
        api<Alert[]>(withFactory('/alerts?limit=5', factoryId)),
      ]);
      setOv(o); setDaily(s.items); setLive(l.nodes); setAlerts(a); setError('');
    } catch (e: any) {
      setError(e.message);
    }
  }, [factoryId]);

  useEffect(() => {
    load();
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
  }, [load]);

  if (error && !ov) return <Notice tone="red">{error}</Notice>;
  if (!ov) return <Spinner label="Loading emissions…" />;

  const nodeNames = Array.from(new Set(daily.flatMap((d) => Object.keys(d.nodes))));
  const dailyData = daily.map((d) => ({ label: d.short_label, ...Object.fromEntries(nodeNames.map((n) => [n, +(d.nodes[n] || 0) / 1000])) }));

  // merge live points by timestamp (rounded to the minute bucket for readability)
  const liveMap = new Map<string, any>();
  live.forEach((n) => n.points.forEach((p) => {
    const key = p.time.slice(0, 5);
    const row = liveMap.get(key) || { time: key };
    row[n.device_name] = p.co2_kg_h;
    liveMap.set(key, row);
  }));
  const liveData = Array.from(liveMap.values());

  const a = ov.annual;
  const util = a.projected_utilisation_pct;

  return (
    <div className="space-y-6">
      {ov.scope2_pending_month && (
        <Notice>
          Electricity consumption for <b>{fmtMonth(ov.scope2_pending_month)}</b> has not been entered yet — Scope 2 for that month is missing.{' '}
          {canManage && <button className="underline font-medium" onClick={() => onNavigate('electricity')}>Enter it now →</button>}
        </Notice>
      )}

      <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
        <Stat label="Live CO2 rate" live={ov.nodes_online > 0}
          value={<>{fmtNum(ov.live_rate_kg_h)} <span className="text-base font-normal text-ink-muted">kg/h</span></>}
          sub={`${ov.nodes_online} of ${ov.nodes_total} nodes reporting`} />
        <ComparisonStat title="Today so far" c={ov.today} />
        <ComparisonStat title="This week" c={ov.week} />
        <ComparisonStat title="This month" c={ov.month} />
      </div>

      <div className="grid lg:grid-cols-3 gap-6">
        <Card className="p-6 lg:col-span-2">
          <CardHeader title="Daily Scope 1 emissions" subtitle="Last 30 days · tonnes CO2 per day, split by stack node" />
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={dailyData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" vertical={false} />
              <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#a3a3a3' }} interval={2} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 10, fill: '#a3a3a3' }} axisLine={false} tickLine={false} width={50} />
              <Tooltip formatter={(v: number) => `${fmtNum(v, 1)} t`} contentStyle={{ borderRadius: 12, fontSize: 12 }} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              {nodeNames.map((n, i) => (
                <Bar key={n} dataKey={n} stackId="s" fill={NODE_COLORS[i % NODE_COLORS.length]} radius={i === nodeNames.length - 1 ? [3, 3, 0, 0] : 0} />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </Card>

        <Card className="p-6">
          <CardHeader title={`Annual compliance · ${a.fy_label}`} subtitle={`${a.fy_elapsed_pct}% of the financial year elapsed`} />
          <div className="text-3xl font-semibold text-ink">{fmtT(a.ytd_total_t)}</div>
          <div className="text-xs text-ink-muted mt-1">year to date · Scope 1 {fmtT(a.ytd_scope1_t)} + Scope 2 {fmtT(a.ytd_scope2_t)}</div>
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
              <p className="text-[11px] text-ink-faint mt-4">Projection = current Scope 1 run-rate to 31 March + average monthly Scope 2 ({a.scope2_months_entered} months entered).</p>
            </>
          ) : (
            <p className="text-sm text-ink-muted mt-6">No annual permitted limit configured for this industry.</p>
          )}
        </Card>
      </div>

      <div className="grid lg:grid-cols-3 gap-6">
        <Card className="p-6 lg:col-span-2">
          <CardHeader title="Live stack stream" subtitle="CO2 mass rate per node · last 60 minutes · refreshes every 15 s"
            right={<span className="text-xs text-ink-faint">updated {timeAgo(ov.generated_at)}</span>} />
          {liveData.length ? (
            <ResponsiveContainer width="100%" height={240}>
              <LineChart data={liveData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" vertical={false} />
                <XAxis dataKey="time" tick={{ fontSize: 10, fill: '#a3a3a3' }} axisLine={false} tickLine={false} minTickGap={30} />
                <YAxis tick={{ fontSize: 10, fill: '#a3a3a3' }} axisLine={false} tickLine={false} width={55} />
                <Tooltip formatter={(v: number) => `${fmtNum(v)} kg/h`} contentStyle={{ borderRadius: 12, fontSize: 12 }} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                {live.map((n, i) => (
                  <Line key={n.id} type="monotone" dataKey={n.device_name} stroke={NODE_COLORS[i % NODE_COLORS.length]} dot={false} strokeWidth={2} connectNulls isAnimationActive={false} />
                ))}
              </LineChart>
            </ResponsiveContainer>
          ) : (
            <div className="h-[240px] flex items-center justify-center text-sm text-ink-muted text-center px-8">
              No readings in the last hour. Nodes send data every few minutes once installed; while hardware is pending, the super admin can switch on the simulated data stream.
            </div>
          )}
        </Card>

        <Card className="p-6">
          <CardHeader title="Nodes" subtitle="Today's Scope 1 per stack" right={<button className="text-xs text-ink-muted hover:text-ink" onClick={() => onNavigate('nodes')}>Manage →</button>} />
          <div className="space-y-4">
            {ov.nodes.map((n, i) => (
              <div key={n.id} className="flex items-start gap-3">
                <span className="w-2 h-8 rounded-full mt-0.5" style={{ background: NODE_COLORS[i % NODE_COLORS.length] }} />
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium text-ink truncate">{n.device_name}</div>
                  <div className="flex items-center gap-3 mt-0.5"><StatusDot status={n.status} /><span className="text-[11px] text-ink-faint">{timeAgo(n.last_seen)}</span></div>
                </div>
                <div className="text-right">
                  <div className="text-sm font-semibold">{fmtCO2(n.today_kg)}</div>
                  <div className="text-[11px] text-ink-faint">{n.status === 'online' && n.current_rate_kg_h ? `${fmtNum(n.current_rate_kg_h)} kg/h` : '—'}</div>
                </div>
              </div>
            ))}
            {!ov.nodes.length && <p className="text-sm text-ink-muted">No nodes yet. Add the first stack node.</p>}
          </div>
        </Card>
      </div>

      <div className="grid lg:grid-cols-3 gap-6">
        <Card className="p-6">
          <CardHeader title="Last complete periods" subtitle="Full period vs the one before" />
          <div className="space-y-4">
            {[ov.yesterday, ov.last_week, ov.last_month].map((c) => (
              <div key={c.kind} className="flex items-center justify-between">
                <div>
                  <div className="text-sm font-medium">{c.current_label}</div>
                  <div className="text-[11px] text-ink-faint">vs {c.previous_label} · {fmtCO2(c.previous_kg)}</div>
                </div>
                <div className="text-right">
                  <div className="text-sm font-semibold">{fmtCO2(c.current_kg)}</div>
                  <ChangePill value={c.change_pct} threshold={c.threshold_pct} size="xs" />
                </div>
              </div>
            ))}
          </div>
        </Card>
        <Card className="p-6 lg:col-span-2">
          <CardHeader title="Recent alerts" right={<button className="text-xs text-ink-muted hover:text-ink" onClick={() => onNavigate('alerts')}>All alerts →</button>} />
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
        </Card>
      </div>
    </div>
  );
}

function ComparisonStat({ title, c }: { title: string; c: Comparison }) {
  const above = c.status === 'above_threshold';
  return (
    <Stat label={title} accent={above ? 'red' : 'green'}
      value={fmtCO2(c.current_kg)}
      sub={
        <div className="flex items-center gap-2 flex-wrap">
          <ChangePill value={c.change_pct} threshold={c.threshold_pct} />
          <span>vs {c.kind === 'day' ? 'yesterday' : c.kind === 'week' ? 'last week' : 'last month'} (same span)</span>
          {above && <span className="text-red-600 font-medium">threshold {c.threshold_pct}%</span>}
        </div>
      } />
  );
}
