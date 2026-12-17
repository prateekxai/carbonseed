'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api, ElectricityEntry, Overview, withFactory } from '@/lib/api';
import { fmtCO2, fmtDateTime, fmtMonth, fmtNum, istToday, SCOPE2_COLOR } from '@/lib/format';
import { Button, Card, CardHeader, Empty, Field, inputCls, Notice, Spinner, useToast } from '../ui';
import type { TabProps } from '../IndustryWorkspace';

function lastMonth(): string {
  const [y, m] = istToday().split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 2, 1));
  return d.toISOString().slice(0, 7);
}

export function ElectricityTab({ factoryId, canManage }: TabProps) {
  const [entries, setEntries] = useState<ElectricityEntry[] | null>(null);
  const [factor, setFactor] = useState<number>(0.727);
  const [month, setMonth] = useState(lastMonth());
  const [kwh, setKwh] = useState('');
  const [unit, setUnit] = useState<'kWh' | 'MWh'>('kWh');
  const [billRef, setBillRef] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const toast = useToast();

  const load = useCallback(() => {
    api<ElectricityEntry[]>(withFactory('/electricity', factoryId)).then(setEntries).catch((e) => setError(e.message));
    api<Overview>(withFactory('/emissions/overview', factoryId)).then((o) => setFactor(o.grid_emission_factor)).catch(() => {});
  }, [factoryId]);
  useEffect(load, [load]);

  const existing = entries?.find((e) => e.period_month.startsWith(month));
  useEffect(() => {
    if (existing) {
      setKwh(String(existing.kwh)); setUnit('kWh'); setBillRef(existing.bill_reference || ''); setNotes(existing.notes || '');
    } else {
      setKwh(''); setBillRef(''); setNotes('');
    }
  }, [month, existing?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const kwhValue = kwh ? Number(kwh) * (unit === 'MWh' ? 1000 : 1) : 0;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true); setError('');
    try {
      await api('/electricity', {
        method: 'POST',
        body: JSON.stringify({ period_month: month, kwh: kwhValue, bill_reference: billRef || null, notes: notes || null, factory_id: factoryId }),
      });
      toast(`${fmtMonth(month + '-01')} saved · ${fmtCO2(kwhValue * factor)} CO2`);
      load();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const remove = async (en: ElectricityEntry) => {
    if (!confirm(`Delete electricity entry for ${fmtMonth(en.period_month)}?`)) return;
    await api(`/electricity/${en.id}`, { method: 'DELETE' }).catch((e) => toast(e.message));
    load();
  };

  if (!entries) return error ? <Notice tone="red">{error}</Notice> : <Spinner />;

  const chart = [...entries].reverse().map((e) => ({ label: new Date(e.period_month + 'T00:00:00Z').toLocaleDateString('en-IN', { month: 'short', year: '2-digit', timeZone: 'UTC' }), t: e.co2_kg / 1000, kwh: e.kwh }));
  const total = entries.reduce((a, e) => a + e.co2_kg, 0);

  return (
    <div className="space-y-6">
      <div className="grid lg:grid-cols-3 gap-6">
        <Card className="p-6">
          <CardHeader title="Monthly entry" subtitle="Enter the units from the electricity bill at month end" />
          {canManage ? (
            <form onSubmit={submit} className="space-y-4">
              <Field label="Billing month">
                <input type="month" className={inputCls} value={month} max={istToday().slice(0, 7)} onChange={(e) => setMonth(e.target.value)} required />
              </Field>
              <Field label="Consumption">
                <div className="flex gap-2">
                  <input type="number" min={0} step="any" className={inputCls} placeholder="e.g. 2400000" value={kwh} onChange={(e) => setKwh(e.target.value)} required />
                  <select className={inputCls + ' w-24'} value={unit} onChange={(e) => setUnit(e.target.value as 'kWh' | 'MWh')}>
                    <option>kWh</option><option>MWh</option>
                  </select>
                </div>
              </Field>
              <Field label="Bill reference (optional)"><input className={inputCls} value={billRef} onChange={(e) => setBillRef(e.target.value)} /></Field>
              <Field label="Notes (optional)"><input className={inputCls} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
              <div className="rounded-xl bg-surface-muted p-4 text-sm">
                <div className="text-xs text-ink-muted mb-1">Scope 2 for this month</div>
                <div className="font-mono text-xs text-ink-muted">{fmtNum(kwhValue)} kWh × {factor} kg CO2/kWh</div>
                <div className="text-xl font-semibold mt-1">{fmtCO2(kwhValue * factor)}</div>
              </div>
              {existing && <p className="text-xs text-amber-700">An entry exists for this month — saving will update it.</p>}
              {error && <Notice tone="red">{error}</Notice>}
              <Button type="submit" variant="primary" disabled={saving || !kwhValue} className="w-full">{saving ? 'Saving…' : existing ? 'Update month' : 'Save month'}</Button>
            </form>
          ) : <p className="text-sm text-ink-muted">Only the industry owner can enter electricity consumption.</p>}
        </Card>

        <Card className="p-6 lg:col-span-2">
          <CardHeader title="Scope 2 by month" subtitle={`t CO2 from grid electricity · ${fmtCO2(total)} across ${entries.length} months entered`} />
          {chart.length ? (
            <ResponsiveContainer width="100%" height={280}>
              <BarChart data={chart}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#a3a3a3' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 10, fill: '#a3a3a3' }} axisLine={false} tickLine={false} width={50} />
                <Tooltip contentStyle={{ borderRadius: 12, fontSize: 12 }}
                  formatter={(v: number, _n, p: any) => [`${fmtNum(v, 1)} t CO2 (${fmtNum(p.payload.kwh)} kWh)`, 'Scope 2']} />
                <Bar dataKey="t" fill={SCOPE2_COLOR} radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          ) : <Empty title="No months entered yet" />}
          <p className="text-[11px] text-ink-faint mt-3">
            Indirect (Scope 2) CO2 = electricity consumed × grid emission factor (CEA CO2 Baseline Database, set by the platform admin).
            The factor in force when a month is saved is stored with that month.
          </p>
        </Card>
      </div>

      <Card className="p-6 overflow-x-auto">
        <CardHeader title="Entries" />
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-[11px] uppercase tracking-wider text-ink-faint border-b border-border">
              <th className="py-2 pr-3 font-medium">Month</th><th className="py-2 px-3 font-medium text-right">kWh</th>
              <th className="py-2 px-3 font-medium text-right">Factor</th><th className="py-2 px-3 font-medium text-right">CO2</th>
              <th className="py-2 px-3 font-medium">Bill ref.</th><th className="py-2 px-3 font-medium">Updated</th><th />
            </tr>
          </thead>
          <tbody>
            {entries.map((e) => (
              <tr key={e.id} className="border-b border-border-muted">
                <td className="py-2.5 pr-3 font-medium">{fmtMonth(e.period_month)}</td>
                <td className="py-2.5 px-3 text-right tabular-nums">{fmtNum(e.kwh)}</td>
                <td className="py-2.5 px-3 text-right tabular-nums text-ink-muted">{e.emission_factor}</td>
                <td className="py-2.5 px-3 text-right tabular-nums font-medium">{fmtCO2(e.co2_kg)}</td>
                <td className="py-2.5 px-3 text-ink-muted font-mono text-xs">{e.bill_reference || '—'}</td>
                <td className="py-2.5 px-3 text-ink-muted text-xs">{fmtDateTime(e.updated_at || e.created_at)}</td>
                <td className="py-2.5 pl-3 text-right whitespace-nowrap">
                  {canManage && <>
                    <Button size="sm" variant="ghost" onClick={() => setMonth(e.period_month.slice(0, 7))}>Edit</Button>
                    <Button size="sm" variant="ghost" onClick={() => remove(e)}>Delete</Button>
                  </>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
