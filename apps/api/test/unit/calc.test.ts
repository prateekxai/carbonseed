import { describe, expect, it } from 'vitest';
import { calculate, selectFactor, type CalcActivity, type CalcFactor } from '../../src/services/calc';
import { billInsights, costTrend } from '../../src/services/insights';

const d = (s: string) => new Date(`${s}T00:00:00Z`);
let n = 0;
const act = (p: Partial<CalcActivity>): CalcActivity => ({
  id: `a${++n}`,
  kind: 'electricity',
  category: 'grid_electricity',
  quantity: 0,
  unit: 'kWh',
  costInr: null,
  periodStart: d('2026-05-01'),
  periodEnd: d('2026-05-31'),
  process: null,
  productId: null,
  siteId: 's1',
  dataQuality: 'actual',
  documentId: null,
  ...p,
});
const fac = (p: Partial<CalcFactor>): CalcFactor => ({
  id: `f-${p.key}-${p.version ?? 'v1'}`,
  key: 'grid_electricity',
  name: 'x',
  category: 'electricity',
  scope: 2,
  value: 0.5,
  unit: 'kgCO2e/kWh',
  activityUnit: 'kWh',
  sourceName: 'test',
  sourceUrl: null,
  version: 'v1',
  validFrom: d('2020-01-01'),
  validTo: null,
  isPlaceholder: false,
  isDemo: false,
  ...p,
});

const FACTORS = [
  fac({ key: 'grid_electricity', value: 0.5 }),
  fac({ key: 'diesel', category: 'fuel', scope: 1, value: 2, unit: 'kgCO2e/litre', activityUnit: 'litre' }),
  fac({ key: 'lpg', category: 'fuel', scope: 1, value: 3, unit: 'kgCO2e/kg', activityUnit: 'kg' }),
  fac({ key: 'coal', category: 'fuel', scope: 1, value: 2, unit: 'kgCO2e/kg', activityUnit: 'kg' }),
];
const PRODUCTS = [
  { id: 'pA', name: 'Bolts', cnCode: '731815', isMain: true },
  { id: 'pB', name: 'Nuts', cnCode: '731816', isMain: false },
  { id: 'pC', name: 'Screws', cnCode: '731815', isMain: false },
];

describe('calculation engine', () => {
  it('multiplies activity by factor and splits scopes', () => {
    const out = calculate({
      activities: [
        act({ quantity: 1000, costInr: 8000 }),
        act({ kind: 'fuel', category: 'diesel', quantity: 100, unit: 'litre', costInr: 9000 }),
      ],
      factors: FACTORS,
      products: PRODUCTS,
      isDemo: false,
    });
    expect(out.totals).toMatchObject({ scope1: 0.2, scope2: 0.5, total: 0.7, energyCostInr: 17000, electricityKwh: 1000 });
    expect(out.flags.map((f) => f.code)).toContain('no_production');
  });

  it('allocates process emissions by production weight per process, site-wide by total weight', () => {
    const out = calculate({
      activities: [
        act({ kind: 'fuel', category: 'lpg', quantity: 1000, unit: 'kg', process: 'furnace' }), // 3 t, furnace only
        act({ quantity: 2000 }), // 1 t, site-wide
        act({ kind: 'production', category: 'production', quantity: 30, unit: 't', productId: 'pA', process: 'furnace' }),
        act({ kind: 'production', category: 'production', quantity: 10, unit: 't', productId: 'pB' }),
      ],
      factors: FACTORS,
      products: PRODUCTS,
      isDemo: false,
    });
    const a = out.byProduct.find((p) => p.productId === 'pA')!;
    const b = out.byProduct.find((p) => p.productId === 'pB')!;
    expect(a).toMatchObject({ tonnes: 30, scope1: 3, scope2: 0.75, total: 3.75, perTonne: 0.125, directPerTonne: 0.1, indirectPerTonne: 0.025 });
    expect(b).toMatchObject({ tonnes: 10, scope1: 0, scope2: 0.25, perTonne: 0.025 });
    // allocation conserves emissions
    expect(a.total + b.total).toBeCloseTo(out.totals.total, 6);
  });

  it('groups products by CN code', () => {
    const out = calculate({
      activities: [
        act({ quantity: 4000 }), // 2 t
        act({ kind: 'production', category: 'production', quantity: 10, unit: 't', productId: 'pA' }),
        act({ kind: 'production', category: 'production', quantity: 10000, unit: 'kg', productId: 'pC' }),
      ],
      factors: FACTORS,
      products: PRODUCTS,
      isDemo: false,
    });
    expect(out.byCn).toHaveLength(1);
    expect(out.byCn[0]).toMatchObject({ cnCode: '731815', tonnes: 20, total: 2, perTonne: 0.1 });
  });

  it('converts units and flags impossible conversions', () => {
    const out = calculate({
      activities: [
        act({ kind: 'fuel', category: 'coal', quantity: 2, unit: 't' }), // 2000 kg * 2 = 4 t
        act({ kind: 'fuel', category: 'diesel', quantity: 5, unit: 'kg' }), // kg -> litre impossible
      ],
      factors: FACTORS,
      products: [],
      isDemo: false,
    });
    expect(out.totals.scope1).toBe(4);
    expect(out.flags.some((f) => f.code === 'unit_mismatch' && f.category === 'diesel')).toBe(true);
  });

  it('flags missing factors (placeholders have no value) instead of guessing', () => {
    const out = calculate({
      activities: [act({ kind: 'fuel', category: 'png', quantity: 100, unit: 'scm' })],
      factors: [...FACTORS, fac({ key: 'png', value: null, isPlaceholder: true, activityUnit: 'scm' })],
      products: [],
      isDemo: false,
    });
    expect(out.totals.total).toBe(0);
    expect(out.flags).toContainEqual(expect.objectContaining({ code: 'factor_missing', category: 'png', severity: 'error' }));
  });

  it('never applies demo factors to real companies', () => {
    const demoOnly = [fac({ key: 'grid_electricity', value: 1, isDemo: true, version: 'demo-1.0' })];
    const real = calculate({ activities: [act({ quantity: 1000 })], factors: demoOnly, products: [], isDemo: false });
    expect(real.totals.total).toBe(0);
    expect(real.flags[0]!.code).toBe('factor_missing');
    const demo = calculate({ activities: [act({ quantity: 1000 })], factors: demoOnly, products: [], isDemo: true });
    expect(demo.totals.scope2).toBe(1);
    expect(demo.flags.map((f) => f.code)).toContain('factor_demo');
  });

  it('picks the factor version valid for the activity period, preferring real over demo', () => {
    const versions = [
      fac({ key: 'grid_electricity', version: '2025', value: 0.8, validFrom: d('2025-01-01'), validTo: d('2025-12-31') }),
      fac({ key: 'grid_electricity', version: '2026', value: 0.7, validFrom: d('2026-01-01') }),
      fac({ key: 'grid_electricity', version: 'demo-1.0', value: 1, isDemo: true }),
    ];
    expect(selectFactor(versions, 'grid_electricity', d('2025-06-01'), d('2025-06-30'), true).factor!.version).toBe('2025');
    expect(selectFactor(versions, 'grid_electricity', d('2026-06-01'), d('2026-06-30'), true).factor!.version).toBe('2026');
  });

  it('counts estimated and default-value data in flags', () => {
    const out = calculate({ activities: [act({ quantity: 10, dataQuality: 'estimated' }), act({ quantity: 10, dataQuality: 'default_value' })], factors: FACTORS, products: [], isDemo: false });
    expect(out.flags.map((f) => f.code)).toEqual(expect.arrayContaining(['estimated_data', 'default_value_data']));
  });

  it('records lineage per activity line', () => {
    const out = calculate({ activities: [act({ id: 'x1', quantity: 100, documentId: 'doc1' })], factors: FACTORS, products: [], isDemo: false });
    expect(out.lines[0]).toMatchObject({ activityId: 'x1', documentId: 'doc1', factorKey: 'grid_electricity', factorVersion: 'v1', factorValue: 0.5, scope: 2, tco2e: 0.05 });
  });
});

describe('energy insights', () => {
  const settings = { pfThreshold: 0.9, demandUtilisationLow: 0.75, priceChangeThreshold: 0.05 };
  const bill = (month: string, kwh: number, meta: Record<string, number>, costInr?: number) =>
    act({ periodStart: d(`${month}-01`), periodEnd: d(`${month}-28`), quantity: kwh, costInr: costInr ?? null, meta });

  it('flags low power factor with the inputs that triggered it', () => {
    const r = billInsights([bill('2026-06', 1000, { powerFactor: 0.86 })], settings);
    expect(r).toEqual([expect.objectContaining({ code: 'pf_low', month: '2026-06', params: { pf: 0.86, threshold: 0.9 } })]);
    expect(r[0]!.inputs.length).toBeGreaterThan(0);
  });

  it('derives power factor from kWh / kVAh when not printed', () => {
    const r = billInsights([bill('2026-06', 850, { unitsKvah: 1000 })], settings);
    expect(r[0]).toMatchObject({ code: 'pf_low', params: { pf: 0.85 } });
  });

  it('flags max demand above contract demand', () => {
    const r = billInsights([bill('2026-07', 1000, { maxDemandKva: 520, contractDemandKva: 500, powerFactor: 0.95 })], settings);
    expect(r[0]).toMatchObject({ code: 'demand_exceeded', params: { md: 520, cd: 500, over: 20 } });
  });

  it('flags contract demand under-use after three consecutive months', () => {
    const bills = ['2026-04', '2026-05', '2026-06'].map((m) => bill(m, 1000, { maxDemandKva: 300, contractDemandKva: 500, powerFactor: 0.95 }));
    const r = billInsights(bills, settings);
    expect(r.filter((x) => x.code === 'demand_underused')).toHaveLength(1);
    expect(billInsights(bills.slice(0, 2), settings).some((x) => x.code === 'demand_underused')).toBe(false);
  });

  it('flags tariff changes above the threshold only', () => {
    const r = billInsights(
      [
        bill('2026-07', 1000, { energyCharges: 7100, powerFactor: 0.95 }),
        bill('2026-08', 1000, { energyCharges: 7668, powerFactor: 0.95 }), // +8%
        bill('2026-09', 1000, { energyCharges: 7700, powerFactor: 0.95 }), // +0.4%
      ],
      settings,
    );
    const t = r.filter((x) => x.code === 'tariff_change');
    expect(t).toHaveLength(1);
    expect(t[0]).toMatchObject({ month: '2026-08', params: { from: 7.1, to: 7.67, change: 8 } });
  });

  it('flags fuel price changes per fuel', () => {
    const r = billInsights(
      [
        act({ kind: 'fuel', category: 'diesel', unit: 'litre', quantity: 100, costInr: 9000, periodStart: d('2026-05-01') }),
        act({ kind: 'fuel', category: 'diesel', unit: 'litre', quantity: 100, costInr: 9900, periodStart: d('2026-06-01') }),
      ],
      settings,
    );
    expect(r[0]).toMatchObject({ code: 'fuel_price_change', params: { category: 'diesel', from: 90, to: 99, change: 10 } });
  });

  it('builds a cost trend with cost per tonne', () => {
    const t = costTrend([
      act({ quantity: 1000, costInr: 8000 }),
      act({ kind: 'fuel', category: 'diesel', quantity: 10, unit: 'litre', costInr: 2000 }),
      act({ kind: 'production', category: 'production', quantity: 5, unit: 't', productId: 'pA' }),
    ]);
    expect(t[0]).toMatchObject({ month: '2026-05', electricity: 8000, fuel: 2000, total: 10000, tonnes: 5, costPerTonne: 2000, kwhPerTonne: 200 });
  });
});
