'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';
import { api, Device, withFactory } from '@/lib/api';
import { fmtDateTime, fmtNum, timeAgo } from '@/lib/format';
import { Badge, Button, Card, CardHeader, Empty, Field, inputCls, Modal, Notice, Spinner, StatusDot, Toggle, useToast } from '../ui';
import type { TabProps } from '../IndustryWorkspace';

const FUELS = ['coal', 'pet coke', 'natural gas', 'furnace oil', 'LSHS', 'biomass', 'diesel'];

type Form = {
  device_id: string; device_name: string; stack_name: string; ip_address: string; mac_address: string;
  fuel_type: string; stack_height_m: string; stack_diameter_m: string; sampling_interval_sec: string;
  design_flow_nm3h: string; design_co2_pct: string; firmware_version: string;
};
const EMPTY: Form = {
  device_id: '', device_name: '', stack_name: '', ip_address: '', mac_address: '', fuel_type: 'coal',
  stack_height_m: '30', stack_diameter_m: '', sampling_interval_sec: '300', design_flow_nm3h: '', design_co2_pct: '', firmware_version: '',
};

function toForm(d: Device): Form {
  const s = (v: unknown) => (v === null || v === undefined ? '' : String(v));
  return {
    device_id: d.device_id, device_name: d.device_name, stack_name: s(d.stack_name), ip_address: s(d.ip_address),
    mac_address: s(d.mac_address), fuel_type: s(d.fuel_type) || 'coal', stack_height_m: s(d.stack_height_m),
    stack_diameter_m: s(d.stack_diameter_m), sampling_interval_sec: s(d.sampling_interval_sec || 300),
    design_flow_nm3h: s(d.design_flow_nm3h), design_co2_pct: s(d.design_co2_pct), firmware_version: s(d.firmware_version),
  };
}

function toPayload(f: Form) {
  const n = (v: string) => (v.trim() === '' ? null : Number(v));
  return {
    device_name: f.device_name.trim(), stack_name: f.stack_name.trim() || null, machine_name: f.stack_name.trim() || null,
    ip_address: f.ip_address.trim() || null, mac_address: f.mac_address.trim() || null, fuel_type: f.fuel_type || null,
    stack_height_m: n(f.stack_height_m), stack_diameter_m: n(f.stack_diameter_m),
    sampling_interval_sec: n(f.sampling_interval_sec) || 300, design_flow_nm3h: n(f.design_flow_nm3h), design_co2_pct: n(f.design_co2_pct),
  };
}

export function NodesTab({ factoryId, canManage }: TabProps) {
  const [devices, setDevices] = useState<Device[] | null>(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<Device | 'new' | null>(null);
  const [form, setForm] = useState<Form>(EMPTY);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [stream, setStream] = useState<Device | null>(null);
  const toast = useToast();

  const load = useCallback(() => {
    api<Device[]>(withFactory('/devices', factoryId)).then(setDevices).catch((e) => setError(e.message));
  }, [factoryId]);

  useEffect(() => {
    load();
    const t = setInterval(load, 20000);
    return () => clearInterval(t);
  }, [load]);

  const openNew = () => {
    const next = (devices?.length || 0) + 1;
    setForm({ ...EMPTY, device_name: `Node ${next} · `, device_id: 'ESP32-' });
    setFormError('');
    setEditing('new');
  };
  const openEdit = (d: Device) => { setForm(toForm(d)); setFormError(''); setEditing(d); };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true); setFormError('');
    try {
      if (editing === 'new') {
        await api('/devices/register', { method: 'POST', body: JSON.stringify({ ...toPayload(form), device_id: form.device_id.trim(), device_type: 'ESP32', factory_id: factoryId }) });
        toast('Node added and switched on');
      } else if (editing) {
        await api(`/devices/${editing.id}`, { method: 'PUT', body: JSON.stringify({ ...toPayload(form), firmware_version: form.firmware_version || null }) });
        toast('Node configuration saved');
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
    } catch (e: any) { toast(e.message); }
    load();
  };

  const remove = async (d: Device) => {
    if (!confirm(`Remove ${d.device_name} (${d.device_id})?`)) return;
    try {
      const r = await api<{ status: string; detail?: string }>(`/devices/${d.id}`, { method: 'DELETE' });
      toast(r.detail || 'Node removed');
      setEditing(null);
      load();
    } catch (e: any) { toast(e.message); }
  };

  if (error) return <Notice tone="red">{error}</Notice>;
  if (!devices) return <Spinner label="Loading nodes…" />;

  const set = (k: keyof Form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-ink-muted max-w-2xl">
          Each node is an ESP32 installed on an emission stack (chimney, kiln or boiler exhaust). It measures CO2 %, flue temperature and flue
          velocity and posts a reading every sampling interval. All nodes of the industry are consolidated in analytics and reports.
        </p>
        {canManage && <Button variant="primary" onClick={openNew}>+ Add node</Button>}
      </div>

      <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">
        {devices.map((d) => (
          <Card key={d.id} className={`p-5 ${!d.is_active ? 'opacity-70' : ''}`}>
            <div className="flex items-start justify-between gap-3 mb-4">
              <div className="min-w-0">
                <div className="font-semibold text-ink truncate">{d.device_name}</div>
                <div className="text-xs text-ink-faint font-mono mt-0.5">{d.device_id}</div>
              </div>
              {canManage ? <Toggle checked={d.is_active} onChange={(v) => toggle(d, v)} label="Switch node" /> : <Badge tone={d.is_active ? 'green' : 'slate'}>{d.is_active ? 'ON' : 'OFF'}</Badge>}
            </div>
            <div className="flex items-center justify-between mb-4">
              <StatusDot status={d.status} />
              <span className="text-[11px] text-ink-faint">last data {timeAgo(d.last_seen)}</span>
            </div>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
              <Info k="Stack" v={d.stack_name} />
              <Info k="Fuel" v={d.fuel_type} />
              <Info k="IP address" v={d.ip_address} mono />
              <Info k="Sampling" v={d.sampling_interval_sec ? `every ${d.sampling_interval_sec / 60 >= 1 ? `${d.sampling_interval_sec / 60} min` : `${d.sampling_interval_sec}s`}` : null} />
              <Info k="Stack Ø / height" v={d.stack_diameter_m ? `${d.stack_diameter_m} m / ${d.stack_height_m ?? '—'} m` : null} />
              <Info k="Design flow" v={d.design_flow_nm3h ? `${fmtNum(d.design_flow_nm3h)} Nm³/h` : null} />
              <Info k="Firmware" v={d.firmware_version} mono />
              <Info k="Added" v={fmtDateTime(d.created_at)} />
            </dl>
            <div className="flex gap-2 mt-5">
              <Button size="sm" onClick={() => setStream(d)}>Data stream</Button>
              {canManage && <Button size="sm" onClick={() => openEdit(d)}>Configure</Button>}
            </div>
          </Card>
        ))}
      </div>
      {!devices.length && <Card><Empty title="No nodes yet">Add the ESP32 node installed on your emission stack to start measuring.</Empty></Card>}

      <Modal open={editing !== null} onClose={() => setEditing(null)} title={editing === 'new' ? 'Add stack node' : 'Configure node'} wide>
        <form onSubmit={submit} className="space-y-5">
          <div className="grid md:grid-cols-2 gap-4">
            <Field label="Hardware ID *" hint="Printed on the node / set in firmware, e.g. ESP32-SF-003">
              <input className={inputCls + ' font-mono uppercase'} required value={form.device_id} onChange={set('device_id')} disabled={editing !== 'new'} />
            </Field>
            <Field label="Node name *"><input className={inputCls} required value={form.device_name} onChange={set('device_name')} /></Field>
            <Field label="Stack / source" hint="e.g. Kiln main stack, Boiler stack (6 TPH)"><input className={inputCls} value={form.stack_name} onChange={set('stack_name')} /></Field>
            <Field label="Fuel">
              <select className={inputCls} value={form.fuel_type} onChange={set('fuel_type')}>{FUELS.map((f) => <option key={f}>{f}</option>)}</select>
            </Field>
            <Field label="IP address"><input className={inputCls + ' font-mono'} placeholder="192.168.1.50" value={form.ip_address} onChange={set('ip_address')} /></Field>
            <Field label="MAC address"><input className={inputCls + ' font-mono'} placeholder="24:6F:28:AA:BB:CC" value={form.mac_address} onChange={set('mac_address')} /></Field>
            <Field label="Sampling interval (s)" hint="How often the node posts a reading (300 = 5 min)">
              <input className={inputCls} type="number" min={10} max={3600} value={form.sampling_interval_sec} onChange={set('sampling_interval_sec')} />
            </Field>
            <Field label="Stack diameter (m) *" hint="Needed to convert flue velocity to volumetric flow">
              <input className={inputCls} type="number" step="0.01" min={0.1} required value={form.stack_diameter_m} onChange={set('stack_diameter_m')} />
            </Field>
            <Field label="Stack height (m)"><input className={inputCls} type="number" step="0.1" value={form.stack_height_m} onChange={set('stack_height_m')} /></Field>
            <Field label="Design flue-gas flow (Nm³/h)" hint="Nominal flow — used for spike detection baseline">
              <input className={inputCls} type="number" value={form.design_flow_nm3h} onChange={set('design_flow_nm3h')} />
            </Field>
            <Field label="Design CO2 (% v/v)" hint="Typical stack CO2 concentration">
              <input className={inputCls} type="number" step="0.1" value={form.design_co2_pct} onChange={set('design_co2_pct')} />
            </Field>
            {editing !== 'new' && <Field label="Firmware version"><input className={inputCls + ' font-mono'} value={form.firmware_version} onChange={set('firmware_version')} /></Field>}
          </div>
          {editing === 'new' && (
            <Notice tone="slate">After adding, flash the node with this Hardware ID and point it to <span className="font-mono">POST /ingest</span>. It becomes <b>Online</b> as soon as the first reading arrives.</Notice>
          )}
          {formError && <Notice tone="red">{formError}</Notice>}
          <div className="flex justify-between gap-3">
            {editing && editing !== 'new' ? <Button variant="danger" onClick={() => remove(editing)}>Remove node</Button> : <span />}
            <div className="flex gap-2">
              <Button onClick={() => setEditing(null)}>Cancel</Button>
              <Button type="submit" variant="primary" disabled={saving}>{saving ? 'Saving…' : editing === 'new' ? 'Add node' : 'Save'}</Button>
            </div>
          </div>
        </form>
      </Modal>

      <Modal open={!!stream} onClose={() => setStream(null)} title={stream ? `Data stream · ${stream.device_name}` : ''} wide>
        {stream && <StreamTable device={stream} />}
      </Modal>
    </div>
  );
}

function Info({ k, v, mono }: { k: string; v: string | null | undefined; mono?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-ink-faint">{k}</dt>
      <dd className={`text-ink truncate ${mono ? 'font-mono' : ''}`}>{v || '—'}</dd>
    </div>
  );
}

interface Raw { timestamp: string; co2_pct: number | null; flue_temp_c: number | null; velocity_ms: number | null; flow_nm3h: number | null; co2_kg_h: number | null; co2_kg: number | null; pressure: number | null }

function StreamTable({ device }: { device: Device }) {
  const [rows, setRows] = useState<Raw[] | null>(null);
  useEffect(() => {
    const load = () => api<Raw[]>(`/emissions/readings?device_id=${device.id}&limit=25`).then(setRows).catch(() => setRows([]));
    load();
    const t = setInterval(load, 10000);
    return () => clearInterval(t);
  }, [device.id]);
  if (!rows) return <Spinner />;
  if (!rows.length) return <Empty title="No readings received yet" />;
  return (
    <div className="overflow-x-auto">
      <p className="text-xs text-ink-muted mb-3">Latest raw readings as received from the node (CO2 %, flue temperature, velocity, ambient pressure) and what the platform derives from them (normalised flow, CO2 mass rate). Refreshes every 10 s.</p>
      <table className="w-full text-xs">
        <thead>
          <tr className="text-left text-[10px] uppercase tracking-wider text-ink-faint border-b border-border">
            <th className="py-2 pr-2">Time (IST)</th><th className="py-2 px-2 text-right">CO2 %</th><th className="py-2 px-2 text-right">Flue °C</th>
            <th className="py-2 px-2 text-right">Velocity m/s</th><th className="py-2 px-2 text-right">Pressure hPa</th>
            <th className="py-2 px-2 text-right">Flow Nm³/h</th><th className="py-2 pl-2 text-right">CO2 kg/h</th>
          </tr>
        </thead>
        <tbody className="font-mono">
          {rows.map((r) => (
            <tr key={r.timestamp} className="border-b border-border-muted">
              <td className="py-1.5 pr-2">{new Date(r.timestamp).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata' })}</td>
              <td className="py-1.5 px-2 text-right">{fmtNum(r.co2_pct, 2)}</td>
              <td className="py-1.5 px-2 text-right">{fmtNum(r.flue_temp_c, 1)}</td>
              <td className="py-1.5 px-2 text-right">{fmtNum(r.velocity_ms, 2)}</td>
              <td className="py-1.5 px-2 text-right">{fmtNum(r.pressure, 1)}</td>
              <td className="py-1.5 px-2 text-right">{fmtNum(r.flow_nm3h)}</td>
              <td className="py-1.5 pl-2 text-right font-semibold">{fmtNum(r.co2_kg_h)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
