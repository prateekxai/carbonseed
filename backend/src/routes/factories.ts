import { Hono } from 'hono';
import { body, FACTORY_COLS, requireAdmin, requireUser } from '../auth';
import { db, HttpError, Sql } from '../db';
import { iso } from '../time';
import type { AppEnv, FactoryRow } from '../types';

export const FACTORY_FIELDS = ['name', 'location', 'industry', 'contact_email', 'contact_phone', 'cto_number', 'pcb_category',
  'annual_co2_limit_t', 'daily_threshold_pct', 'weekly_threshold_pct', 'monthly_threshold_pct'] as const;
const NUMERIC = new Set(['annual_co2_limit_t', 'daily_threshold_pct', 'weekly_threshold_pct', 'monthly_threshold_pct']);

export function factoryOut(f: FactoryRow) {
  return {
    name: f.name, location: f.location, industry: f.industry, contact_email: f.contact_email, contact_phone: f.contact_phone,
    cto_number: f.cto_number, pcb_category: f.pcb_category, annual_co2_limit_t: f.annual_co2_limit_t,
    daily_threshold_pct: f.daily_threshold_pct, weekly_threshold_pct: f.weekly_threshold_pct, monthly_threshold_pct: f.monthly_threshold_pct,
    id: f.id, simulation_enabled: !!f.simulation_enabled, created_at: iso(f.created_at),
  };
}

/** Validate factory fields of a request body; returns only the keys present. */
export function factoryFields(b: Record<string, any>, requireName: boolean): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of FACTORY_FIELDS) {
    if (!(k in b)) continue;
    const v = b[k];
    if (v === null) { out[k] = null; continue; }
    if (NUMERIC.has(k)) {
      if (typeof v !== 'number' || !Number.isFinite(v)) throw new HttpError(422, `${k} must be a number`);
      out[k] = v;
    } else {
      if (typeof v !== 'string') throw new HttpError(422, `${k} must be a string`);
      out[k] = v;
    }
  }
  if (requireName && (typeof out.name !== 'string' || !(out.name as string).trim())) throw new HttpError(422, 'name is required');
  if ('name' in out && out.name === null) throw new HttpError(422, 'name cannot be empty');
  return out;
}

export async function withStats(sql: Sql, factories: FactoryRow[]) {
  const ids = factories.map((f) => f.id);
  if (!ids.length) return [];
  const [nodes, users, alerts] = await Promise.all([
    sql.q<{ factory_id: number; n: number }>(`SELECT factory_id, COUNT(*)::int AS n FROM devices WHERE factory_id = ANY($1::int[]) AND archived IS NOT TRUE GROUP BY factory_id`, [ids]),
    sql.q<{ factory_id: number; n: number }>(`SELECT factory_id, COUNT(*)::int AS n FROM users WHERE factory_id = ANY($1::int[]) GROUP BY factory_id`, [ids]),
    sql.q<{ factory_id: number; n: number }>(`SELECT factory_id, COUNT(*)::int AS n FROM alerts WHERE factory_id = ANY($1::int[]) AND status = 'ACTIVE' GROUP BY factory_id`, [ids]),
  ]);
  const m = (rows: { factory_id: number; n: number }[]) => new Map(rows.map((r) => [r.factory_id, r.n]));
  const [nm, um, am] = [m(nodes), m(users), m(alerts)];
  return factories.map((f) => ({ ...factoryOut(f), device_count: nm.get(f.id) || 0, user_count: um.get(f.id) || 0, active_alerts: am.get(f.id) || 0 }));
}

export async function insertFactory(sql: Sql, input: Record<string, unknown>, simulation = false): Promise<FactoryRow> {
  // same defaults as before: 15 % daily, 10 % weekly and monthly increase thresholds
  const data: Record<string, unknown> = {
    ...input,
    daily_threshold_pct: input.daily_threshold_pct ?? 15,
    weekly_threshold_pct: input.weekly_threshold_pct ?? 10,
    monthly_threshold_pct: input.monthly_threshold_pct ?? 10,
  };
  const keys = Object.keys(data).filter((k) => data[k] !== null && data[k] !== undefined);
  const cols = [...keys, 'simulation_enabled', 'created_at'];
  const vals = keys.map((_, i) => `$${i + 1}`);
  const row = await sql.one<FactoryRow>(
    `INSERT INTO factories (${cols.join(', ')}) VALUES (${[...vals, `$${keys.length + 1}`, 'now()'].join(', ')}) RETURNING ${FACTORY_COLS}`,
    [...keys.map((k) => data[k]), simulation]);
  return row!;
}

const app = new Hono<AppEnv>();
app.use('*', requireUser);

app.post('/', async (c) => {
  requireAdmin(c.var.user);
  const data = factoryFields(await body(c), true);
  return c.json(factoryOut(await insertFactory(db(c.env), data)));
});

app.get('/', async (c) => {
  const me = c.var.user;
  const sql = db(c.env);
  let rows: FactoryRow[];
  if (me.role === 'admin') rows = await sql.q<FactoryRow>(`SELECT ${FACTORY_COLS} FROM factories ORDER BY id`);
  else if (!me.factory_id) return c.json([]);
  else rows = await sql.q<FactoryRow>(`SELECT ${FACTORY_COLS} FROM factories WHERE id = $1`, [me.factory_id]);
  return c.json(await withStats(sql, rows));
});

app.get('/:id', async (c) => {
  const me = c.var.user;
  const id = Number(c.req.param('id'));
  if (me.role !== 'admin' && me.factory_id !== id) throw new HttpError(403, 'Not authorized to view this industry');
  const sql = db(c.env);
  const f = await sql.one<FactoryRow>(`SELECT ${FACTORY_COLS} FROM factories WHERE id = $1`, [id]);
  if (!f) throw new HttpError(404, 'Industry not found');
  return c.json((await withStats(sql, [f]))[0]);
});

app.put('/:id', async (c) => {
  const me = c.var.user;
  const id = Number(c.req.param('id'));
  if (me.role !== 'admin' && !(me.role === 'factory_owner' && me.factory_id === id)) {
    throw new HttpError(403, 'Not authorized to update this industry');
  }
  const data = factoryFields(await body(c), false);
  if (me.role !== 'admin') delete data.annual_co2_limit_t; // the permitted limit is set by the super admin only
  const sql = db(c.env);
  const keys = Object.keys(data);
  const f = keys.length
    ? await sql.one<FactoryRow>(
      `UPDATE factories SET ${keys.map((k, i) => `${k} = $${i + 2}`).join(', ')}, updated_at = now() WHERE id = $1 RETURNING ${FACTORY_COLS}`,
      [id, ...keys.map((k) => data[k])])
    : await sql.one<FactoryRow>(`SELECT ${FACTORY_COLS} FROM factories WHERE id = $1`, [id]);
  if (!f) throw new HttpError(404, 'Industry not found');
  return c.json(factoryOut(f));
});

app.delete('/:id', async (c) => {
  requireAdmin(c.var.user);
  const id = Number(c.req.param('id'));
  const sql = db(c.env);
  if (!(await sql.one(`SELECT id FROM factories WHERE id = $1`, [id]))) throw new HttpError(404, 'Industry not found');
  await sql.tx([
    [`DELETE FROM emission_hourly WHERE factory_id = $1`, [id]],
    [`DELETE FROM electricity_entries WHERE factory_id = $1`, [id]],
    [`DELETE FROM alerts WHERE factory_id = $1`, [id]],
    [`DELETE FROM signals WHERE factory_id = $1`, [id]],
    [`DELETE FROM sensor_readings WHERE device_id IN (SELECT id FROM devices WHERE factory_id = $1)`, [id]],
    [`DELETE FROM devices WHERE factory_id = $1`, [id]],
    [`DELETE FROM reports WHERE factory_id = $1`, [id]],
    [`UPDATE users SET factory_id = NULL WHERE factory_id = $1`, [id]],
    [`DELETE FROM factories WHERE id = $1`, [id]],
  ]);
  return c.json({ status: 'deleted', factory_id: id });
});

export default app;
