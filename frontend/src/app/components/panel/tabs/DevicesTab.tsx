'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';
import { api, Device } from '@/lib/api';
import { timeAgo } from '@/lib/format';
import { Badge, Button, Card, Empty, Field, inputCls, Modal, Notice, Spinner, StatusDot, Toggle, useToast } from '../ui';
import type { TabProps } from '../IndustryWorkspace';

type Form = { device_name: string; ip_address: string; stack_diameter_m: string };
const EMPTY: Form = { device_name: '', ip_address: '', stack_diameter_m: '' };

/** The industry's CO2 devices: add (name + IP + chimney diameter), edit, switch ON/OFF, delete. */
export function DevicesTab({ canManage }: TabProps) {
  const [devices, setDevices] = useState<Device[] | null>(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<Device | 'new' | null>(null);
  const [form, setForm] = useState<Form>(EMPTY);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const toast = useToast();

  const load = useCallback(() => {
    api<Device[]>('/devices').then((d) => { setDevices(d); setError(''); }).catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 20000);
    return () => clearInterval(t);
  }, [load]);

  const openNew = () => {
    setForm({ ...EMPTY, device_name: `Device ${(devices?.length || 0) + 1}` });
    setFormError('');
    setEditing('new');
  };
  const openEdit = (d: Device) => {
    setForm({ device_name: d.device_name, ip_address: d.ip_address || '', stack_diameter_m: d.stack_diameter_m ? String(d.stack_diameter_m) : '' });
    setFormError('');
    setEditing(d);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFormError('');
    const body = JSON.stringify({
      device_name: form.device_name.trim(),
      ip_address: form.ip_address.trim(),
      stack_diameter_m: Number(form.stack_diameter_m),
    });
    try {
      if (editing === 'new') {
        await api('/devices', { method: 'POST', body });
        toast(`${form.device_name.trim()} added and live`);
      } else if (editing) {
        await api(`/devices/${editing.id}`, { method: 'PUT', body });
        toast('Device saved');
      }
      setEditing(null);
      load();
    } catch (err: any) {
      setFormError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const toggle = async (d: Device, on: boolean) => {
    setDevices((ds) => ds?.map((x) => (x.id === d.id ? { ...x, is_active: on, status: on ? x.status : 'off' } : x)) || null);
    try {
      await api(`/devices/${d.id}/toggle?enabled=${on}`, { method: 'POST' });
      toast(`${d.device_name} switched ${on ? 'ON' : 'OFF'}`);
    } catch (e: any) {
      toast(e.message);
    }
    load();
  };

  const remove = async (d: Device) => {
    if (!confirm(`Delete ${d.device_name}? It stops measuring; CO2 it already measured stays in past reports.`)) return;
    try {
      await api(`/devices/${d.id}`, { method: 'DELETE' });
      toast(`${d.device_name} deleted`);
      load();
    } catch (e: any) {
      toast(e.message);
    }
  };

  if (error && !devices) return <Notice tone="red">{error}</Notice>;
  if (!devices) return <Spinner label="Loading devices…" />;

  const set = (k: keyof Form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const working = devices.filter((d) => d.status === 'online').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-ink-muted">
          {devices.length ? `${working} of ${devices.length} devices working` : 'No devices yet'}
        </p>
        {canManage && <Button variant="primary" onClick={openNew}>+ Add device</Button>}
      </div>

      {devices.length ? (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-wider text-ink-muted border-b border-border bg-surface-muted/60">
                  <th className="px-5 py-2.5 font-medium">Device</th>
                  <th className="px-3 py-2.5 font-medium">IP address</th>
                  <th className="px-3 py-2.5 font-medium">Status</th>
                  <th className="px-3 py-2.5 font-medium">Last data</th>
                  <th className="px-3 py-2.5 font-medium">ON / OFF</th>
                  {canManage && <th className="px-5 py-2.5" />}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {devices.map((d) => (
                  <tr key={d.id} className={!d.is_active ? 'opacity-70' : ''}>
                    <td className="px-5 py-3 font-medium text-ink">{d.device_name}</td>
                    <td className="px-3 py-3 font-mono text-xs text-ink-muted">{d.ip_address || '—'}</td>
                    <td className="px-3 py-3"><StatusDot status={d.status} /></td>
                    <td className="px-3 py-3 text-xs text-ink-muted whitespace-nowrap">{timeAgo(d.last_seen)}</td>
                    <td className="px-3 py-3">
                      {canManage
                        ? <Toggle checked={d.is_active} onChange={(v) => toggle(d, v)} label={`Switch ${d.device_name}`} />
                        : <Badge tone={d.is_active ? 'green' : 'slate'}>{d.is_active ? 'ON' : 'OFF'}</Badge>}
                    </td>
                    {canManage && (
                      <td className="px-5 py-3">
                        <div className="flex justify-end gap-2">
                          <Button size="sm" onClick={() => openEdit(d)}>Edit</Button>
                          <Button size="sm" variant="danger" onClick={() => remove(d)}>Delete</Button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : (
        <Card><Empty title="No devices yet">{canManage ? 'Add the device installed on your chimney with its name and IP address.' : 'Your industry owner can add devices.'}</Empty></Card>
      )}

      <Modal open={editing !== null} onClose={() => setEditing(null)} title={editing === 'new' ? 'Add device' : 'Edit device'}>
        <form onSubmit={submit} className="space-y-4">
          <Field label="Device name">
            <input className={inputCls} required value={form.device_name} onChange={set('device_name')} placeholder="Device 1" />
          </Field>
          <Field label="IP address">
            <input className={inputCls + ' font-mono'} required value={form.ip_address} onChange={set('ip_address')} placeholder="192.168.1.50" />
          </Field>
          <Field label="Chimney diameter (m)">
            <input className={inputCls} type="number" step="0.01" min={0.05} max={20} required value={form.stack_diameter_m} onChange={set('stack_diameter_m')} placeholder="1.2" />
          </Field>
          {formError && <Notice tone="red">{formError}</Notice>}
          <div className="flex justify-end gap-2 pt-2">
            <Button onClick={() => setEditing(null)}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={saving}>{saving ? 'Saving…' : editing === 'new' ? 'Add device' : 'Save'}</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
