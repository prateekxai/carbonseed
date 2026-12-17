'use client';

import { FormEvent, useEffect, useState } from 'react';
import { api, Factory } from '@/lib/api';
import { Button, Card, CardHeader, Field, inputCls, Notice, Spinner, useToast } from '../ui';
import type { TabProps } from '../IndustryWorkspace';

const FIELDS = ['name', 'location', 'contact_email', 'contact_phone', 'cto_number', 'pcb_category',
  'daily_threshold_pct', 'weekly_threshold_pct', 'monthly_threshold_pct', 'annual_co2_limit_t'] as const;
type Key = typeof FIELDS[number];

export function SettingsTab({ factoryId, canManage, isAdmin }: TabProps) {
  const [factory, setFactory] = useState<Factory | null>(null);
  const [form, setForm] = useState<Record<Key, string>>({} as Record<Key, string>);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const toast = useToast();

  useEffect(() => {
    api<Factory[]>('/factories').then((fs) => {
      const f = factoryId ? fs.find((x) => x.id === factoryId) : fs[0];
      if (!f) { setError('No industry linked to this account.'); return; }
      setFactory(f);
      setForm(Object.fromEntries(FIELDS.map((k) => [k, f[k] === null || f[k] === undefined ? '' : String(f[k])])) as Record<Key, string>);
    }).catch((e) => setError(e.message));
  }, [factoryId]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!factory) return;
    setSaving(true); setError('');
    const num = (v: string) => (v.trim() === '' ? null : Number(v));
    const body: Record<string, unknown> = {
      name: form.name, location: form.location || null, contact_email: form.contact_email || null,
      contact_phone: form.contact_phone || null, cto_number: form.cto_number || null, pcb_category: form.pcb_category || null,
      daily_threshold_pct: num(form.daily_threshold_pct), weekly_threshold_pct: num(form.weekly_threshold_pct),
      monthly_threshold_pct: num(form.monthly_threshold_pct),
    };
    if (isAdmin) body.annual_co2_limit_t = num(form.annual_co2_limit_t);
    try {
      await api(`/factories/${factory.id}`, { method: 'PUT', body: JSON.stringify(body) });
      toast('Settings saved');
    } catch (err: any) { setError(err.message); } finally { setSaving(false); }
  };

  if (error && !factory) return <Notice tone="red">{error}</Notice>;
  if (!factory) return <Spinner />;
  const set = (k: Key) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const ro = !canManage;

  return (
    <form onSubmit={submit} className="grid lg:grid-cols-2 gap-6">
      <Card className="p-6">
        <CardHeader title="Alert thresholds" subtitle="An alert is raised when emissions grow faster than these limits" />
        <div className="space-y-4">
          <Field label="Day-over-day increase (%)" hint="Last complete day vs the day before">
            <input className={inputCls} type="number" step="0.5" min={1} value={form.daily_threshold_pct} onChange={set('daily_threshold_pct')} disabled={ro} />
          </Field>
          <Field label="Week-over-week increase (%)" hint="This week so far vs the same span of last week">
            <input className={inputCls} type="number" step="0.5" min={1} value={form.weekly_threshold_pct} onChange={set('weekly_threshold_pct')} disabled={ro} />
          </Field>
          <Field label="Month-over-month increase (%)" hint="This month so far vs the same days of last month">
            <input className={inputCls} type="number" step="0.5" min={1} value={form.monthly_threshold_pct} onChange={set('monthly_threshold_pct')} disabled={ro} />
          </Field>
          <Field label="Annual permitted CO2 (t)" hint={isAdmin ? 'Regulatory limit for the financial year' : 'Set by the platform admin as per your consent / target'}>
            <input className={inputCls} type="number" value={form.annual_co2_limit_t} onChange={set('annual_co2_limit_t')} disabled={!isAdmin} />
          </Field>
        </div>
      </Card>
      <Card className="p-6">
        <CardHeader title="Industry details" subtitle="Printed on every report" />
        <div className="grid md:grid-cols-2 gap-4">
          <Field label="Name"><input className={inputCls} value={form.name} onChange={set('name')} disabled={ro} required /></Field>
          <Field label="Location"><input className={inputCls} value={form.location} onChange={set('location')} disabled={ro} /></Field>
          <Field label="Contact email"><input className={inputCls} type="email" value={form.contact_email} onChange={set('contact_email')} disabled={ro} /></Field>
          <Field label="Contact phone"><input className={inputCls} value={form.contact_phone} onChange={set('contact_phone')} disabled={ro} /></Field>
          <Field label="SPCB consent (CTO) no."><input className={inputCls} value={form.cto_number} onChange={set('cto_number')} disabled={ro} /></Field>
          <Field label="CPCB category">
            <select className={inputCls} value={form.pcb_category} onChange={set('pcb_category')} disabled={ro}>
              <option value="">—</option><option value="red">Red</option><option value="orange">Orange</option><option value="green">Green</option>
            </select>
          </Field>
        </div>
        {error && <div className="mt-4"><Notice tone="red">{error}</Notice></div>}
        {canManage && <div className="mt-6 flex justify-end"><Button type="submit" variant="primary" disabled={saving}>{saving ? 'Saving…' : 'Save settings'}</Button></div>}
      </Card>
    </form>
  );
}
