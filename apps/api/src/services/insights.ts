/**
 * Explainable energy insights (pure). Each insight carries the inputs and threshold that triggered it,
 * so the UI can show exactly why it appeared. Text is rendered client-side in English or Hindi from `code` + `params`.
 */
import { monthKey, round } from '@carbonseed/shared';
import type { CalcActivity } from './calc';

export type InsightCode = 'pf_low' | 'demand_exceeded' | 'demand_underused' | 'tariff_change' | 'fuel_price_change';

export interface Insight {
  code: InsightCode;
  severity: 'info' | 'warning';
  month: string;
  params: Record<string, string | number>;
  inputs: { label: string; value: string | number }[];
}

export interface InsightSettings {
  pfThreshold: number;
  demandUtilisationLow: number;
  priceChangeThreshold: number;
}

interface Meta {
  powerFactor?: number | null;
  maxDemandKva?: number | null;
  contractDemandKva?: number | null;
  energyCharges?: number | null;
  unitsKvah?: number | null;
}

const meta = (a: CalcActivity): Meta => (a.meta && typeof a.meta === 'object' ? (a.meta as Meta) : {});

export function billInsights(activities: CalcActivity[], s: InsightSettings, siteContractDemand: Map<string, number> = new Map()): Insight[] {
  const out: Insight[] = [];
  const bills = activities.filter((a) => a.kind === 'electricity').sort((a, b) => a.periodStart.getTime() - b.periodStart.getTime());

  // power factor and contract demand, per bill
  const underused: { month: string; md: number; cd: number }[] = [];
  for (const b of bills) {
    const m = meta(b);
    const month = monthKey(b.periodStart);
    const pf = m.powerFactor ?? (m.unitsKvah ? round(b.quantity / m.unitsKvah, 3) : null);
    if (pf !== null && pf !== undefined && pf < s.pfThreshold) {
      out.push({
        code: 'pf_low',
        severity: 'warning',
        month,
        params: { pf: round(pf, 3), threshold: s.pfThreshold },
        inputs: [
          { label: 'powerFactor', value: round(pf, 3) },
          { label: 'threshold', value: s.pfThreshold },
          ...(m.unitsKvah ? [{ label: 'unitsKvah', value: m.unitsKvah }] : []),
          { label: 'unitsKwh', value: b.quantity },
        ],
      });
    }
    const cd = m.contractDemandKva ?? (b.siteId ? siteContractDemand.get(b.siteId) : undefined) ?? null;
    const md = m.maxDemandKva ?? null;
    if (cd && md) {
      if (md > cd) {
        out.push({
          code: 'demand_exceeded',
          severity: 'warning',
          month,
          params: { md, cd, over: round(md - cd, 1) },
          inputs: [
            { label: 'maxDemandKva', value: md },
            { label: 'contractDemandKva', value: cd },
          ],
        });
        underused.length = 0;
      } else if (md < cd * s.demandUtilisationLow) {
        underused.push({ month, md, cd });
      } else {
        underused.length = 0;
      }
      if (underused.length === 3) {
        const peak = Math.max(...underused.map((u) => u.md));
        out.push({
          code: 'demand_underused',
          severity: 'info',
          month,
          params: { months: 3, peak, cd, pct: Math.round(s.demandUtilisationLow * 100) },
          inputs: [
            ...underused.map((u) => ({ label: `maxDemandKva ${u.month}`, value: u.md })),
            { label: 'contractDemandKva', value: cd },
            { label: 'threshold', value: `${Math.round(s.demandUtilisationLow * 100)}%` },
          ],
        });
      }
    }
  }

  // tariff change: effective rate per kWh month over month
  const rateByMonth = new Map<string, { cost: number; kwh: number }>();
  for (const b of bills) {
    const cost = meta(b).energyCharges ?? b.costInr;
    if (!cost || !b.quantity) continue;
    const k = monthKey(b.periodStart);
    const r = rateByMonth.get(k) ?? { cost: 0, kwh: 0 };
    r.cost += cost;
    r.kwh += b.quantity;
    rateByMonth.set(k, r);
  }
  out.push(...priceChanges([...rateByMonth.entries()], s.priceChangeThreshold, (month, prev, cur, change) => ({
    code: 'tariff_change',
    severity: change > 0 ? 'warning' : 'info',
    month,
    params: { from: prev, to: cur, change: round(change * 100, 1) },
    inputs: [
      { label: 'ratePrev', value: prev },
      { label: 'rateNow', value: cur },
      { label: 'threshold', value: `${Math.round(s.priceChangeThreshold * 100)}%` },
    ],
  })));

  // fuel price change per category
  const fuels = activities.filter((a) => a.kind === 'fuel' && a.costInr && a.quantity);
  const byCat = new Map<string, Map<string, { cost: number; kwh: number }>>();
  for (const f of fuels) {
    const k = monthKey(f.periodStart);
    const m = byCat.get(f.category) ?? new Map();
    const r = m.get(k) ?? { cost: 0, kwh: 0 };
    r.cost += f.costInr!;
    r.kwh += f.quantity;
    m.set(k, r);
    byCat.set(f.category, m);
  }
  for (const [cat, m] of byCat) {
    const unit = fuels.find((f) => f.category === cat)?.unit ?? '';
    out.push(...priceChanges([...m.entries()], s.priceChangeThreshold, (month, prev, cur, change) => ({
      code: 'fuel_price_change',
      severity: change > 0 ? 'warning' : 'info',
      month,
      params: { category: cat, unit, from: prev, to: cur, change: round(change * 100, 1) },
      inputs: [
        { label: 'pricePrev', value: prev },
        { label: 'priceNow', value: cur },
        { label: 'threshold', value: `${Math.round(s.priceChangeThreshold * 100)}%` },
      ],
    })));
  }
  return out.sort((a, b) => b.month.localeCompare(a.month));
}

function priceChanges(
  entries: [string, { cost: number; kwh: number }][],
  threshold: number,
  make: (month: string, prev: number, cur: number, change: number) => Insight,
): Insight[] {
  const sorted = entries.sort(([a], [b]) => a.localeCompare(b)).map(([m, r]) => ({ m, rate: r.cost / r.kwh }));
  const out: Insight[] = [];
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1]!.rate;
    const cur = sorted[i]!.rate;
    const change = (cur - prev) / prev;
    if (Math.abs(change) >= threshold) out.push(make(sorted[i]!.m, round(prev, 2), round(cur, 2), change));
  }
  return out;
}

/** Monthly cost trend and cost per tonne. */
export function costTrend(activities: CalcActivity[]) {
  const months = new Map<string, { electricity: number; fuel: number; byFuel: Record<string, number>; tonnes: number; kwh: number }>();
  for (const a of activities) {
    const k = monthKey(a.periodStart);
    const m = months.get(k) ?? { electricity: 0, fuel: 0, byFuel: {}, tonnes: 0, kwh: 0 };
    if (a.kind === 'electricity') {
      m.electricity += a.costInr ?? 0;
      m.kwh += a.quantity;
    } else if (a.kind === 'fuel') {
      m.fuel += a.costInr ?? 0;
      m.byFuel[a.category] = (m.byFuel[a.category] ?? 0) + (a.costInr ?? 0);
    } else if (a.kind === 'production') {
      m.tonnes += a.unit === 'kg' ? a.quantity / 1000 : a.quantity;
    }
    months.set(k, m);
  }
  return [...months.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, m]) => ({
      month,
      electricity: round(m.electricity, 0),
      fuel: round(m.fuel, 0),
      byFuel: Object.fromEntries(Object.entries(m.byFuel).map(([k, v]) => [k, round(v, 0)])),
      total: round(m.electricity + m.fuel, 0),
      tonnes: round(m.tonnes, 2),
      costPerTonne: m.tonnes > 0 ? round((m.electricity + m.fuel) / m.tonnes, 0) : null,
      kwhPerTonne: m.tonnes > 0 ? round(m.kwh / m.tonnes, 1) : null,
    }));
}
