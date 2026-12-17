/** Reading ingestion from CO2 devices, and the alerts API. */
import { Hono } from 'hono';
import { body, requireUser } from '../auth';
import { db, HttpError, Sql } from '../db';
import { DEFAULT_SAMPLING_SEC, DEVICE_COLS, Ingestor } from '../emissions';
import { iso } from '../time';
import type { AppEnv, DeviceRow, UserRow } from '../types';
import { cleanIp } from './devices';

export async function findNode(sql: Sql, ip: unknown, deviceId: unknown): Promise<DeviceRow | null> {
  if (typeof deviceId === 'string' && deviceId.trim()) {
    return sql.one<DeviceRow>(`SELECT ${DEVICE_COLS} FROM devices WHERE archived IS NOT TRUE AND device_id = $1`, [deviceId.trim().toUpperCase()]);
  }
  if (typeof ip === 'string' && ip.trim()) {
    let v = ip.trim();
    try { v = cleanIp(v); } catch { /* look up as given */ }
    return sql.one<DeviceRow>(`SELECT ${DEVICE_COLS} FROM devices WHERE archived IS NOT TRUE AND ip_address = $1`, [v]);
  }
  return null;
}

const NUMERIC = ['co2_pct', 'flue_temp_c', 'velocity_ms', 'pressure', 'flow_nm3h'];
export function validateReading(b: Record<string, any>) {
  for (const k of NUMERIC) {
    if (b[k] !== undefined && b[k] !== null && (typeof b[k] !== 'number' || !Number.isFinite(b[k]))) throw new HttpError(422, `${k} must be a number`);
  }
  if (b.co2_pct != null && (b.co2_pct < 0 || b.co2_pct > 100)) throw new HttpError(422, 'co2_pct must be between 0 and 100');
  if (b.velocity_ms != null && b.velocity_ms < 0) throw new HttpError(422, 'velocity_ms must be >= 0');
  if (b.flow_nm3h != null && b.flow_nm3h < 0) throw new HttpError(422, 'flow_nm3h must be >= 0');
  if (b.pressure != null && b.pressure <= 0) throw new HttpError(422, 'pressure must be > 0');
}

export const ingest = new Hono<AppEnv>();

/**
 * One reading from a CO2 device. The device identifies itself by `ip_address` (as entered in
 * the panel) or by its device code `device_id`. Readings from a device that is OFF get 409.
 */
ingest.post('/ingest', async (c) => {
  const b = await body<Record<string, any>>(c);
  if (!b.ip_address && !b.device_id) throw new HttpError(422, 'Send ip_address (or device_id)');
  validateReading(b);
  const sql = db(c.env);
  const device = await findNode(sql, b.ip_address, b.device_id);
  if (!device) throw new HttpError(404, `No device registered for ${b.ip_address || b.device_id}`);
  if (!device.is_active) throw new HttpError(409, 'Device is switched off');
  const ing = new Ingestor();
  const r = ing.add(device, b, 'device');
  await ing.flush(sql);
  return c.json({
    status: 'success', node: device.device_name, co2_kg_h: r.co2_kg_h, flow_nm3h: r.flow_nm3h,
    sampling_interval_sec: device.sampling_interval_sec || DEFAULT_SAMPLING_SEC,
  }, 201);
});

// --------------------------------------------------------------------------- //
// Alerts raised by the CO2 engine (period increases, annual limit, emission spikes)
// --------------------------------------------------------------------------- //
const ALERT_COLS = `id, device_id, factory_id, alert_type, lower(severity::text) AS severity, lower(status::text) AS status, title, message,
  metric_value, threshold_value, triggered_at, acknowledged_at, resolved_at, created_at`;
const alertOut = (a: any) => ({
  alert_type: a.alert_type, severity: a.severity, title: a.title, message: a.message, metric_value: a.metric_value,
  threshold_value: a.threshold_value, id: a.id, device_id: a.device_id, factory_id: a.factory_id, status: a.status,
  triggered_at: iso(a.triggered_at), acknowledged_at: iso(a.acknowledged_at), resolved_at: iso(a.resolved_at), created_at: iso(a.created_at),
});

export const alerts = new Hono<AppEnv>();
alerts.use('*', requireUser);

alerts.get('/', async (c) => {
  const me = c.var.user;
  const params: unknown[] = [];
  const where: string[] = [];
  if (me.role !== 'admin') { params.push(me.factory_id ?? -1); where.push(`factory_id = $${params.length}`); }
  else if (c.req.query('factory_id')) { params.push(Number(c.req.query('factory_id'))); where.push(`factory_id = $${params.length}`); }
  const st = c.req.query('status');
  if (st && ['active', 'acknowledged', 'resolved'].includes(st)) { params.push(st.toUpperCase()); where.push(`status = $${params.length}::alertstatus`); }
  const limit = Math.min(Math.max(Number(c.req.query('limit') || 100) || 100, 1), 500);
  const rows = await db(c.env).q(
    `SELECT ${ALERT_COLS} FROM alerts ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY triggered_at DESC LIMIT ${limit}`, params);
  return c.json(rows.map(alertOut));
});

async function setStatus(sql: Sql, id: number, user: UserRow, resolve: boolean) {
  const a = await sql.one<{ factory_id: number }>(`SELECT factory_id FROM alerts WHERE id = $1`, [id]);
  if (!a) throw new HttpError(404, 'Alert not found');
  if (user.role !== 'admin' && a.factory_id !== user.factory_id) throw new HttpError(403, 'Not authorized');
  const row = resolve
    ? await sql.one(
      `UPDATE alerts SET status = 'RESOLVED', resolved_at = now(), acknowledged_at = COALESCE(acknowledged_at, now()),
              acknowledged_by = COALESCE(acknowledged_by, $2) WHERE id = $1 RETURNING ${ALERT_COLS}`, [id, user.id])
    : await sql.one(
      `UPDATE alerts SET status = 'ACKNOWLEDGED', acknowledged_at = now(), acknowledged_by = $2 WHERE id = $1 RETURNING ${ALERT_COLS}`, [id, user.id]);
  return alertOut(row);
}

alerts.post('/:id/acknowledge', async (c) => c.json(await setStatus(db(c.env), Number(c.req.param('id')), c.var.user, false)));
alerts.post('/:id/resolve', async (c) => c.json(await setStatus(db(c.env), Number(c.req.param('id')), c.var.user, true)));
