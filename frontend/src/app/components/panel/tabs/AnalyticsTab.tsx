'use client';

import { useEffect, useState } from 'react';
import {
  Bar, CartesianGrid, Cell, ComposedChart, Legend, Line, Pie, PieChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { api, Comparison, SeriesItem, withFactory } from '@/lib/api';
import { fmtCO2, fmtNum, NODE_COLORS, SCOPE1_COLOR, SCOPE2_COLOR } from '@/lib/format';
import { Badge, Card, CardHeader, ChangePill, Notice, Spinner } from '../ui';
import type { TabProps } from '../IndustryWorkspace';

type Period = 'daily' | 'weekly' | 'monthly';
const COUNTS: Record<Period, number> = { daily: 28, weekly: 12, monthly: 9 };
const KIND: Record<Period, 'day' | 'week' | 'month'> = { daily: 'day', weekly: 'week', monthly: 'month' };
const NOUN = { day: ['Today', 'yesterday', 'Yesterday', 'the day before'], week: ['This week', 'last week', 'Last week', 'the week before'], month: ['This month', 'last month', 'Last month', 'the month before'] };

export function AnalyticsTab({ factoryId }: TabProps) {
  const [period, setPeriod] = useState<Period>('daily');
  const [items, setItems] = useState<SeriesItem[] | null>(null);
  const [cmp, setCmp] = useState<Record<string, { to_date: Comparison; complete: Comparison }> | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    setItems(null);
    Promise.all([
      api<{ items: SeriesItem[] }>(withFactory(`/emissions/series?period=${period}&count=${COUNTS[period]}`, factoryId)),
      api<Record<string, { to_date: Comparison; complete: Comparison }>>(withFactory('/emissions/comparisons', factoryId)),
    ]).then(([s, c]) => { if (alive) { setItems(s.items); setCmp(c); } }).catch((e) => setError(e.message));
    return () => { alive = false; };
  }, [period, factoryId]);

  if (error) return <Notice tone="red">{error}</Notice>;

  const kind = KIND[period];
  const c = cmp?.[kind];
  const threshold = c?.to_date.threshold_pct ?? 10;
  const chart = (items || []).map((i) => ({
    label: i.short_label, full: i.label, scope1: i.scope1_kg / 1000, scope2: i.scope2_kg ? i.scope2_kg / 1000 : 0,
    change: i.change_pct, current: i.is_current,
  }));
  const nodeTotals: Record<string, number> = {};
  (items || []).forEach((i) => Object.entries(i.nodes).forEach(([k, v]) => { nodeTotals[k] = (nodeTotals[k] || 0) + v; }));
  const pie = Object.entries(nodeTotals).map(([name, value]) => ({ name, value: value / 1000 }));
  const breaches = (items || []).filter((i) => i.change_pct !== null && i.change_pct > threshold).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex bg-surface-elevated border border-border rounded-xl p-1">
          {(['daily', 'weekly', 'monthly'] as Period[]).map((p) => (
            <button key={p} onClick={() => setPeriod(p)}
              className={`px-4 py-1.5 text-sm rounded-lg capitalize transition-all ${period === p ? 'bg-ink text-white' : 'text-ink-muted hover:text-ink'}`}>
              {p}
            </button>
          ))}
        </div>
        <span className="text-xs text-ink-muted">Alert threshold: <b>+{threshold}%</b> {kind}-over-{kind}</span>
      </div>

      {c && (
        <div className="grid md:grid-cols-2 gap-4">
          <CompareCard title={`${NOUN[kind][0]} so far vs ${NOUN[kind][1]} (same span)`} c={c.to_date} />
          <CompareCard title={`${NOUN[kind][2]} vs ${NOUN[kind][3]}`} c={c.complete} />
        </div>
      )}

      <Card className="p-6">
        <CardHeader
          title={`${period[0].toUpperCase() + period.slice(1)} emissions & change`}
          subtitle={period === 'monthly' ? 'Bars: Scope 1 (stacks) + Scope 2 (electricity), t CO2 · Line: Scope 1 change vs previous period' : 'Bars: Scope 1, t CO2 · Line: change vs previous period (current period compared on the same elapsed span)'}
          right={breaches ? <Badge tone="red">{breaches} threshold breach{breaches > 1 ? 'es' : ''}</Badge> : <Badge tone="green">No breaches</Badge>} />
        {!items ? <Spinner /> : (
          <ResponsiveContainer width="100%" height={320}>
            <ComposedChart data={chart}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" vertical={false} />
              <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#a3a3a3' }} axisLine={false} tickLine={false} interval={period === 'daily' ? 2 : 0} />
              <YAxis yAxisId="t" tick={{ fontSize: 10, fill: '#a3a3a3' }} axisLine={false} tickLine={false} width={55} />
              <YAxis yAxisId="p" orientation="right" tick={{ fontSize: 10, fill: '#a3a3a3' }} axisLine={false} tickLine={false} width={45} unit="%" />
              <Tooltip contentStyle={{ borderRadius: 12, fontSize: 12 }}
                labelFormatter={(_, p) => (p?.[0]?.payload?.full || '') + (p?.[0]?.payload?.current ? ' (in progress)' : '')}
                formatter={(v: number, n: string) => n === 'Change' ? [`${v > 0 ? '+' : ''}${v?.toFixed(1)}%`, n] : [`${fmtNum(v, 1)} t`, n]} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <ReferenceLine yAxisId="p" y={threshold} stroke="#dc2626" strokeDasharray="4 4" label={{ value: `threshold +${threshold}%`, fontSize: 10, fill: '#dc2626', position: 'insideTopRight' }} />
              <ReferenceLine yAxisId="p" y={0} stroke="#d4d4d4" />
              <Bar yAxisId="t" dataKey="scope1" name="Scope 1" stackId="s" fill={SCOPE1_COLOR}>
                {chart.map((d, i) => <Cell key={i} fillOpacity={d.current ? 0.45 : 1} />)}
              </Bar>
              {period === 'monthly' && <Bar yAxisId="t" dataKey="scope2" name="Scope 2" stackId="s" fill={SCOPE2_COLOR} radius={[3, 3, 0, 0]} />}
              <Line yAxisId="p" type="monotone" dataKey="change" name="Change" stroke="#d97706" strokeWidth={2} dot={{ r: 2.5 }} connectNulls />
            </ComposedChart>
          </ResponsiveContainer>
        )}
      </Card>

      <div className="grid lg:grid-cols-3 gap-6">
        <Card className="p-6 lg:col-span-2 overflow-x-auto">
          <CardHeader title="Period table" subtitle="Change is Scope 1 vs the previous period" />
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wider text-ink-faint border-b border-border">
                <th className="py-2 pr-3 font-medium">Period</th>
                <th className="py-2 px-3 font-medium text-right">Scope 1</th>
                {period === 'monthly' && <th className="py-2 px-3 font-medium text-right">Scope 2</th>}
                {period === 'monthly' && <th className="py-2 px-3 font-medium text-right">Total</th>}
                <th className="py-2 pl-3 font-medium text-right">Change</th>
              </tr>
            </thead>
            <tbody>
              {[...(items || [])].reverse().map((i) => (
                <tr key={i.start} className="border-b border-border-muted">
                  <td className="py-2.5 pr-3">{i.label}{i.is_current && <span className="ml-2 text-[10px] text-ink-faint">in progress</span>}</td>
                  <td className="py-2.5 px-3 text-right tabular-nums">{fmtCO2(i.scope1_kg)}</td>
                  {period === 'monthly' && <td className="py-2.5 px-3 text-right tabular-nums">{i.scope2_kg !== null ? fmtCO2(i.scope2_kg) : <span className="text-ink-faint text-xs">not entered</span>}</td>}
                  {period === 'monthly' && <td className="py-2.5 px-3 text-right tabular-nums font-medium">{fmtCO2(i.total_kg)}</td>}
                  <td className="py-2.5 pl-3 text-right"><ChangePill value={i.change_pct} threshold={threshold} size="xs" /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
        <Card className="p-6">
          <CardHeader title="Share by stack node" subtitle={`Scope 1 over the ${items?.length || ''} ${kind}s shown`} />
          <ResponsiveContainer width="100%" height={200}>
            <PieChart>
              <Pie data={pie} dataKey="value" nameKey="name" innerRadius={50} outerRadius={80} paddingAngle={2}>
                {pie.map((_, i) => <Cell key={i} fill={NODE_COLORS[i % NODE_COLORS.length]} />)}
              </Pie>
              <Tooltip formatter={(v: number) => `${fmtNum(v, 1)} t`} contentStyle={{ borderRadius: 12, fontSize: 12 }} />
            </PieChart>
          </ResponsiveContainer>
          <div className="space-y-2 mt-2">
            {pie.map((p, i) => {
              const total = pie.reduce((a, b) => a + b.value, 0) || 1;
              return (
                <div key={p.name} className="flex items-center gap-2 text-xs">
                  <span className="w-2.5 h-2.5 rounded-sm" style={{ background: NODE_COLORS[i % NODE_COLORS.length] }} />
                  <span className="flex-1 truncate">{p.name}</span>
                  <span className="text-ink-muted">{(p.value / total * 100).toFixed(1)}%</span>
                </div>
              );
            })}
          </div>
        </Card>
      </div>
    </div>
  );
}

function CompareCard({ title, c }: { title: string; c: Comparison }) {
  const max = Math.max(c.current_kg, c.previous_kg, 1);
  const above = c.status === 'above_threshold';
  return (
    <Card className={`p-5 ${above ? 'ring-1 ring-red-200' : ''}`}>
      <div className="flex items-center justify-between mb-4">
        <span className="text-xs font-medium text-ink-muted uppercase tracking-wider">{title}</span>
        <ChangePill value={c.change_pct} threshold={c.threshold_pct} />
      </div>
      {[[c.current_label, c.current_kg, true], [c.previous_label, c.previous_kg, false]].map(([label, kg, cur]) => (
        <div key={String(label) + String(cur)} className="mb-3">
          <div className="flex justify-between text-xs mb-1">
            <span className={cur ? 'text-ink font-medium' : 'text-ink-muted'}>{label as string}</span>
            <span className="tabular-nums">{fmtCO2(kg as number)}</span>
          </div>
          <div className="h-2 rounded-full bg-surface-muted overflow-hidden">
            <div className={`h-full rounded-full ${cur ? (above ? 'bg-red-500' : 'bg-accent-green') : 'bg-slate-300'}`} style={{ width: `${((kg as number) / max) * 100}%` }} />
          </div>
        </div>
      ))}
      <p className="text-[11px] text-ink-faint">
        {above ? `Above the +${c.threshold_pct}% alert threshold.` : `Within the +${c.threshold_pct}% alert threshold.`}
      </p>
    </Card>
  );
}
