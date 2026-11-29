import { unzipSync, strFromU8 } from 'fflate';
import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { calculate } from '../../src/services/calc';
import type { ReportData } from '../../src/services/reports/data';
import { brsrSupplier, cbamPack, monitoringPlan, monthlyEnergy } from '../../src/services/reports/generators';

const d = (s: string) => new Date(`${s}T00:00:00Z`);
const activities = [
  { id: 'a1', kind: 'electricity' as const, category: 'grid_electricity', quantity: 10000, unit: 'kWh', costInr: 80000, periodStart: d('2026-09-01'), periodEnd: d('2026-09-30'), process: null, productId: null, siteId: 's1', dataQuality: 'actual', documentId: 'doc1' },
  { id: 'a2', kind: 'fuel' as const, category: 'diesel', quantity: 100, unit: 'litre', costInr: 9000, periodStart: d('2026-09-01'), periodEnd: d('2026-09-30'), process: null, productId: null, siteId: 's1', dataQuality: 'actual', documentId: null },
  { id: 'a3', kind: 'production' as const, category: 'production', quantity: 20, unit: 't', costInr: null, periodStart: d('2026-09-01'), periodEnd: d('2026-09-30'), process: null, productId: 'p1', siteId: 's1', dataQuality: 'actual', documentId: null },
];
const factors = [
  { id: 'f1', key: 'grid_electricity', name: 'Grid', category: 'electricity', scope: 2, value: 0.7, unit: 'kgCO2e/kWh', activityUnit: 'kWh', sourceName: 'Test source', sourceUrl: null, version: 'v1', validFrom: d('2020-01-01'), validTo: null, isPlaceholder: false, isDemo: false },
  { id: 'f2', key: 'diesel', name: 'Diesel', category: 'fuel', scope: 1, value: 2.5, unit: 'kgCO2e/litre', activityUnit: 'litre', sourceName: 'Test source', sourceUrl: null, version: 'v1', validFrom: d('2020-01-01'), validTo: null, isPlaceholder: false, isDemo: false },
];
const products = [{ id: 'p1', name: 'Bolts', cnCode: '73181590', isMain: true, hsnCode: '731815', companyId: 'c', createdAt: new Date(), updatedAt: new Date() }];
const outputs = calculate({ activities, factors, products, isDemo: false });

const data = {
  company: {
    id: 'c',
    name: 'Test Fasteners',
    legalName: null,
    city: 'Kanpur',
    state: 'Uttar Pradesh',
    sites: [{ id: 's1', name: 'Unit 1', address: 'Panki, Kanpur', discom: 'KESCo', consumerNumber: 'X1', contractDemandKva: 500 }],
    products,
    memberships: [{ role: 'owner', user: { name: 'Owner', email: 'o@example.com' } }],
  },
  run: { id: 'run1', status: 'locked', hash: 'a'.repeat(64), lockedAt: new Date(), createdAt: new Date() },
  outputs,
  factorVersions: factors.map((f) => ({ id: f.id, key: f.key, name: f.name, version: f.version, value: f.value, unit: f.unit, activityUnit: f.activityUnit, scope: f.scope, sourceName: f.sourceName, sourceUrl: f.sourceUrl, isDemo: false, validFrom: '2020-01-01' })),
  activities,
  settings: { pfThreshold: 0.9, productionUnit: 't', demandUtilisationLow: 0.75, priceChangeThreshold: 0.05 },
  documents: [{ id: 'doc1', filename: 'bill-sep.pdf' }],
  pendingReviews: 0,
  cbamMapping: { note: 'n', columns: [{ header: 'CN code', field: 'cnCode' }, { header: 'Production quantity (t)', field: 'productionTonnes' }, { header: 'Specific direct embedded emissions (tCO2e/t)', field: 'directPerTonne' }, { header: 'Specific indirect embedded emissions (tCO2e/t)', field: 'indirectPerTonne' }] },
  reportTemplates: { monitoring_plan: { title: 'Monitoring plan', watermark: 'Draft for verifier review' } },
} as unknown as ReportData;

const start = d('2026-09-01');
const end = d('2026-09-30');
const isPdf = (b: Uint8Array) => strFromU8(b.slice(0, 5)) === '%PDF-';

describe('report generators', () => {
  it('CBAM pack: xlsx with mapped columns + pdf', async () => {
    const files = await cbamPack(data, start, end);
    expect(files.map((f) => f.name)).toEqual(['cbam-data-pack_2026-09-01_2026-09-30.xlsx', 'cbam-data-pack_2026-09-01_2026-09-30.pdf']);
    const wb = XLSX.read(files[0]!.bytes, { type: 'array' });
    expect(wb.SheetNames).toContain('CBAM mapping');
    const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets['CBAM mapping']!, { header: 1 });
    expect(rows[0]).toEqual(['CN code', 'Production quantity (t)', 'Specific direct embedded emissions (tCO2e/t)', 'Specific indirect embedded emissions (tCO2e/t)']);
    // 7 tCO2e electricity + 0.25 t diesel over 20 t
    expect(rows[1]).toEqual(['73181590', 20, 0.0125, 0.35]);
    expect(isPdf(files[1]!.bytes)).toBe(true);
  });

  it('monitoring plan: docx carries the draft watermark text, pdf is valid', async () => {
    const files = await monitoringPlan(data, start, end);
    const docx = unzipSync(files[0]!.bytes);
    const xml = strFromU8(docx['word/document.xml']!) + Object.entries(docx).filter(([k]) => k.startsWith('word/header')).map(([, v]) => strFromU8(v)).join('');
    expect(xml).toContain('Draft for verifier review');
    expect(xml.toUpperCase()).toContain('DRAFT FOR VERIFIER REVIEW');
    expect(isPdf(files[1]!.bytes)).toBe(true);
  });

  it('BRSR supplier sheet converts kWh to GJ exactly', async () => {
    const [f] = await brsrSupplier(data, start, end);
    const rows = XLSX.utils.sheet_to_json<unknown[]>(XLSX.read(f!.bytes, { type: 'array' }).Sheets['Supplier sheet']!, { header: 1 });
    expect(rows.find((r) => r[2] === 'GJ')?.[1]).toBe(36);
    expect(rows.find((r) => r[0] === 'Scope 2 emissions')?.[1]).toBe(7);
  });

  it('monthly energy report is a PDF', async () => {
    const [f] = await monthlyEnergy(data, start, end, [{ month: '2026-09', code: 'pf_low', params: { pf: 0.86, threshold: 0.9 } }]);
    expect(isPdf(f!.bytes)).toBe(true);
  });
});
