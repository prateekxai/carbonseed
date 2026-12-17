/** Emission analytics, electricity (Scope 2) and reports for the industry panel and the admin industry view. */
import { Hono } from 'hono';
import { body, qInt, requireManager, requireUser, resolveFactory } from '../auth';
import { db, HttpError } from '../db';
import { comparisons, evaluateFactoryAlerts, factoryOverview, getConfig, nodeStatus, series } from '../emissions';
import { buildReport, KIND_TO_PERIOD, toCsv, toHtml } from '../reports';
import { addDays, addMonths, cdate, dstr, fmtIstTime, iso, istMidnight, istToday, Kind, monthStart, parseCDate, periodBounds, toDate } from '../time';
import type { AppEnv, DeviceRow, FactoryRow } from '../types';

// ---------------------------------------------------------------------------
export const emissions = new Hono<AppEnv>();
emissions.use('*', requireUser);

const PERIOD_KINDS: Record<string, Kind> = { daily: 'day', weekly: 'week', monthly: 'month', yearly: 'year' };

emissions.get('/overview', async (c) => {
  const sql = db(c.env);
  const f = await resolveFactory(sql, c.var.user, qInt(c, 'factory_id'));
  return c.json(await factoryOverview(sql, f));
});

emissions.get('/series', async (c) => {
  const period = c.req.query('period') || 'daily';
  if (!PERIOD_KINDS[period]) throw new HttpError(422, 'period must be daily, weekly, monthly or yearly');
  const count = qInt(c, 'count') ?? 30;
  if (count < 1 || count > 120) throw new HttpError(422, 'count must be between 1 and 120');
  const sql = db(c.env);
  const f = await resolveFactory(sql, c.var.user, qInt(c, 'factory_id'));
  return c.json({ period, factory_id: f.id, items: await series(sql, f, PERIOD_KINDS[period], count) });
});

emissions.get('/comparisons', async (c) => {
  const sql = db(c.env);
  const f = await resolveFactory(sql, c.var.user, qInt(c, 'factory_id'));
  return c.json(await comparisons(sql, f));
});

emissions.get('/live', async (c) => {
  const minutes = qInt(c, 'minutes') ?? 60;
  if (minutes < 5 || minutes > 1440) throw new HttpError(422, 'minutes must be between 5 and 1440');
  const deviceId = qInt(c, 'device_id');
  const sql = db(c.env);
  const f = await resolveFactory(sql, c.var.user, qInt(c, 'factory_id'));
  let devices = await sql.q<DeviceRow>(
    `SELECT id, device_id, device_name, is_active, last_seen, sampling_interval_sec FROM devices
     WHERE factory_id = $1 AND archived IS NOT TRUE ORDER BY id`, [f.id]);
  if (deviceId) devices = devices.filter((d) => d.id === deviceId);
  const since = new Date(Date.now() - minutes * 60_000).toISOString();
  const rows = devices.length
    ? await sql.q<{ device_id: number; timestamp: Date; co2_kg_h: number }>(
      `SELECT device_id, timestamp, co2_kg_h FROM (
         SELECT device_id, timestamp, co2_kg_h, ROW_NUMBER() OVER (PARTITION BY device_id ORDER BY timestamp DESC) AS rn
         FROM sensor_readings WHERE device_id = ANY($1::int[]) AND timestamp >= $2 AND co2_kg_h IS NOT NULL) x
       WHERE rn <= 600 ORDER BY device_id, timestamp`, [devices.map((d) => d.id), since])
    : [];
  return c.json({
    minutes,
    nodes: devices.map((d) => ({
      id: d.id, device_id: d.device_id, device_name: d.device_name, status: nodeStatus(d),
      points: rows.filter((r) => r.device_id === d.id).map((r) => {
        const t = toDate(r.timestamp)!;
        return { t: t.toISOString(), time: fmtIstTime(t), co2_kg_h: r.co2_kg_h };
      }),
    })),
  });
});

// ---------------------------------------------------------------------------
// Scope 2 – electricity. kWh x grid emission factor; the factor is frozen on the entry.
// ---------------------------------------------------------------------------
export const electricity = new Hono<AppEnv>();
electricity.use('*', requireUser);

const ENTRY_COLS = `id, factory_id, period_month::text AS period_month, kwh, emission_factor, co2_kg, bill_reference, notes, created_at, updated_at`;
const entryOut = (e: any) => ({ ...e, created_at: iso(e.created_at), updated_at: iso(e.updated_at) });

electricity.get('/', async (c) => {
  const sql = db(c.env);
  const f = await resolveFactory(sql, c.var.user, qInt(c, 'factory_id'));
  const rows = await sql.q(`SELECT ${ENTRY_COLS} FROM electricity_entries WHERE factory_id = $1 ORDER BY period_month DESC`, [f.id]);
  return c.json(rows.map(entryOut));
});

electricity.post('/', async (c) => {
  const me = c.var.user;
  requireManager(me);
  const b = await body<{ period_month?: string; kwh?: number; bill_reference?: string | null; notes?: string | null; factory_id?: number }>(c);
  if (typeof b.kwh !== 'number' || !Number.isFinite(b.kwh) || b.kwh <= 0) throw new HttpError(422, 'kwh must be greater than 0');
  const m = /^(\d{4})-(\d{2})/.exec(String(b.period_month || ''));
  if (!m || +m[2] < 1 || +m[2] > 12) throw new HttpError(400, 'period_month must be YYYY-MM');
  const month = cdate(+m[1], +m[2], 1);
  if (month > monthStart(istToday())) throw new HttpError(400, 'Cannot enter consumption for a future month');
  const sql = db(c.env);
  const f = await resolveFactory(sql, me, b.factory_id);
  const factor = (await getConfig(sql)).grid_emission_factor;
  const row = await sql.one(
    `INSERT INTO electricity_entries (factory_id, period_month, kwh, emission_factor, co2_kg, bill_reference, notes, entered_by, created_at)
     VALUES ($1, $2::date, $3, $4, $5, $6, $7, $8, now())
     ON CONFLICT (factory_id, period_month) DO UPDATE SET kwh = EXCLUDED.kwh, emission_factor = EXCLUDED.emission_factor,
       co2_kg = EXCLUDED.co2_kg, bill_reference = EXCLUDED.bill_reference, notes = EXCLUDED.notes,
       entered_by = EXCLUDED.entered_by, updated_at = now()
     RETURNING ${ENTRY_COLS}`,
    [f.id, dstr(month), b.kwh, factor, b.kwh * factor, b.bill_reference ?? null, b.notes ?? null, me.id]);
  // the annual projection changed: re-run the alert rules without delaying the response
  c.executionCtx.waitUntil(evaluateFactoryAlerts(sql, f).catch(() => 0));
  return c.json(entryOut(row));
});

electricity.delete('/:id', async (c) => {
  const me = c.var.user;
  requireManager(me);
  const sql = db(c.env);
  const row = await sql.one<{ id: number; factory_id: number }>(`SELECT id, factory_id FROM electricity_entries WHERE id = $1`, [Number(c.req.param('id'))]);
  if (!row) throw new HttpError(404, 'Entry not found');
  if (me.role !== 'admin' && row.factory_id !== me.factory_id) throw new HttpError(403, 'Not authorized');
  await sql.q(`DELETE FROM electricity_entries WHERE id = $1`, [row.id]);
  return c.json({ status: 'deleted' });
});

// ---------------------------------------------------------------------------
// Reports: GET /reports/{daily|weekly|monthly|annual}?date=YYYY-MM-DD&format=json|csv|html
// ---------------------------------------------------------------------------
export const reports = new Hono<AppEnv>();
reports.use('*', requireUser);

function defaultAnchor(kind: string) {
  const today = istToday();
  if (kind === 'daily') return addDays(today, -1);
  if (kind === 'weekly') return addDays(today, -(((today.getUTCDay() + 6) % 7) + 1)); // Sunday of last week
  if (kind === 'monthly') return addMonths(monthStart(today), -1);
  return today;
}

reports.get('/history', async (c) => {
  const sql = db(c.env);
  const f = await resolveFactory(sql, c.var.user, qInt(c, 'factory_id'));
  const rows = await sql.q(
    `SELECT id, report_type, report_period_start, report_period_end, generated_at, summary FROM reports
     WHERE factory_id = $1 ORDER BY generated_at DESC LIMIT 50`, [f.id]);
  return c.json(rows.map((r: any) => {
    let summary = null;
    try { summary = r.summary ? JSON.parse(r.summary) : null; } catch { /* ignore */ }
    return {
      id: r.id, report_type: r.report_type, period_start: iso(toDate(r.report_period_start)),
      period_end: iso(toDate(r.report_period_end)), generated_at: iso(toDate(r.generated_at)), summary,
    };
  }));
});

reports.get('/:kind', async (c) => {
  let kind = c.req.param('kind');
  if (kind === 'compliance') kind = 'annual';
  if (!KIND_TO_PERIOD[kind]) throw new HttpError(404, 'Report type must be daily, weekly, monthly or annual');
  const format = c.req.query('format') || 'json';
  if (!['json', 'csv', 'html'].includes(format)) throw new HttpError(422, 'format must be json, csv or html');
  const sql = db(c.env);
  const f: FactoryRow = await resolveFactory(sql, c.var.user, qInt(c, 'factory_id'));
  const dq = c.req.query('date');
  let anchor = defaultAnchor(kind);
  if (dq) {
    const d = parseCDate(dq);
    if (!d) throw new HttpError(422, 'date must be YYYY-MM-DD');
    anchor = d;
  }
  if (anchor > istToday()) throw new HttpError(400, 'Cannot generate a report for a future period');

  const rep = await buildReport(sql, f, kind, anchor);
  const [s, e] = periodBounds(KIND_TO_PERIOD[kind], anchor);
  const summary = { format, label: rep.period.label, scope1_t: rep.summary.scope1_t, scope2_t: rep.summary.scope2_t, total_t: rep.summary.total_t, change_pct: rep.summary.change_pct };
  c.executionCtx.waitUntil(sql.q(
    `INSERT INTO reports (factory_id, report_type, report_period_start, report_period_end, summary, generated_by, generated_at)
     VALUES ($1, $2, $3, $4, $5, $6, now())`,
    [f.id, kind, istMidnight(s).toISOString(), istMidnight(e).toISOString(), JSON.stringify(summary), c.var.user.id]).catch(() => null));

  const slug = `carbonseed-${kind}-${f.name.toLowerCase().replace(/ /g, '-').replace(/[^a-z0-9-]/g, '')}-${dstr(s)}`;
  if (format === 'csv') {
    return c.body(toCsv(rep), 200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${slug}.csv"` });
  }
  if (format === 'html') {
    return c.body(toHtml(rep), 200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Disposition': `inline; filename="${slug}.html"` });
  }
  return c.json(rep);
});
