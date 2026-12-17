/**
 * CO2 emission engine.
 *
 * Scope 1 (direct)   : chimney measurements from devices ->
 *                      kg CO2/h = CO2% / 100 x Q(Nm3/h) x 1.977 kg/Nm3
 * Scope 2 (indirect) : monthly electricity (kWh) x grid emission factor (kg CO2/kWh)
 * Total              : Scope 1 + Scope 2
 *
 * Raw readings land in `sensor_readings`; every reading is also folded into the hourly
 * roll-up `emission_hourly`, which all analytics, comparisons, alerts and reports read.
 * Aggregations run in SQL so a Worker request stays light on CPU.
 */
import { HttpError, Sql } from './db';
import type { DeviceRow, FactoryRow, PlatformConfig } from './types';
import {
  CDate, HOUR_MS, Kind, addMonths, cdate, dstr, fyLabel, fyStart, hourFloor, istMidnight, istParts, istToday,
  monthStart, nowUtc, periodBounds, periodLabel, previousPeriodStart, shortLabel as shortLabelOf, toDate,
} from './time';

export const CO2_DENSITY_KG_NM3 = 1.977; // CO2 density at 0 degC, 101.325 kPa
export const STD_PRESSURE_KPA = 101.325;
export const DEFAULT_SAMPLING_SEC = 300;
export const SPIKE_FACTOR = 1.3; // instantaneous rate > 130 % of the 7-day typical rate

export const round = (v: number, d = 0) => {
  const f = 10 ** d;
  return Math.round(v * f) / f;
};
export const rnd = (v: number | null | undefined, d = 0) => (v === null || v === undefined ? null : round(v, d));
/** Python-style "{:,.Nf}" */
export const fmtC = (v: number, d = 0) => v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });

// --------------------------------------------------------------------------- //
// Physics
// --------------------------------------------------------------------------- //
export function normalisedFlowNm3h(velocity: number, diameter: number, flueTemp: number | null, pressureKpa: number | null) {
  const area = (Math.PI * diameter ** 2) / 4;
  const actual = velocity * area * 3600;
  const t = flueTemp ?? 25;
  const p = pressureKpa || STD_PRESSURE_KPA;
  return actual * (273.15 / (273.15 + t)) * (p / STD_PRESSURE_KPA);
}

export const co2RateKgH = (co2Pct: number, flow: number) => (Math.max(co2Pct, 0) / 100) * Math.max(flow, 0) * CO2_DENSITY_KG_NM3;

export async function getConfig(sql: Sql): Promise<PlatformConfig> {
  let cfg = await sql.one<PlatformConfig>(
    `SELECT grid_emission_factor, emission_factor_source, simulation_enabled, simulation_interval_sec FROM platform_config WHERE id = 1`);
  if (!cfg) {
    cfg = await sql.one<PlatformConfig>(
      `INSERT INTO platform_config (id, grid_emission_factor, emission_factor_source, simulation_enabled, simulation_interval_sec, updated_at)
       VALUES (1, 0.727, 'CEA CO2 Baseline Database v20.0 (FY 2023-24 weighted average)', false, 15, now())
       ON CONFLICT (id) DO NOTHING
       RETURNING grid_emission_factor, emission_factor_source, simulation_enabled, simulation_interval_sec`);
  }
  return {
    grid_emission_factor: cfg?.grid_emission_factor ?? 0.727,
    emission_factor_source: cfg?.emission_factor_source ?? null,
    simulation_enabled: !!cfg?.simulation_enabled,
    simulation_interval_sec: cfg?.simulation_interval_sec ?? 15,
  };
}

export function nodeStatus(d: Pick<DeviceRow, 'is_active' | 'last_seen' | 'sampling_interval_sec'>, now: Date = nowUtc()) {
  if (!d.is_active) return 'off';
  const last = toDate(d.last_seen);
  const windowS = Math.max(3 * (d.sampling_interval_sec || DEFAULT_SAMPLING_SEC), 900);
  if (last && (now.getTime() - last.getTime()) / 1000 <= windowS) return 'online';
  return 'offline';
}

export const DEVICE_COLS = `id, device_id, device_name, factory_id, ip_address, stack_diameter_m, is_active, archived,
  last_seen, sampling_interval_sec, fuel_type, design_flow_nm3h, design_co2_pct, created_at`;

// --------------------------------------------------------------------------- //
// Ingestion pipeline (shared by /ingest, the simulator and batch uploads)
// --------------------------------------------------------------------------- //
type Bucket = { device_id: number; factory_id: number; hour: Date; kg: number; n: number; co2: number; flow: number; temp: number; max: number };
const num = (v: unknown) => (v === null || v === undefined || v === '' ? null : Number(v));

/** Collects readings in memory and writes them (raw rows, hourly upsert, last_seen) in one transaction. */
export class Ingestor {
  private rows: unknown[][] = [[], [], [], [], [], [], [], [], [], []];
  private buckets = new Map<string, Bucket>();
  private touched = new Map<number, DeviceRow>();
  private spikes: { device: DeviceRow; ts: Date; rate: number }[] = [];
  count = 0;

  add(device: DeviceRow, data: Record<string, any>, source: string, checkSpike = true) {
    let ts = nowUtc();
    if (data.timestamp) {
      const t = toDate(data.timestamp);
      if (!t) throw new HttpError(422, 'timestamp must be an ISO-8601 date-time');
      ts = t;
    }
    const co2 = num(data.co2_pct);
    const temp = num(data.flue_temp_c);
    const vel = num(data.velocity_ms);
    let flow = num(data.flow_nm3h);
    const pHpa = num(data.pressure);
    if (flow === null && vel !== null && device.stack_diameter_m) {
      flow = normalisedFlowNm3h(vel, device.stack_diameter_m, temp, pHpa ? pHpa / 10 : null);
    }
    const rate = co2 !== null && flow !== null ? co2RateKgH(co2, flow) : null;

    const interval = device.sampling_interval_sec || DEFAULT_SAMPLING_SEC;
    const prev = toDate(device.last_seen);
    const elapsed = !prev || ts < prev ? interval : Math.min((ts.getTime() - prev.getTime()) / 1000, 2 * interval);
    const kg = rate !== null ? (rate * elapsed) / 3600 : null;

    const r = this.rows;
    r[0].push(device.id); r[1].push(ts.toISOString()); r[2].push(pHpa); r[3].push(co2); r[4].push(temp);
    r[5].push(vel); r[6].push(flow !== null ? round(flow, 2) : null); r[7].push(rate !== null ? round(rate, 3) : null);
    r[8].push(kg); r[9].push(source);
    this.count++;

    if (!prev || ts > prev) device.last_seen = ts;
    this.touched.set(device.id, device);

    if (kg !== null) {
      const hour = hourFloor(ts);
      const key = `${device.id}|${hour.getTime()}`;
      const b = this.buckets.get(key) || { device_id: device.id, factory_id: device.factory_id, hour, kg: 0, n: 0, co2: 0, flow: 0, temp: 0, max: 0 };
      b.kg += kg; b.n += 1; b.co2 += co2 || 0; b.flow += flow || 0; b.temp += temp || 0; b.max = Math.max(b.max, rate || 0);
      this.buckets.set(key, b);
      if (checkSpike && rate) this.spikes.push({ device, ts, rate });
    }
    return { co2_kg_h: rate !== null ? round(rate, 3) : null, flow_nm3h: flow !== null ? round(flow, 2) : null };
  }

  async flush(sql: Sql) {
    if (!this.count) return;
    const b = [...this.buckets.values()];
    const t = [...this.touched.values()];
    await sql.tx([
      [`INSERT INTO sensor_readings (device_id, timestamp, pressure, co2_pct, flue_temp_c, velocity_ms, flow_nm3h, co2_kg_h, co2_kg, source, created_at)
        SELECT d, ts, p, c, f, v, fl, r, k, s, now()
        FROM unnest($1::int[], $2::timestamptz[], $3::float8[], $4::float8[], $5::float8[], $6::float8[], $7::float8[], $8::float8[], $9::float8[], $10::text[])
             AS x(d, ts, p, c, f, v, fl, r, k, s)`, this.rows],
      ...(b.length ? [[
        `INSERT INTO emission_hourly (device_id, factory_id, hour_start, co2_kg, samples, sum_co2_pct, sum_flow_nm3h, sum_flue_temp_c, max_co2_kg_h)
         SELECT * FROM unnest($1::int[], $2::int[], $3::timestamptz[], $4::float8[], $5::int[], $6::float8[], $7::float8[], $8::float8[], $9::float8[])
         ON CONFLICT (device_id, hour_start) DO UPDATE SET
           co2_kg = COALESCE(emission_hourly.co2_kg, 0) + EXCLUDED.co2_kg,
           samples = COALESCE(emission_hourly.samples, 0) + EXCLUDED.samples,
           sum_co2_pct = COALESCE(emission_hourly.sum_co2_pct, 0) + EXCLUDED.sum_co2_pct,
           sum_flow_nm3h = COALESCE(emission_hourly.sum_flow_nm3h, 0) + EXCLUDED.sum_flow_nm3h,
           sum_flue_temp_c = COALESCE(emission_hourly.sum_flue_temp_c, 0) + EXCLUDED.sum_flue_temp_c,
           max_co2_kg_h = GREATEST(COALESCE(emission_hourly.max_co2_kg_h, 0), EXCLUDED.max_co2_kg_h)`,
        [b.map((x) => x.device_id), b.map((x) => x.factory_id), b.map((x) => x.hour.toISOString()), b.map((x) => x.kg),
          b.map((x) => x.n), b.map((x) => x.co2), b.map((x) => x.flow), b.map((x) => x.temp), b.map((x) => x.max)],
      ] as [string, unknown[]]] : []),
      [`UPDATE devices d SET last_seen = x.ts FROM unnest($1::int[], $2::timestamptz[]) AS x(id, ts)
        WHERE d.id = x.id AND (d.last_seen IS NULL OR d.last_seen < x.ts)`,
        [t.map((d) => d.id), t.map((d) => toDate(d.last_seen)!.toISOString())]],
    ]);
    if (this.spikes.length) await this.checkSpikes(sql);
    this.rows = [[], [], [], [], [], [], [], [], [], []];
    this.buckets.clear();
    this.touched.clear();
    this.spikes = [];
    this.count = 0;
  }

  private async checkSpikes(sql: Sql) {
    const devices = [...new Map(this.spikes.map((s) => [s.device.id, s.device])).values()];
    const typical = await typicalRates(sql, devices);
    // keep only the highest rate per device and 6-hour window
    const best = new Map<string, { device: DeviceRow; ts: Date; rate: number; typ: number }>();
    for (const s of this.spikes) {
      const typ = typical.get(s.device.id);
      if (!typ || s.rate <= typ * SPIKE_FACTOR) continue;
      const p = istParts(s.ts);
      const key = `spike:${s.device.id}:${dstr(cdate(p.y, p.m, p.d))}:${Math.floor(p.h / 6)}`;
      const cur = best.get(key);
      if (!cur || s.rate > cur.rate) best.set(key, { ...s, typ });
    }
    for (const [key, s] of best) {
      await raiseAlert(sql, {
        factory_id: s.device.factory_id, device_id: s.device.id, dedupe_key: key, alert_type: 'emission_spike',
        severity: 'WARNING', title: `Emission spike on ${s.device.device_name}`,
        message: `Instantaneous CO2 rate ${fmtC(s.rate)} kg/h is ${fmtC(s.rate / s.typ * 100 - 100)}% above the `
          + `7-day typical ${fmtC(s.typ)} kg/h. Check combustion / fuel feed.`,
        metric_value: round(s.rate, 1), threshold_value: round(s.typ * SPIKE_FACTOR, 1), triggered_at: s.ts,
      });
    }
  }
}

const typicalCache = new Map<number, { at: number; value: number | null }>();
export const forgetTypical = (deviceId: number) => typicalCache.delete(deviceId);

/** Average CO2 rate over the last 7 days per device (cached 10 min per isolate). */
export async function typicalRates(sql: Sql, devices: DeviceRow[]): Promise<Map<number, number | null>> {
  const out = new Map<number, number | null>();
  const now = Date.now();
  const missing = devices.filter((d) => {
    const hit = typicalCache.get(d.id);
    if (hit && now - hit.at < 600_000) { out.set(d.id, hit.value); return false; }
    return true;
  });
  if (missing.length) {
    const rows = await sql.q<{ device_id: number; total: number | null; hours: number }>(
      `SELECT device_id, SUM(co2_kg) AS total, COUNT(*)::int AS hours FROM emission_hourly
       WHERE device_id = ANY($1::int[]) AND hour_start >= $2 GROUP BY device_id`,
      [missing.map((d) => d.id), new Date(now - 7 * 86400_000).toISOString()]);
    const byId = new Map(rows.map((r) => [r.device_id, r]));
    for (const d of missing) {
      const r = byId.get(d.id);
      let value: number | null = r && r.hours >= 24 && r.total ? r.total / r.hours : null;
      if (value === null && d.design_flow_nm3h && d.design_co2_pct) value = co2RateKgH(d.design_co2_pct, d.design_flow_nm3h);
      typicalCache.set(d.id, { at: now, value });
      out.set(d.id, value);
    }
  }
  return out;
}

// --------------------------------------------------------------------------- //
// Alerts
// --------------------------------------------------------------------------- //
export async function raiseAlert(sql: Sql, a: {
  factory_id: number; device_id?: number | null; dedupe_key: string; alert_type: string;
  severity: 'INFO' | 'WARNING' | 'CRITICAL'; title: string; message: string; triggered_at: Date;
  metric_value?: number | null; threshold_value?: number | null;
}): Promise<boolean> {
  const rows = await sql.q(
    `INSERT INTO alerts (factory_id, device_id, dedupe_key, alert_type, severity, status, title, message,
                         metric_value, threshold_value, triggered_at, created_at)
     SELECT $1::int, $2::int, $3::text, $4::text, $5::alertseverity, 'ACTIVE'::alertstatus, $6::text, $7::text,
            $8::float8, $9::float8, $10::timestamptz, now()
     WHERE NOT EXISTS (SELECT 1 FROM alerts WHERE factory_id = $1::int AND dedupe_key = $3::text)
     RETURNING id`,
    [a.factory_id, a.device_id ?? null, a.dedupe_key, a.alert_type, a.severity, a.title, a.message,
      a.metric_value ?? null, a.threshold_value ?? null, a.triggered_at.toISOString()]);
  return rows.length > 0;
}

// --------------------------------------------------------------------------- //
// Aggregation
// --------------------------------------------------------------------------- //
export type Interval = [Date, Date];
/** factory -> device -> kg per interval */
export type Sums = Map<number, Map<number, number[]>>;

/**
 * Scope 1 kg per factory and device for several [start, end) intervals in ONE query.
 * Boundary hours are pro-rated; the running hour counts as measured so far.
 */
export async function periodSums(sql: Sql, factoryIds: number[], intervals: Interval[], now: Date): Promise<Sums> {
  const out: Sums = new Map(factoryIds.map((f) => [f, new Map()]));
  if (!factoryIds.length || !intervals.length) return out;
  const lo = hourFloor(new Date(Math.min(...intervals.map((i) => i[0].getTime()))));
  const hi = new Date(Math.max(...intervals.map((i) => i[1].getTime())));
  const params: unknown[] = [factoryIds, now.toISOString(), lo.toISOString(), hi.toISOString()];
  const cols = intervals.map(([a, b], i) => {
    params.push(a.toISOString(), b.toISOString());
    const pa = `$${params.length - 1}::timestamptz`, pb = `$${params.length}::timestamptz`;
    return `SUM(kg * GREATEST(0, LEAST(1, EXTRACT(EPOCH FROM (LEAST(he, ${pb}) - GREATEST(hour_start, ${pa})))
              / NULLIF(EXTRACT(EPOCH FROM (he - hour_start)), 0)))) AS s${i}`;
  });
  const rows = await sql.q(
    `WITH h AS (
       SELECT factory_id, device_id, hour_start, COALESCE(co2_kg, 0) AS kg,
              LEAST(hour_start + interval '1 hour', GREATEST($2::timestamptz, hour_start + interval '1 second')) AS he
       FROM emission_hourly
       WHERE factory_id = ANY($1::int[]) AND hour_start >= $3::timestamptz AND hour_start < $4::timestamptz)
     SELECT factory_id, device_id, ${cols.join(', ')} FROM h GROUP BY factory_id, device_id`, params);
  for (const r of rows) {
    out.get(r.factory_id)!.set(r.device_id, intervals.map((_, i) => Number(r[`s${i}`] || 0)));
  }
  return out;
}

export const factorySum = (sums: Sums, factoryId: number, idx: number) => {
  let t = 0;
  for (const v of sums.get(factoryId)?.values() || []) t += v[idx];
  return t;
};

const pct = (cur: number, prev: number) => (prev ? ((cur - prev) / prev) * 100 : null);
const status = (change: number | null, thr: number) =>
  change === null ? 'no_baseline' : change > thr ? 'above_threshold' : change > 0 ? 'increase' : 'decrease';
export function threshold(f: FactoryRow, kind: Kind): number {
  if (kind === 'day') return f.daily_threshold_pct || 15;
  if (kind === 'week') return f.weekly_threshold_pct || 10;
  if (kind === 'month') return f.monthly_threshold_pct || 10;
  return 10;
}

export const COMPARE_KINDS: Kind[] = ['day', 'week', 'month'];

/**
 * The 12 standard intervals for day / week / month at `asOf`:
 * index 4*k + 0/1 = to-date current / previous (same elapsed span), 4*k + 2/3 = complete current / previous.
 */
export function standardIntervals(asOf: Date) {
  const today = istToday(asOf);
  const meta: { kind: Kind; s: CDate; ps: CDate; last: CDate; prevLast: CDate; elapsedH: number }[] = [];
  const intervals: Interval[] = [];
  for (const kind of COMPARE_KINDS) {
    const [s] = periodBounds(kind, today);
    const ps = previousPeriodStart(kind, s);
    const curStart = istMidnight(s), prevStart = istMidnight(ps);
    const elapsed = asOf.getTime() - curStart.getTime();
    const prevEnd = new Date(Math.min(prevStart.getTime() + elapsed, curStart.getTime()));
    const last = previousPeriodStart(kind, s);
    const prevLast = previousPeriodStart(kind, last);
    intervals.push([curStart, asOf], [prevStart, prevEnd], [istMidnight(last), istMidnight(s)], [istMidnight(prevLast), istMidnight(last)]);
    meta.push({ kind, s, ps, last, prevLast, elapsedH: elapsed / HOUR_MS });
  }
  return { intervals, meta };
}

export function comparisonsFrom(f: FactoryRow, sums: Sums, plan: ReturnType<typeof standardIntervals>) {
  const out: Record<string, { to_date: any; complete: any }> = {};
  plan.meta.forEach((m, k) => {
    const thr = threshold(f, m.kind);
    const cur = factorySum(sums, f.id, 4 * k), prev = factorySum(sums, f.id, 4 * k + 1);
    const ch = pct(cur, prev);
    const ccur = factorySum(sums, f.id, 4 * k + 2), cprev = factorySum(sums, f.id, 4 * k + 3);
    const cch = pct(ccur, cprev);
    out[m.kind] = {
      to_date: {
        kind: m.kind, mode: 'to_date', current_start: dstr(m.s), current_label: periodLabel(m.kind, m.s),
        previous_start: dstr(m.ps), previous_label: periodLabel(m.kind, m.ps),
        current_kg: round(cur, 1), previous_kg: round(prev, 1), change_pct: rnd(ch, 2),
        threshold_pct: thr, status: status(ch, thr), elapsed_hours: round(m.elapsedH, 2),
      },
      complete: {
        kind: m.kind, mode: 'complete', current_start: dstr(m.last), current_label: periodLabel(m.kind, m.last),
        previous_start: dstr(m.prevLast), previous_label: periodLabel(m.kind, m.prevLast),
        current_kg: round(ccur, 1), previous_kg: round(cprev, 1), change_pct: rnd(cch, 2),
        threshold_pct: thr, status: status(cch, thr),
      },
    };
  });
  return out;
}

export async function comparisons(sql: Sql, f: FactoryRow, asOf: Date = nowUtc()) {
  const plan = standardIntervals(asOf);
  return comparisonsFrom(f, await periodSums(sql, [f.id], plan.intervals, asOf), plan);
}

// ---- series -----------------------------------------------------------------
const TRUNC: Record<Kind, string> = { day: 'day', week: 'week', month: 'month', year: 'month' };

export async function series(sql: Sql, f: FactoryRow, kind: Kind, count: number, asOf: Date = nowUtc()) {
  const today = istToday(asOf);
  const [s0] = periodBounds(kind, today);
  const starts: CDate[] = [s0];
  for (let i = 0; i < count - 1; i++) starts.push(previousPeriodStart(kind, starts[starts.length - 1]));
  starts.reverse();
  const first = istMidnight(starts[0]);
  const lastEnd = istMidnight(periodBounds(kind, starts[starts.length - 1])[1]);
  const end = new Date(Math.min(lastEnd.getTime(), asOf.getTime() + HOUR_MS));

  const plan = standardIntervals(asOf);
  const k = COMPARE_KINDS.indexOf(kind);
  const [rows, devices, sums, scope2] = await Promise.all([
    sql.q<{ bucket: string; device_id: number; kg: number }>(
      `SELECT (date_trunc('${TRUNC[kind]}', hour_start AT TIME ZONE 'Asia/Kolkata'))::date::text AS bucket, device_id,
              SUM(COALESCE(co2_kg, 0)) AS kg
       FROM emission_hourly WHERE factory_id = $1 AND hour_start >= $2 AND hour_start < $3 GROUP BY 1, 2`,
      [f.id, first.toISOString(), end.toISOString()]),
    sql.q<{ id: number; device_name: string }>(`SELECT id, device_name FROM devices WHERE factory_id = $1`, [f.id]),
    k >= 0 ? periodSums(sql, [f.id], plan.intervals.slice(4 * k, 4 * k + 2), asOf) : Promise.resolve(null),
    kind === 'month' || kind === 'year'
      ? scope2Entries(sql, [f.id], starts[0], kind === 'month' ? addMonths(starts[starts.length - 1], 1) : cdate(starts[starts.length - 1].getUTCFullYear() + 1, 4, 1))
      : Promise.resolve(null),
  ]);
  const names = new Map(devices.map((d) => [d.id, d.device_name]));
  const buckets = new Map<string, { kg: number; nodes: Map<number, number> }>(starts.map((s) => [dstr(s), { kg: 0, nodes: new Map() }]));
  for (const r of rows) {
    let key = r.bucket;
    if (kind === 'year') key = dstr(fyStart(new Date(`${r.bucket}T00:00:00Z`)));
    const b = buckets.get(key);
    if (!b) continue;
    b.kg += Number(r.kg);
    b.nodes.set(r.device_id, (b.nodes.get(r.device_id) || 0) + Number(r.kg));
  }
  const entries = scope2 ? scope2.get(f.id)! : new Map<string, any>();
  let prevKg: number | null = null;
  return starts.map((st) => {
    const b = buckets.get(dstr(st))!;
    let s2: number | null = null;
    if (kind === 'month') s2 = entries.get(dstr(st))?.co2_kg ?? null;
    else if (kind === 'year') {
      const vals = [...entries.entries()].filter(([m]) => dstr(fyStart(new Date(`${m}T00:00:00Z`))) === dstr(st)).map(([, e]) => e.co2_kg);
      s2 = vals.length ? vals.reduce((a, c) => a + c, 0) : null;
    }
    const [bs, be] = periodBounds(kind, st);
    const isCurrent = bs <= today && today < be;
    let change = prevKg !== null ? pct(b.kg, prevKg) : null;
    if (isCurrent && kind !== 'year' && sums) {
      change = pct(factorySum(sums, f.id, 0), factorySum(sums, f.id, 1));
    }
    prevKg = b.kg;
    return {
      start: dstr(st), label: periodLabel(kind, st), short_label: shortLabelOf(kind, st),
      scope1_kg: round(b.kg, 1), scope2_kg: rnd(s2, 1), total_kg: round(b.kg + (s2 || 0), 1),
      change_pct: rnd(change, 2), is_current: isCurrent,
      nodes: Object.fromEntries([...b.nodes].map(([id, v]) => [names.get(id) ?? String(id), round(v, 1)])),
    };
  });
}

// ---- scope 2 + annual ---------------------------------------------------------
export type Scope2Entry = { kwh: number; emission_factor: number; co2_kg: number };

/** factory -> 'YYYY-MM-01' -> entry, for months in [m0, m1). */
export async function scope2Entries(sql: Sql, factoryIds: number[], m0: CDate, m1: CDate) {
  const out = new Map<number, Map<string, Scope2Entry>>(factoryIds.map((f) => [f, new Map()]));
  const rows = await sql.q<{ factory_id: number; m: string } & Scope2Entry>(
    `SELECT factory_id, period_month::text AS m, kwh, emission_factor, co2_kg FROM electricity_entries
     WHERE factory_id = ANY($1::int[]) AND period_month >= $2::date AND period_month < $3::date`,
    [factoryIds, dstr(m0), dstr(m1)]);
  for (const r of rows) out.get(r.factory_id)?.set(r.m, { kwh: r.kwh, emission_factor: r.emission_factor, co2_kg: r.co2_kg });
  return out;
}

/** (Scope 1 kg FY-to-date, first data hour) per factory. FY start is bucket-aligned, so a SUM is exact. */
export async function fyAggregates(sql: Sql, factoryIds: number[], asOf: Date) {
  const start = istMidnight(fyStart(istToday(asOf)));
  const rows = await sql.q<{ factory_id: number; s1: number | null; first: Date | null }>(
    `SELECT factory_id, SUM(co2_kg) AS s1, MIN(hour_start) AS first FROM emission_hourly
     WHERE factory_id = ANY($1::int[]) AND hour_start >= $2 AND hour_start < $3 GROUP BY factory_id`,
    [factoryIds, start.toISOString(), asOf.toISOString()]);
  const out = new Map<number, { s1: number; first: Date | null }>(factoryIds.map((f) => [f, { s1: 0, first: null }]));
  for (const r of rows) out.set(r.factory_id, { s1: Number(r.s1 || 0), first: toDate(r.first) });
  return out;
}

export function annualProjection(f: FactoryRow, asOf: Date, agg: { s1: number; first: Date | null }, entries: Map<string, Scope2Entry>) {
  const fys = fyStart(istToday(asOf));
  const fye = cdate(fys.getUTCFullYear() + 1, 4, 1);
  const start = istMidnight(fys), end = istMidnight(fye);
  const { s1, first } = agg;
  const dataStart = first ? new Date(Math.max(first.getTime(), start.getTime())) : start;
  const coveredDays = Math.max((asOf.getTime() - dataStart.getTime()) / 86400_000, 1e-6);
  const remainingDays = Math.max((end.getTime() - asOf.getTime()) / 86400_000, 0);
  const s1Proj = first ? s1 + (s1 / coveredDays) * remainingDays : 0;
  const vals = [...entries.values()];
  const s2 = vals.reduce((a, e) => a + e.co2_kg, 0);
  const s2Proj = vals.length ? s2 + (s2 / vals.length) * (12 - vals.length) : 0;
  const totalProjT = (s1Proj + s2Proj) / 1000;
  const limit = f.annual_co2_limit_t;
  return {
    fy_label: fyLabel(fys), fy_start: dstr(fys), fy_end: dstr(fye),
    ytd_scope1_t: round(s1 / 1000, 2), ytd_scope2_t: round(s2 / 1000, 2), ytd_total_t: round((s1 + s2) / 1000, 2),
    projected_scope1_t: round(s1Proj / 1000, 1), projected_scope2_t: round(s2Proj / 1000, 1),
    projected_total_t: round(totalProjT, 1), annual_limit_t: limit,
    ytd_utilisation_pct: limit ? round(((s1 + s2) / 1000 / limit) * 100, 2) : null,
    projected_utilisation_pct: limit ? round((totalProjT / limit) * 100, 2) : null,
    scope2_months_entered: vals.length,
    fy_elapsed_pct: round(((asOf.getTime() - start.getTime()) / (end.getTime() - start.getTime())) * 100, 1),
  };
}

export async function annualFor(sql: Sql, f: FactoryRow, asOf: Date) {
  const fys = fyStart(istToday(asOf));
  const [agg, s2] = await Promise.all([
    fyAggregates(sql, [f.id], asOf),
    scope2Entries(sql, [f.id], fys, cdate(fys.getUTCFullYear() + 1, 4, 1)),
  ]);
  return annualProjection(f, asOf, agg.get(f.id)!, s2.get(f.id)!);
}

/** Latest CO2 rate per device from the last 30 minutes. */
export async function latestRates(sql: Sql, deviceIds: number[], asOf: Date) {
  if (!deviceIds.length) return new Map<number, number>();
  const rows = await sql.q<{ device_id: number; co2_kg_h: number }>(
    `SELECT DISTINCT ON (device_id) device_id, co2_kg_h FROM sensor_readings
     WHERE device_id = ANY($1::int[]) AND co2_kg_h IS NOT NULL AND timestamp >= $2
     ORDER BY device_id, timestamp DESC`,
    [deviceIds, new Date(asOf.getTime() - 30 * 60_000).toISOString()]);
  return new Map(rows.map((r) => [r.device_id, r.co2_kg_h]));
}

// --------------------------------------------------------------------------- //
// Overview (industry panel)
// --------------------------------------------------------------------------- //
export async function factoryOverview(sql: Sql, f: FactoryRow, asOf: Date = nowUtc()) {
  const today = istToday(asOf);
  const plan = standardIntervals(asOf);
  const lastMonth = addMonths(monthStart(today), -1);
  const [devices, sums, annual, alertRow, elec, cfg] = await Promise.all([
    sql.q<DeviceRow>(`SELECT ${DEVICE_COLS} FROM devices WHERE factory_id = $1 AND archived IS NOT TRUE ORDER BY id`, [f.id]),
    periodSums(sql, [f.id], plan.intervals, asOf),
    annualFor(sql, f, asOf),
    sql.one<{ n: number }>(`SELECT COUNT(*)::int AS n FROM alerts WHERE factory_id = $1 AND status = 'ACTIVE'`, [f.id]),
    sql.one(`SELECT id FROM electricity_entries WHERE factory_id = $1 AND period_month = $2::date`, [f.id, dstr(lastMonth)]),
    getConfig(sql),
  ]);
  const rates = await latestRates(sql, devices.map((d) => d.id), asOf);
  const comps = comparisonsFrom(f, sums, plan);
  let live = 0;
  const nodes = devices.map((d) => {
    const st = nodeStatus(d, asOf);
    const rate = rates.get(d.id);
    if (st === 'online' && rate) live += rate;
    return {
      id: d.id, device_id: d.device_id, device_name: d.device_name, status: st, is_active: !!d.is_active,
      last_seen: toDate(d.last_seen)?.toISOString() ?? null, current_rate_kg_h: rate !== undefined ? round(rate, 1) : null,
      today_kg: round(sums.get(f.id)?.get(d.id)?.[0] ?? 0, 1),
    };
  });
  return {
    factory: {
      id: f.id, name: f.name, industry: f.industry, location: f.location,
      annual_co2_limit_t: f.annual_co2_limit_t, simulation_enabled: !!f.simulation_enabled,
    },
    generated_at: asOf.toISOString(),
    live_rate_kg_h: round(live, 1),
    today: comps.day.to_date, week: comps.week.to_date, month: comps.month.to_date,
    yesterday: comps.day.complete, last_week: comps.week.complete, last_month: comps.month.complete,
    annual, nodes,
    nodes_online: nodes.filter((n) => n.status === 'online').length,
    nodes_total: nodes.length,
    active_alerts: alertRow?.n ?? 0,
    scope2_pending_month: elec ? null : dstr(lastMonth),
    grid_emission_factor: cfg.grid_emission_factor,
  };
}

// --------------------------------------------------------------------------- //
// Alert rules
// --------------------------------------------------------------------------- //
export async function evaluateFactoryAlerts(sql: Sql, f: FactoryRow, asOf: Date = nowUtc()): Promise<number> {
  const plan = standardIntervals(asOf);
  const [sums, annual] = await Promise.all([
    periodSums(sql, [f.id], plan.intervals, asOf),
    f.annual_co2_limit_t ? annualFor(sql, f, asOf) : Promise.resolve(null),
  ]);
  const c = comparisonsFrom(f, sums, plan);
  let raised = 0;

  // 1. Day over day (last complete day vs the day before)
  const day = c.day.complete;
  let thr = f.daily_threshold_pct || 15;
  if (day.change_pct !== null && day.change_pct > thr) {
    raised += +(await raiseAlert(sql, {
      factory_id: f.id, dedupe_key: `daily:${day.current_label}`, alert_type: 'daily_increase', severity: 'WARNING',
      title: `Daily CO2 up ${day.change_pct.toFixed(1)}%`,
      message: `Scope 1 emissions on ${day.current_label} were ${fmtC(day.current_kg / 1000, 2)} t vs `
        + `${fmtC(day.previous_kg / 1000, 2)} t on ${day.previous_label} (+${day.change_pct.toFixed(1)}%, threshold ${thr.toFixed(0)}%).`,
      metric_value: round(day.change_pct, 2), threshold_value: thr, triggered_at: asOf,
    }));
  }
  // 2. Week to date vs same span last week (after at least one full day)
  const wk = c.week.to_date;
  thr = f.weekly_threshold_pct || 10;
  if (wk.elapsed_hours >= 24 && wk.change_pct !== null && wk.change_pct > thr) {
    raised += +(await raiseAlert(sql, {
      factory_id: f.id, dedupe_key: `weekly:${wk.current_start}`, alert_type: 'weekly_increase', severity: 'WARNING',
      title: `Weekly CO2 up ${wk.change_pct.toFixed(1)}% vs last week`,
      message: `${wk.current_label}: ${fmtC(wk.current_kg / 1000, 1)} t so far vs ${fmtC(wk.previous_kg / 1000, 1)} t in the same span of `
        + `${wk.previous_label} (+${wk.change_pct.toFixed(1)}%, threshold ${thr.toFixed(0)}%).`,
      metric_value: round(wk.change_pct, 2), threshold_value: thr, triggered_at: asOf,
    }));
  }
  // 3. Month to date vs same span last month (after 3 days)
  const mo = c.month.to_date;
  thr = f.monthly_threshold_pct || 10;
  if (mo.elapsed_hours >= 72 && mo.change_pct !== null && mo.change_pct > thr) {
    raised += +(await raiseAlert(sql, {
      factory_id: f.id, dedupe_key: `monthly:${mo.current_start}`, alert_type: 'monthly_increase', severity: 'WARNING',
      title: `Monthly CO2 up ${mo.change_pct.toFixed(1)}%`,
      message: `${mo.current_label} to date: ${fmtC(mo.current_kg / 1000, 1)} t vs ${fmtC(mo.previous_kg / 1000, 1)} t in the same days of `
        + `${mo.previous_label} (+${mo.change_pct.toFixed(1)}%, threshold ${thr.toFixed(0)}%).`,
      metric_value: round(mo.change_pct, 2), threshold_value: thr, triggered_at: asOf,
    }));
  }
  // 4. Annual permitted limit projection
  if (annual && f.annual_co2_limit_t) {
    const util = annual.projected_utilisation_pct;
    if (util !== null && util >= 90) {
      const critical = util > 100;
      const p = istParts(asOf);
      raised += +(await raiseAlert(sql, {
        factory_id: f.id, dedupe_key: `cap:${annual.fy_label}:${critical ? 'critical' : 'warning'}:${p.y}-${String(p.m).padStart(2, '0')}`,
        alert_type: 'annual_limit', severity: critical ? 'CRITICAL' : 'WARNING',
        title: critical ? 'Projected to exceed annual CO2 limit' : 'Approaching annual CO2 limit',
        message: `${annual.fy_label} projection is ${fmtC(annual.projected_total_t)} t against a permitted `
          + `${fmtC(f.annual_co2_limit_t)} t (${util.toFixed(1)}%). Year to date: ${fmtC(annual.ytd_total_t)} t.`,
        metric_value: round(util, 2), threshold_value: critical ? 100 : 90, triggered_at: asOf,
      }));
    }
  }
  return raised;
}
