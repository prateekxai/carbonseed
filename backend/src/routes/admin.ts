/** Super admin console (all industries at a glance, onboarding, platform settings) and the simulator API. */
import { Hono } from 'hono';
import { body, FACTORY_COLS, hashPassword, qInt, requireAdmin, requireManager, requireUser, checkDeviceAccess } from '../auth';
import { db, HttpError } from '../db';
import {
  annualProjection, co2RateKgH, comparisonsFrom, DEVICE_COLS, fyAggregates, getConfig, Ingestor, nodeStatus,
  normalisedFlowNm3h, periodSums, round, scope2Entries, standardIntervals,
} from '../emissions';
import { simulateTick, simulationStats } from '../simulation';
import { SyntheticGenerator } from '../synthetic';
import { cdate, fyLabel, fyStart, istToday, nowUtc, toDate } from '../time';
import type { AppEnv, DeviceRow, FactoryRow } from '../types';
import { factoryFields, factoryOut, insertFactory } from './factories';
import { findNode, validateReading } from './data';

export const admin = new Hono<AppEnv>();
admin.use('*', requireUser);

/** Every industry with its emissions, comparisons, limit utilisation and device health. */
admin.get('/overview', async (c) => {
  requireAdmin(c.var.user);
  const sql = db(c.env);
  const now = nowUtc();
  const factories = await sql.q<FactoryRow>(`SELECT ${FACTORY_COLS} FROM factories ORDER BY id`);
  const ids = factories.map((f) => f.id);
  const plan = standardIntervals(now);
  const fys = fyStart(istToday(now));
  const [cfg, sums, agg, s2, devices, alertRows, owners, sim] = await Promise.all([
    getConfig(sql),
    periodSums(sql, ids, plan.intervals, now),
    fyAggregates(sql, ids, now),
    scope2Entries(sql, ids, fys, cdate(fys.getUTCFullYear() + 1, 4, 1)),
    ids.length ? sql.q<DeviceRow>(`SELECT ${DEVICE_COLS} FROM devices WHERE factory_id = ANY($1::int[]) AND archived IS NOT TRUE`, [ids]) : Promise.resolve([]),
    sql.q<{ factory_id: number; n: number }>(`SELECT factory_id, COUNT(*)::int AS n FROM alerts WHERE status = 'ACTIVE' GROUP BY factory_id`),
    sql.q<{ factory_id: number; email: string }>(`SELECT factory_id, email FROM users WHERE role = 'FACTORY_OWNER' ORDER BY id`),
    simulationStats(sql),
  ]);
  const alertMap = new Map(alertRows.map((r) => [r.factory_id, r.n]));
  const ownerMap = new Map<number, string>();
  for (const o of owners) if (o.factory_id && !ownerMap.has(o.factory_id)) ownerMap.set(o.factory_id, o.email);
  const totals = { today_t: 0, mtd_t: 0, fytd_scope1_t: 0, fytd_scope2_t: 0, nodes: 0, nodes_online: 0, active_alerts: 0 };
  const industries = factories.map((f) => {
    const devs = devices.filter((d) => d.factory_id === f.id);
    const online = devs.filter((d) => nodeStatus(d, now) === 'online').length;
    const comp = comparisonsFrom(f, sums, plan);
    const today = comp.day.to_date, week = comp.week.to_date, month = comp.month.to_date;
    const annual = annualProjection(f, now, agg.get(f.id)!, s2.get(f.id)!);
    const alerts = alertMap.get(f.id) || 0;
    const lastSeen = devs.map((d) => toDate(d.last_seen)).filter(Boolean).sort((a, b) => b!.getTime() - a!.getTime())[0] || null;
    totals.today_t += today.current_kg / 1000;
    totals.mtd_t += month.current_kg / 1000;
    totals.fytd_scope1_t += annual.ytd_scope1_t;
    totals.fytd_scope2_t += annual.ytd_scope2_t;
    totals.nodes += devs.length;
    totals.nodes_online += online;
    totals.active_alerts += alerts;
    return {
      id: f.id, name: f.name, industry: f.industry, location: f.location, owner: ownerMap.get(f.id) ?? null,
      nodes_total: devs.length, nodes_online: online, nodes_on: devs.filter((d) => d.is_active).length,
      today_kg: today.current_kg, today_change_pct: today.change_pct,
      week_kg: week.current_kg, week_change_pct: week.change_pct, week_status: week.status,
      month_kg: month.current_kg, month_change_pct: month.change_pct,
      fytd_scope1_t: annual.ytd_scope1_t, fytd_scope2_t: annual.ytd_scope2_t, fytd_total_t: annual.ytd_total_t,
      annual_limit_t: f.annual_co2_limit_t, projected_total_t: annual.projected_total_t,
      projected_utilisation_pct: annual.projected_utilisation_pct, active_alerts: alerts,
      simulation_enabled: !!f.simulation_enabled, last_data: lastSeen ? lastSeen.toISOString() : null,
    };
  });
  return c.json({
    generated_at: now.toISOString(), fy_label: fyLabel(fys),
    totals: {
      today_t: round(totals.today_t, 2), mtd_t: round(totals.mtd_t, 2), fytd_scope1_t: round(totals.fytd_scope1_t, 2),
      fytd_scope2_t: round(totals.fytd_scope2_t, 2), nodes: totals.nodes, nodes_online: totals.nodes_online,
      active_alerts: totals.active_alerts, fytd_total_t: round(totals.fytd_scope1_t + totals.fytd_scope2_t, 2),
      industries: industries.length,
    },
    industries, config: cfg, simulation: sim,
  });
});

admin.get('/config', async (c) => {
  requireAdmin(c.var.user);
  return c.json(await getConfig(db(c.env)));
});

/** Grid emission factor (applies to new Scope 2 entries) and the global simulation switch. */
admin.put('/config', async (c) => {
  requireAdmin(c.var.user);
  const b = await body<Record<string, any>>(c);
  const set: Record<string, unknown> = {};
  if (b.grid_emission_factor !== undefined && b.grid_emission_factor !== null) {
    if (typeof b.grid_emission_factor !== 'number' || !(b.grid_emission_factor > 0 && b.grid_emission_factor < 5)) {
      throw new HttpError(422, 'grid_emission_factor must be between 0 and 5');
    }
    set.grid_emission_factor = b.grid_emission_factor;
  }
  if (b.emission_factor_source !== undefined) set.emission_factor_source = b.emission_factor_source;
  if (b.simulation_enabled !== undefined && b.simulation_enabled !== null) set.simulation_enabled = !!b.simulation_enabled;
  if (b.simulation_interval_sec !== undefined && b.simulation_interval_sec !== null) {
    const v = b.simulation_interval_sec;
    if (!Number.isInteger(v) || v < 5 || v > 300) throw new HttpError(422, 'simulation_interval_sec must be between 5 and 300');
    set.simulation_interval_sec = v;
  }
  const sql = db(c.env);
  await getConfig(sql); // make sure the row exists
  const keys = Object.keys(set);
  if (keys.length) {
    await sql.q(`UPDATE platform_config SET ${keys.map((k, i) => `${k} = $${i + 1}`).join(', ')}, updated_at = now() WHERE id = 1`,
      keys.map((k) => set[k]));
  }
  return c.json(await getConfig(sql));
});

/** Onboard an industry together with its owner login. */
admin.post('/industries', async (c) => {
  requireAdmin(c.var.user);
  const b = await body<Record<string, any>>(c);
  const data = factoryFields(b, true);
  const email = typeof b.owner_email === 'string' ? b.owner_email.trim() : '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(422, 'owner_email is not a valid email address');
  if (typeof b.owner_name !== 'string' || !b.owner_name.trim()) throw new HttpError(422, 'owner_name is required');
  if (typeof b.owner_password !== 'string' || b.owner_password.length < 6) throw new HttpError(422, 'owner_password must be at least 6 characters');
  const sql = db(c.env);
  if (await sql.one(`SELECT id FROM users WHERE email = $1`, [email])) throw new HttpError(400, 'A user with this email already exists');
  const f = await insertFactory(sql, data, !!b.simulation_enabled);
  await sql.q(
    `INSERT INTO users (email, full_name, role, hashed_password, factory_id, is_active, created_at)
     VALUES ($1, $2, 'FACTORY_OWNER', $3, $4, true, now())`,
    [email, b.owner_name.trim(), await hashPassword(b.owner_password), f.id]);
  return c.json(factoryOut(f), 201);
});

/** Switch the synthetic data stream ON/OFF for one industry. */
admin.post('/industries/:id/simulation', async (c) => {
  requireAdmin(c.var.user);
  const q = (c.req.query('enabled') || '').toLowerCase();
  if (!['true', 'false', '1', '0'].includes(q)) throw new HttpError(422, 'enabled must be true or false');
  const f = await db(c.env).one<FactoryRow>(
    `UPDATE factories SET simulation_enabled = $2, updated_at = now() WHERE id = $1 RETURNING ${FACTORY_COLS}`,
    [Number(c.req.param('id')), q === 'true' || q === '1']);
  if (!f) throw new HttpError(404, 'Factory not found');
  return c.json(factoryOut(f));
});

// ---------------------------------------------------------------------------
// Simulator API
// ---------------------------------------------------------------------------
export const simulator = new Hono<AppEnv>();
simulator.use('*', requireUser);

/** Generate (without storing) the payloads a device would send over the last N minutes. */
simulator.get('/synthetic', async (c) => {
  const minutes = qInt(c, 'minutes') ?? 60;
  if (minutes < 1 || minutes > 7 * 24 * 60) throw new HttpError(422, 'minutes must be between 1 and 10080');
  const sql = db(c.env);
  const d = await findNode(sql, c.req.query('ip_address'), c.req.query('device_id'));
  if (!d) throw new HttpError(404, 'Device not found');
  checkDeviceAccess(c.var.user, d);
  const f = (await sql.one<FactoryRow>(`SELECT ${FACTORY_COLS} FROM factories WHERE id = $1`, [d.factory_id]))!;
  const interval = qInt(c, 'interval_sec') ?? d.sampling_interval_sec ?? 300;
  const end = toDate(c.req.query('end')) || nowUtc();
  const n = Math.min(Math.floor((minutes * 60) / interval) + 1, 5000);
  const gen = new SyntheticGenerator();
  const start = end.getTime() - interval * 1000 * (n - 1);
  const payloads = Array.from({ length: n }, (_, i) => {
    const p: Record<string, any> = gen.payload(d, f, new Date(start + interval * 1000 * i), interval);
    const flow = normalisedFlowNm3h(p.velocity_ms, d.stack_diameter_m || 1, p.flue_temp_c, p.pressure / 10);
    p._derived = { flow_nm3h: round(flow, 1), co2_kg_h: round(co2RateKgH(p.co2_pct, flow), 2) };
    return p;
  });
  return c.json({ device_id: d.device_id, interval_sec: interval, count: payloads.length, payloads });
});

/** Run one simulation round immediately (super admin). */
simulator.post('/tick', async (c) => {
  requireAdmin(c.var.user);
  return c.json(await simulateTick(db(c.env), { force: true }));
});

simulator.get('/status', async (c) => {
  requireAdmin(c.var.user);
  const sql = db(c.env);
  const [cfg, factories, devices, loop] = await Promise.all([
    getConfig(sql),
    sql.q<FactoryRow>(`SELECT ${FACTORY_COLS} FROM factories ORDER BY id`),
    sql.q<{ factory_id: number; n: number }>(
      `SELECT factory_id, COUNT(*)::int AS n FROM devices WHERE is_active IS TRUE AND archived IS NOT TRUE GROUP BY factory_id`),
    simulationStats(sql),
  ]);
  const on = new Map(devices.map((d) => [d.factory_id, d.n]));
  return c.json({
    enabled: cfg.simulation_enabled, interval_sec: cfg.simulation_interval_sec, loop,
    industries: factories.map((f) => ({ id: f.id, name: f.name, simulation_enabled: !!f.simulation_enabled, nodes_on: on.get(f.id) || 0 })),
  });
});

/** Push a batch of hand-written payloads through the real ingestion pipeline. */
simulator.post('/ingest-batch', async (c) => {
  const me = c.var.user;
  requireManager(me);
  const b = await body<{ readings?: Record<string, any>[] }>(c);
  if (!Array.isArray(b.readings)) throw new HttpError(422, 'readings must be a list');
  const sql = db(c.env);
  const ing = new Ingestor();
  const errors: { node: unknown; error: string }[] = [];
  const cache = new Map<string, DeviceRow | null>();
  let ingested = 0;
  const sorted = [...b.readings].sort((x, y) => (toDate(x.timestamp)?.getTime() ?? Date.now()) - (toDate(y.timestamp)?.getTime() ?? Date.now()));
  for (const r of sorted) {
    validateReading(r);
    const node = r.ip_address || r.device_id;
    const key = `${r.ip_address || ''}|${r.device_id || ''}`;
    if (!cache.has(key)) cache.set(key, await findNode(sql, r.ip_address, r.device_id));
    const d = cache.get(key);
    if (!d) { errors.push({ node, error: 'Device not found' }); continue; }
    if (me.role !== 'admin' && d.factory_id !== me.factory_id) { errors.push({ node, error: 'Not authorized for this device' }); continue; }
    ing.add(d, r, 'simulator');
    ingested++;
  }
  await ing.flush(sql);
  return c.json({ status: 'success', ingested_count: ingested, total_readings: b.readings.length, errors: errors.length ? errors : null }, 201);
});
