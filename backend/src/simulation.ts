/**
 * Live data simulation controlled by the super admin (runs from a Cloudflare cron trigger,
 * once a minute).
 *
 * While the global switch AND a factory's switch are ON, each switched-ON device of that
 * factory gets synthetic payloads pushed through the normal ingestion pipeline: one every
 * `simulation_interval_sec` over the last minute (e.g. 4 readings at 15 s).
 *
 * If a device has been silent longer than two sampling intervals (simulation was off) the
 * gap is first back-filled at its sampling interval, the way a real device replays its
 * offline buffer. Back-fill is capped at 3 days and at BACKFILL_PER_TICK readings per device
 * per run (the rest follows on the next runs).
 */
import type { Sql } from './db';
import { DEFAULT_SAMPLING_SEC, DEVICE_COLS, evaluateFactoryAlerts, getConfig, Ingestor } from './emissions';
import { FACTORY_COLS } from './auth';
import { SyntheticGenerator } from './synthetic';
import type { DeviceRow, FactoryRow } from './types';
import { istParts, istToday, toDate } from './time';

const MAX_BACKFILL_MS = 3 * 86400_000;
const BACKFILL_PER_TICK = 288; // one day at 5-minute sampling
const RAW_RETENTION_DAYS = 45;

export async function simulateTick(sql: Sql, opts: { force?: boolean; now?: Date } = {}) {
  const now = opts.now || new Date();
  const cfg = await getConfig(sql);
  if (!cfg.simulation_enabled && !opts.force) return { readings: 0, backfilled: 0, factories: 0 };

  const factories = await sql.q<FactoryRow>(
    `SELECT ${FACTORY_COLS} FROM factories WHERE simulation_enabled IS TRUE ORDER BY id`);
  const byId = new Map(factories.map((f) => [f.id, f]));
  const devices = factories.length
    ? await sql.q<DeviceRow>(
      `SELECT ${DEVICE_COLS} FROM devices WHERE factory_id = ANY($1::int[]) AND is_active IS TRUE AND archived IS NOT TRUE ORDER BY id`,
      [[...byId.keys()]])
    : [];

  const gen = new SyntheticGenerator();
  gen.anchor = istToday(now);
  const ing = new Ingestor();
  const step = Math.max(5, Math.min(cfg.simulation_interval_sec || 15, 300));
  const live = opts.force ? 1 : Math.max(1, Math.floor(60 / step));
  let readings = 0, backfilled = 0;

  for (const d of devices) {
    const f = byId.get(d.factory_id)!;
    const interval = d.sampling_interval_sec || DEFAULT_SAMPLING_SEC;
    const last = toDate(d.last_seen);
    if (last && (now.getTime() - last.getTime()) / 1000 > 2 * interval) {
      let t = Math.max(last.getTime(), now.getTime() - MAX_BACKFILL_MS) + interval * 1000;
      let n = 0;
      while (t < now.getTime() - (interval * 1000) / 2 && n < BACKFILL_PER_TICK) {
        ing.add(d, gen.payload(d, f, new Date(t), interval), 'simulator', false);
        backfilled++; n++;
        t += interval * 1000;
      }
      if (n >= BACKFILL_PER_TICK) continue; // still catching up; live readings resume once the gap is filled
    }
    for (let i = live - 1; i >= 0; i--) {
      const ts = new Date(now.getTime() - i * step * 1000);
      const seen = toDate(d.last_seen);
      if (seen && ts <= seen) continue;
      ing.add(d, gen.payload(d, f, ts, step), 'simulator', true);
      readings++;
    }
  }
  await ing.flush(sql);

  // Comparison / annual alert rules: one industry per run (round-robin by minute), all when forced.
  if (factories.length) {
    const minute = Math.floor(now.getTime() / 60_000);
    const targets = opts.force ? factories : [factories[minute % factories.length]];
    for (const f of targets) await evaluateFactoryAlerts(sql, f, now);
  }

  // Raw readings are kept RAW_RETENTION_DAYS; hourly roll-ups forever. Once every 6 hours.
  const p = istParts(now);
  if (p.min === 0 && p.h % 6 === 0) {
    await sql.q(`DELETE FROM sensor_readings WHERE timestamp < $1`, [new Date(now.getTime() - RAW_RETENTION_DAYS * 86400_000).toISOString()]);
  }
  return { readings, backfilled, factories: factories.length };
}

/** Loop status from the data itself (Workers keep no state between cron runs). */
export async function simulationStats(sql: Sql) {
  const r = await sql.one<{ last_tick: Date | null; ticks: number; readings: number }>(
    `SELECT MAX(created_at) AS last_tick, COUNT(DISTINCT date_trunc('minute', created_at))::int AS ticks, COUNT(*)::int AS readings
     FROM sensor_readings WHERE source = 'simulator' AND timestamp >= now() - interval '24 hours' AND created_at >= now() - interval '24 hours'`);
  return {
    running: true, last_tick: toDate(r?.last_tick)?.toISOString() ?? null, ticks: r?.ticks ?? 0,
    readings: r?.readings ?? 0, backfilled: null, last_error: null, window: '24h', schedule: 'every minute (Cloudflare cron)',
  };
}
