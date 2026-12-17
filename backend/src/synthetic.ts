/**
 * Synthetic chimney-emission generator.
 *
 * Produces exactly the payload a CO2 device sends to POST /ingest (IP, CO2 % v/v, flue
 * temperature, flue velocity, ambient pressure), so the rest of the pipeline cannot tell
 * simulated data from real data.
 *
 *   load      = shift pattern (continuous / two-shift) x weekday factor
 *   trend     = week-level scenario multiplier (gives week-over-week movement)
 *   upset     = occasional 10-25 min process upset (+35..60 % CO2 mass rate)
 *   flow      = design_flow x load x trend x sqrt(upset) x AR(1) noise
 *   co2 %     = design_co2 x (0.9 + 0.1 load) x sqrt(upset) x noise
 *   velocity  = actual flow (at flue temp / pressure) / chimney area
 */
import { STD_PRESSURE_KPA } from './emissions';
import type { DeviceRow, FactoryRow } from './types';
import { CDate, DAY_MS, istParts, istToday, isoWeek, cdate } from './time';

const FLUE_TEMP_BY_FUEL: Record<string, number> = {
  coal: 165, 'pet coke': 185, petcoke: 185, 'natural gas': 140, png: 140, 'furnace oil': 210, lshs: 205, biomass: 150, diesel: 230,
};
const PATTERN_BY_INDUSTRY: Record<string, string> = {
  cement: 'continuous', steel: 'continuous', chemicals: 'continuous', power: 'continuous',
  paper: 'continuous', glass: 'continuous', textiles: 'two_shift', food: 'two_shift',
};
// Week-level multipliers for the most recent weeks: index 0 = the current week (days 0-6 ago).
const WEEK_SCENARIO: Record<string, number[]> = {
  steel: [1.13, 1.0, 0.98, 1.02],
  chemicals: [0.93, 1.0, 1.03, 0.99],
  cement: [1.04, 1.01, 0.97, 1.0],
  textiles: [1.06, 0.99, 1.02, 0.97],
};
const DAY_SCENARIO: Record<string, Record<number, number>> = { cement: { 1: 1.2 } };
const UPSET_PER_DAY = 0.15;
const DESIGN_CO2_BY_INDUSTRY: Record<string, number> = {
  cement: 22, steel: 16, chemicals: 11, power: 13, textiles: 12, paper: 12, glass: 10, food: 9,
};
const DESIGN_VELOCITY_MS = 12;

/** Nominal Nm3/h for a device from its chimney diameter at a typical 12 m/s and ~170 degC. */
export const defaultDesignFlow = (d: DeviceRow) =>
  DESIGN_VELOCITY_MS * Math.PI * (d.stack_diameter_m || 1) ** 2 / 4 * 3600 * 273.15 / (273.15 + 170);

function seeded(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => {
    h += 0x6d2b79f5;
    let t = h;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gauss(sd: number) {
  const u = 1 - Math.random(), v = Math.random();
  return sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

type NodeState = { ar: number; upsetUntil: number; upsetMult: number };
const state = new Map<number, NodeState>(); // per isolate; smooth noise between ticks when the isolate is reused

export class SyntheticGenerator {
  anchor: CDate = istToday();

  trend(f: FactoryRow, day: CDate): number {
    const industry = (f.industry || '').toLowerCase();
    const daysAgo = Math.max(0, Math.round((this.anchor.getTime() - day.getTime()) / DAY_MS));
    const weeks = WEEK_SCENARIO[industry];
    let mult: number;
    if (weeks && Math.floor(daysAgo / 7) < weeks.length) mult = weeks[Math.floor(daysAgo / 7)];
    else {
      const r = seeded(`${f.id}-${day.getUTCFullYear()}-${isoWeek(day)}`);
      mult = 1 + 0.05 * Math.sin((2 * Math.PI * (day.getUTCMonth() + 1)) / 12 + f.id) + (r() * 0.08 - 0.04);
    }
    return mult * (DAY_SCENARIO[industry]?.[daysAgo] ?? 1);
  }

  static load(f: FactoryRow, hour: number, sunday: boolean): number {
    const pattern = PATTERN_BY_INDUSTRY[(f.industry || '').toLowerCase()] || 'continuous';
    const h = hour;
    if (pattern === 'two_shift') {
      let base: number;
      if (h >= 6 && h < 22) base = 0.95 + 0.03 * Math.sin((2 * Math.PI * (h - 9)) / 16);
      else if (h >= 5 && h < 6) base = 0.3 + 0.65 * (h - 5);
      else if (h >= 22 && h < 23) base = 0.95 - 0.65 * (h - 22);
      else base = 0.3;
      return base * (sunday ? 0.45 : 1);
    }
    return (0.93 + 0.04 * Math.sin((2 * Math.PI * (h - 15)) / 24)) * (sunday ? 0.97 : 1);
  }

  payload(d: DeviceRow, f: FactoryRow, ts: Date, intervalS?: number) {
    const interval = intervalS || d.sampling_interval_sec || 300;
    const p = istParts(ts);
    const hour = p.h + p.min / 60;
    const st = state.get(d.id) || { ar: 0, upsetUntil: 0, upsetMult: 1 };
    state.set(d.id, st);
    const phi = Math.exp(-interval / 1800); // AR(1): slow wandering around the set point (~2 % sd)
    st.ar = phi * st.ar + Math.sqrt(1 - phi ** 2) * gauss(0.02);

    let upset = 1;
    if (ts.getTime() < st.upsetUntil) upset = st.upsetMult;
    else if (Math.random() < (UPSET_PER_DAY * interval) / 86400) {
      st.upsetMult = 1.35 + Math.random() * 0.25;
      st.upsetUntil = ts.getTime() + (10 + Math.random() * 15) * 60_000;
      upset = st.upsetMult;
    }

    const load = SyntheticGenerator.load(f, hour, p.dow === 0);
    const trend = this.trend(f, cdate(p.y, p.m, p.d));
    const designFlow = d.design_flow_nm3h || defaultDesignFlow(d);
    const designCo2 = d.design_co2_pct || DESIGN_CO2_BY_INDUSTRY[(f.industry || '').toLowerCase()] || 10;
    const flow = Math.max(designFlow * load * trend * Math.sqrt(upset) * (1 + st.ar) * (1 + gauss(0.008)), 0);
    const co2 = Math.min(Math.max(designCo2 * (0.9 + 0.1 * Math.min(load, 1)) * Math.sqrt(upset) * (1 + gauss(0.012)), 0.2), 40);
    const baseTemp = FLUE_TEMP_BY_FUEL[(d.fuel_type || '').toLowerCase()] ?? 170;
    const flueTemp = baseTemp * (0.85 + 0.15 * Math.min(load, 1)) + gauss(2);
    const pressure = 1006 + 3 * Math.sin((2 * Math.PI * (p.h - 10)) / 12) + gauss(0.6);
    const diameter = d.stack_diameter_m || 1;
    const actualM3h = (flow * (273.15 + flueTemp)) / 273.15 * (STD_PRESSURE_KPA / (pressure / 10));
    const velocity = actualM3h / 3600 / ((Math.PI * diameter ** 2) / 4);
    const r = (v: number, n: number) => Math.round(v * 10 ** n) / 10 ** n;
    return {
      ip_address: d.ip_address,
      timestamp: ts.toISOString(),
      co2_pct: r(co2, 3),
      flue_temp_c: r(flueTemp, 1),
      velocity_ms: r(velocity, 3),
      pressure: r(pressure, 1),
    };
  }
}
