/**
 * CO2 devices on chimneys. The industry adds a device with a name, its IP address and the
 * chimney diameter, and can rename it, switch it ON/OFF or delete it. A device that is OFF is
 * skipped by the simulator and its readings are rejected by /ingest.
 */
import { Hono } from 'hono';
import { body, checkDeviceAccess, qInt, requireManager, requireUser, resolveFactory } from '../auth';
import { db, HttpError, Sql } from '../db';
import { DEVICE_COLS, forgetTypical, nodeStatus } from '../emissions';
import { iso } from '../time';
import type { AppEnv, DeviceRow, UserRow } from '../types';

export function deviceOut(d: DeviceRow) {
  return {
    id: d.id, device_id: d.device_id, device_name: d.device_name, factory_id: d.factory_id,
    ip_address: d.ip_address, stack_diameter_m: d.stack_diameter_m, is_active: !!d.is_active,
    last_seen: iso(d.last_seen), created_at: iso(d.created_at), status: nodeStatus(d),
  };
}

/** Validate and normalise an IPv4 / IPv6 address (same canonical form as Python's ipaddress). */
export function cleanIp(value: string): string {
  const v = value.trim();
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(v);
  if (m) {
    const parts = m.slice(1);
    if (parts.every((p) => (p === '0' || !p.startsWith('0')) && Number(p) <= 255)) return parts.map(Number).join('.');
  } else if (v.includes(':') && /^[0-9a-fA-F:.]+$/.test(v)) {
    try {
      return new URL(`http://[${v}]/`).hostname.slice(1, -1);
    } catch { /* fall through */ }
  }
  throw new HttpError(422, 'Enter a valid IP address, e.g. 192.168.1.50');
}

async function checkIpFree(sql: Sql, ip: string, excludeId?: number) {
  const row = await sql.one(
    `SELECT id FROM devices WHERE ip_address = $1 AND archived IS NOT TRUE AND ($2::int IS NULL OR id <> $2::int)`, [ip, excludeId ?? null]);
  if (row) throw new HttpError(409, 'Another device already uses this IP address');
}

async function newCode(sql: Sql): Promise<string> {
  for (;;) {
    const code = `NODE-${[...crypto.getRandomValues(new Uint8Array(3))].map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
    if (!(await sql.one(`SELECT id FROM devices WHERE device_id = $1`, [code]))) return code;
  }
}

async function getDevice(sql: Sql, id: number, user: UserRow): Promise<DeviceRow> {
  const d = await sql.one<DeviceRow>(`SELECT ${DEVICE_COLS} FROM devices WHERE id = $1`, [id]);
  if (!d || d.archived) throw new HttpError(404, 'Device not found');
  checkDeviceAccess(user, d);
  return d;
}

function checkName(v: unknown) {
  if (typeof v !== 'string' || !v.trim() || v.length > 255) throw new HttpError(422, 'device_name must be 1-255 characters');
  return v.trim();
}
function checkDiameter(v: unknown) {
  if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0 || v > 20) throw new HttpError(422, 'stack_diameter_m must be greater than 0 and at most 20');
  return v;
}

const app = new Hono<AppEnv>();
app.use('*', requireUser);

app.get('/', async (c) => {
  const me = c.var.user;
  const fid = qInt(c, 'factory_id');
  const sql = db(c.env);
  const rows = me.role !== 'admin'
    ? await sql.q<DeviceRow>(`SELECT ${DEVICE_COLS} FROM devices WHERE archived IS NOT TRUE AND factory_id = $1 ORDER BY factory_id, id`, [me.factory_id ?? -1])
    : fid
      ? await sql.q<DeviceRow>(`SELECT ${DEVICE_COLS} FROM devices WHERE archived IS NOT TRUE AND factory_id = $1 ORDER BY factory_id, id`, [fid])
      : await sql.q<DeviceRow>(`SELECT ${DEVICE_COLS} FROM devices WHERE archived IS NOT TRUE ORDER BY factory_id, id`);
  return c.json(rows.map(deviceOut));
});

/** Add a device: name + IP address + chimney diameter. It is switched ON straight away. */
app.post('/', async (c) => {
  const me = c.var.user;
  requireManager(me);
  const b = await body<{ device_name?: string; ip_address?: string; stack_diameter_m?: number; factory_id?: number }>(c);
  const name = checkName(b.device_name);
  if (typeof b.ip_address !== 'string') throw new HttpError(422, 'ip_address is required');
  const diameter = checkDiameter(b.stack_diameter_m);
  const sql = db(c.env);
  const factory = await resolveFactory(sql, me, b.factory_id);
  const ip = cleanIp(b.ip_address);
  await checkIpFree(sql, ip);
  const d = await sql.one<DeviceRow>(
    `INSERT INTO devices (device_id, device_name, factory_id, ip_address, stack_diameter_m, is_active, archived, last_seen, sampling_interval_sec, created_at)
     VALUES ($1, $2, $3, $4, $5, true, false, now(), 300, now()) RETURNING ${DEVICE_COLS}`,
    [await newCode(sql), name, factory.id, ip, diameter]);
  return c.json(deviceOut(d!), 201);
});

/** Edit a device's name, IP address or chimney diameter. */
app.put('/:id', async (c) => {
  const me = c.var.user;
  requireManager(me);
  const sql = db(c.env);
  const d = await getDevice(sql, Number(c.req.param('id')), me);
  const b = await body<Record<string, unknown>>(c);
  const set: Record<string, unknown> = {};
  if (b.device_name !== undefined && b.device_name !== null) set.device_name = checkName(b.device_name);
  if (b.ip_address !== undefined && b.ip_address !== null && b.ip_address !== '') {
    if (typeof b.ip_address !== 'string') throw new HttpError(422, 'ip_address must be a string');
    set.ip_address = cleanIp(b.ip_address);
    await checkIpFree(sql, set.ip_address as string, d.id);
  }
  if (b.stack_diameter_m !== undefined && b.stack_diameter_m !== null) set.stack_diameter_m = checkDiameter(b.stack_diameter_m);
  const keys = Object.keys(set);
  const out = keys.length
    ? await sql.one<DeviceRow>(
      `UPDATE devices SET ${keys.map((k, i) => `${k} = $${i + 2}`).join(', ')}, updated_at = now() WHERE id = $1 RETURNING ${DEVICE_COLS}`,
      [d.id, ...keys.map((k) => set[k])])
    : d;
  forgetTypical(d.id);
  return c.json(deviceOut(out!));
});

/** Switch a device ON or OFF (omit `enabled` to flip). */
app.post('/:id/toggle', async (c) => {
  const me = c.var.user;
  requireManager(me);
  const sql = db(c.env);
  const d = await getDevice(sql, Number(c.req.param('id')), me);
  const q = c.req.query('enabled');
  const on = q === undefined ? !d.is_active : ['true', '1', 'yes', 'on'].includes(q.toLowerCase());
  // the switch-on moment starts a fresh measurement window (no back-fill of the OFF time)
  const out = await sql.one<DeviceRow>(
    `UPDATE devices SET is_active = $2, last_seen = CASE WHEN $2 THEN now() ELSE last_seen END, updated_at = now()
     WHERE id = $1 RETURNING ${DEVICE_COLS}`, [d.id, on]);
  return c.json(deviceOut(out!));
});

/** Delete a device. If it already measured emissions, those stay in past reports. */
app.delete('/:id', async (c) => {
  const me = c.var.user;
  requireManager(me);
  const sql = db(c.env);
  const d = await getDevice(sql, Number(c.req.param('id')), me);
  const history = await sql.one(`SELECT id FROM emission_hourly WHERE device_id = $1 LIMIT 1`, [d.id]);
  if (history) {
    await sql.q(`UPDATE devices SET archived = true, is_active = false, updated_at = now() WHERE id = $1`, [d.id]);
  } else {
    await sql.tx([
      [`DELETE FROM sensor_readings WHERE device_id = $1`, [d.id]],
      [`DELETE FROM alerts WHERE device_id = $1`, [d.id]],
      [`DELETE FROM signals WHERE device_id = $1`, [d.id]],
      [`DELETE FROM devices WHERE id = $1`, [d.id]],
    ]);
  }
  return c.json({ status: 'deleted' });
});

export default app;
