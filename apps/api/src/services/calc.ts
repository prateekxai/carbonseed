/**
 * Calculation engine (pure, no I/O).
 *
 * Emissions line = activity quantity (converted to the factor's activity unit) × emission factor.
 * Scope comes from the factor (1 = direct fuel combustion, 2 = purchased electricity).
 * Allocation to products: emissions of each process are shared across products in proportion to
 * the production weight (tonnes) recorded for that process; site-wide activity (no process) is shared
 * by total production weight. Per-tonne = allocated emissions / tonnes produced.
 */
import { convertUnit, monthKey, round } from '@carbonseed/shared';

export interface CalcActivity {
  id: string;
  kind: 'electricity' | 'fuel' | 'production' | 'other';
  category: string;
  quantity: number;
  unit: string;
  costInr: number | null;
  periodStart: Date;
  periodEnd: Date;
  process: string | null;
  productId: string | null;
  siteId: string | null;
  dataQuality: string;
  documentId: string | null;
  meta?: unknown;
}

export interface CalcFactor {
  id: string;
  key: string;
  name: string;
  category: string;
  scope: number;
  value: number | null;
  unit: string;
  activityUnit: string;
  sourceName: string;
  sourceUrl: string | null;
  version: string;
  validFrom: Date;
  validTo: Date | null;
  isPlaceholder: boolean;
  isDemo: boolean;
}

export interface CalcProduct {
  id: string;
  name: string;
  cnCode: string;
  isMain: boolean;
}

export type FlagCode =
  | 'factor_missing'
  | 'factor_demo'
  | 'unit_mismatch'
  | 'estimated_data'
  | 'default_value_data'
  | 'no_production'
  | 'process_without_production'
  | 'pending_reviews';

export interface Flag {
  code: FlagCode;
  severity: 'info' | 'warning' | 'error';
  category?: string;
  activityId?: string;
  count?: number;
  detail?: string;
}

export interface Line {
  activityId: string;
  documentId: string | null;
  month: string;
  category: string;
  process: string | null;
  quantity: number;
  unit: string;
  convertedQuantity: number | null;
  factorId: string | null;
  factorKey: string | null;
  factorVersion: string | null;
  factorValue: number | null;
  factorUnit: string | null;
  scope: 1 | 2 | null;
  tco2e: number;
  costInr: number | null;
}

export interface ProductResult {
  productId: string;
  name: string;
  cnCode: string;
  isMain: boolean;
  tonnes: number;
  scope1: number;
  scope2: number;
  total: number;
  perTonne: number | null;
  directPerTonne: number | null;
  indirectPerTonne: number | null;
}

export interface CalcOutput {
  totals: { scope1: number; scope2: number; total: number; energyCostInr: number; electricityKwh: number; productionTonnes: number };
  byCategory: { category: string; scope: number | null; quantity: number; unit: string; tco2e: number; costInr: number; factorKey: string | null; factorVersion: string | null }[];
  byProcess: { process: string; scope1: number; scope2: number }[];
  byProduct: ProductResult[];
  byCn: { cnCode: string; products: string[]; tonnes: number; scope1: number; scope2: number; total: number; perTonne: number | null }[];
  byMonth: { month: string; scope1: number; scope2: number; costInr: number; kwh: number; tonnes: number }[];
  lines: Line[];
  flags: Flag[];
}

const SITE = '__site__';

/** Choose the factor version that applies to an activity period. Demo factors only for demo companies. */
export function selectFactor(factors: CalcFactor[], category: string, start: Date, end: Date, allowDemo: boolean): { factor: CalcFactor | null; placeholderOnly: boolean } {
  const candidates = factors.filter(
    (f) => f.key === category && f.category !== 'cbam_default' && f.validFrom <= start && (!f.validTo || f.validTo >= end) && (allowDemo || !f.isDemo),
  );
  const withValue = candidates.filter((f) => f.value !== null && f.value > 0);
  withValue.sort((a, b) => Number(a.isDemo) - Number(b.isDemo) || b.validFrom.getTime() - a.validFrom.getTime() || b.version.localeCompare(a.version));
  return { factor: withValue[0] ?? null, placeholderOnly: candidates.length > 0 && withValue.length === 0 };
}

function toTco2e(quantity: number, factor: CalcFactor): number {
  const v = factor.value ?? 0;
  return factor.unit.toLowerCase().startsWith('tco2') ? quantity * v : (quantity * v) / 1000;
}

export function calculate(input: { activities: CalcActivity[]; factors: CalcFactor[]; products: CalcProduct[]; isDemo: boolean }): CalcOutput {
  const { activities, factors, products, isDemo } = input;
  const flags: Flag[] = [];
  const lines: Line[] = [];
  const productById = new Map(products.map((p) => [p.id, p]));
  const months = new Map<string, { scope1: number; scope2: number; costInr: number; kwh: number; tonnes: number }>();
  const month = (d: Date) => {
    const k = monthKey(d);
    if (!months.has(k)) months.set(k, { scope1: 0, scope2: 0, costInr: 0, kwh: 0, tonnes: 0 });
    return months.get(k)!;
  };
  const flagOnce = (f: Flag) => {
    if (!flags.some((x) => x.code === f.code && x.category === f.category)) flags.push(f);
  };

  // production (tonnes) by process and product
  const production: { productId: string; process: string; tonnes: number; month: string }[] = [];
  let estimated = 0;
  let defaults = 0;
  for (const a of activities) {
    if (a.dataQuality === 'estimated') estimated++;
    if (a.dataQuality === 'default_value') defaults++;
    if (a.kind !== 'production') continue;
    if (!a.productId || !productById.has(a.productId)) continue;
    const t = convertUnit(a.quantity, a.unit, 't');
    if (t === null) {
      flags.push({ code: 'unit_mismatch', severity: 'warning', activityId: a.id, detail: `production unit ${a.unit}` });
      continue;
    }
    production.push({ productId: a.productId, process: a.process ?? SITE, tonnes: t, month: monthKey(a.periodStart) });
    month(a.periodStart).tonnes += t;
  }
  if (estimated) flags.push({ code: 'estimated_data', severity: 'info', count: estimated });
  if (defaults) flags.push({ code: 'default_value_data', severity: 'warning', count: defaults });

  // emission lines
  for (const a of activities) {
    if (a.kind === 'production') continue;
    const m = month(a.periodStart);
    if (a.costInr) m.costInr += a.costInr;
    if (a.kind === 'electricity') {
      const kwh = convertUnit(a.quantity, a.unit, 'kWh');
      if (kwh !== null) m.kwh += kwh;
    }
    const { factor, placeholderOnly } = selectFactor(factors, a.category, a.periodStart, a.periodEnd, isDemo);
    const base: Line = {
      activityId: a.id,
      documentId: a.documentId,
      month: monthKey(a.periodStart),
      category: a.category,
      process: a.process,
      quantity: a.quantity,
      unit: a.unit,
      convertedQuantity: null,
      factorId: null,
      factorKey: null,
      factorVersion: null,
      factorValue: null,
      factorUnit: null,
      scope: null,
      tco2e: 0,
      costInr: a.costInr,
    };
    if (!factor) {
      flagOnce({ code: 'factor_missing', severity: 'error', category: a.category, detail: placeholderOnly ? 'placeholder without value' : 'no factor for category' });
      lines.push(base);
      continue;
    }
    const q = convertUnit(a.quantity, a.unit, factor.activityUnit);
    if (q === null) {
      flags.push({ code: 'unit_mismatch', severity: 'error', category: a.category, activityId: a.id, detail: `${a.unit} → ${factor.activityUnit}` });
      lines.push({ ...base, factorId: factor.id, factorKey: factor.key, factorVersion: factor.version });
      continue;
    }
    if (factor.isDemo) flagOnce({ code: 'factor_demo', severity: 'warning', category: a.category });
    const scope = (factor.scope === 2 ? 2 : 1) as 1 | 2;
    const tco2e = toTco2e(q, factor);
    lines.push({
      ...base,
      convertedQuantity: q,
      factorId: factor.id,
      factorKey: factor.key,
      factorVersion: factor.version,
      factorValue: factor.value,
      factorUnit: factor.unit,
      scope,
      tco2e,
    });
    if (scope === 1) m.scope1 += tco2e;
    else m.scope2 += tco2e;
  }

  // totals and groupings
  const scope1 = lines.filter((l) => l.scope === 1).reduce((s, l) => s + l.tco2e, 0);
  const scope2 = lines.filter((l) => l.scope === 2).reduce((s, l) => s + l.tco2e, 0);
  const catMap = new Map<string, CalcOutput['byCategory'][number]>();
  for (const l of lines) {
    const c = catMap.get(l.category) ?? { category: l.category, scope: l.scope, quantity: 0, unit: l.unit, tco2e: 0, costInr: 0, factorKey: l.factorKey, factorVersion: l.factorVersion };
    c.quantity += l.convertedQuantity ?? l.quantity;
    c.tco2e += l.tco2e;
    c.costInr += l.costInr ?? 0;
    if (l.factorVersion && c.factorVersion && c.factorVersion !== l.factorVersion) c.factorVersion = 'multiple';
    catMap.set(l.category, c);
  }
  const procMap = new Map<string, { scope1: number; scope2: number }>();
  for (const l of lines) {
    const p = procMap.get(l.process ?? SITE) ?? { scope1: 0, scope2: 0 };
    if (l.scope === 1) p.scope1 += l.tco2e;
    if (l.scope === 2) p.scope2 += l.tco2e;
    procMap.set(l.process ?? SITE, p);
  }

  // allocation
  const alloc = new Map<string, { scope1: number; scope2: number }>();
  const totalTonnes = production.reduce((s, p) => s + p.tonnes, 0);
  if (totalTonnes === 0 && (scope1 > 0 || scope2 > 0)) flags.push({ code: 'no_production', severity: 'warning' });
  if (totalTonnes > 0) {
    for (const [proc, e] of procMap) {
      let weights = production.filter((p) => p.process === proc);
      if (proc !== SITE && weights.length === 0) {
        flags.push({ code: 'process_without_production', severity: 'info', detail: proc });
        weights = production;
      }
      if (proc === SITE) weights = production;
      const w = weights.reduce((s, p) => s + p.tonnes, 0);
      if (w === 0) continue;
      for (const p of weights) {
        const share = p.tonnes / w;
        const a = alloc.get(p.productId) ?? { scope1: 0, scope2: 0 };
        a.scope1 += e.scope1 * share;
        a.scope2 += e.scope2 * share;
        alloc.set(p.productId, a);
      }
    }
  }
  const tonnesByProduct = new Map<string, number>();
  for (const p of production) tonnesByProduct.set(p.productId, (tonnesByProduct.get(p.productId) ?? 0) + p.tonnes);

  const byProduct: ProductResult[] = products
    .filter((p) => tonnesByProduct.has(p.id))
    .map((p) => {
      const t = tonnesByProduct.get(p.id) ?? 0;
      const a = alloc.get(p.id) ?? { scope1: 0, scope2: 0 };
      const total = a.scope1 + a.scope2;
      return {
        productId: p.id,
        name: p.name,
        cnCode: p.cnCode,
        isMain: p.isMain,
        tonnes: round(t, 3),
        scope1: round(a.scope1, 4),
        scope2: round(a.scope2, 4),
        total: round(total, 4),
        perTonne: t > 0 ? round(total / t, 4) : null,
        directPerTonne: t > 0 ? round(a.scope1 / t, 4) : null,
        indirectPerTonne: t > 0 ? round(a.scope2 / t, 4) : null,
      };
    });
  const cnMap = new Map<string, CalcOutput['byCn'][number]>();
  for (const p of byProduct) {
    const c = cnMap.get(p.cnCode) ?? { cnCode: p.cnCode, products: [], tonnes: 0, scope1: 0, scope2: 0, total: 0, perTonne: null };
    c.products.push(p.name);
    c.tonnes += p.tonnes;
    c.scope1 += p.scope1;
    c.scope2 += p.scope2;
    c.total += p.total;
    cnMap.set(p.cnCode, c);
  }
  const byCn = [...cnMap.values()].map((c) => ({ ...c, tonnes: round(c.tonnes, 3), scope1: round(c.scope1, 4), scope2: round(c.scope2, 4), total: round(c.total, 4), perTonne: c.tonnes > 0 ? round(c.total / c.tonnes, 4) : null }));

  const energyCostInr = activities.filter((a) => a.kind !== 'production').reduce((s, a) => s + (a.costInr ?? 0), 0);
  const electricityKwh = activities.filter((a) => a.kind === 'electricity').reduce((s, a) => s + (convertUnit(a.quantity, a.unit, 'kWh') ?? 0), 0);

  return {
    totals: {
      scope1: round(scope1, 4),
      scope2: round(scope2, 4),
      total: round(scope1 + scope2, 4),
      energyCostInr: round(energyCostInr, 2),
      electricityKwh: round(electricityKwh, 2),
      productionTonnes: round(totalTonnes, 3),
    },
    byCategory: [...catMap.values()].map((c) => ({ ...c, quantity: round(c.quantity, 3), tco2e: round(c.tco2e, 4), costInr: round(c.costInr, 2) })).sort((a, b) => b.tco2e - a.tco2e),
    byProcess: [...procMap.entries()].map(([process, e]) => ({ process: process === SITE ? 'site' : process, scope1: round(e.scope1, 4), scope2: round(e.scope2, 4) })),
    byProduct,
    byCn,
    byMonth: [...months.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([m, v]) => ({ month: m, scope1: round(v.scope1, 4), scope2: round(v.scope2, 4), costInr: round(v.costInr, 2), kwh: round(v.kwh, 2), tonnes: round(v.tonnes, 3) })),
    lines,
    flags,
  };
}
