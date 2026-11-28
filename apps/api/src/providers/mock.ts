import type { FieldMap } from '@carbonseed/shared';
import type { ExtractionInput, ExtractionOutput, ExtractionProvider } from './types';

/** Deterministic PRNG seeded from the document hash, so the same file always "extracts" the same values. */
function seeded(hex: string) {
  let a = parseInt(hex.slice(0, 8), 16) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const r2 = (n: number) => Math.round(n * 100) / 100;

function lastMonth(): { ps: string; pe: string } {
  const now = new Date();
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0));
  return { ps: start.toISOString().slice(0, 10), pe: end.toISOString().slice(0, 10) };
}

/**
 * MockProvider — no OCR, no LLM, no network. It returns plausible, clearly simulated values derived
 * from the file hash so the review flow can be exercised end to end. Every value must be checked
 * by a person against the document before approval (the UI says so).
 */
export class MockProvider implements ExtractionProvider {
  readonly name = 'mock';

  async extract(input: ExtractionInput): Promise<ExtractionOutput> {
    const rnd = seeded(input.sha256);
    const period = input.periodStart && input.periodEnd ? { ps: input.periodStart, pe: input.periodEnd } : lastMonth();
    const conf = (lowChance = 0.15) => r2(rnd() < lowChance ? 0.5 + rnd() * 0.2 : 0.82 + rnd() * 0.17);

    if (input.kind === 'electricity_bill') {
      const cd = input.site?.contractDemandKva ?? Math.round(150 + rnd() * 450);
      const kwh = Math.round(20_000 + rnd() * 90_000);
      const pf = r2(0.84 + rnd() * 0.14);
      const md = Math.round(cd * (0.65 + rnd() * 0.45));
      const energy = Math.round(kwh * (6.8 + rnd() * 1.2));
      const fixed = Math.round(Math.max(md, cd * 0.75) * 300);
      const other = Math.round(energy * 0.05);
      const fields: FieldMap = {
        consumerNumber: input.site?.consumerNumber ?? `MOCK-${input.sha256.slice(0, 6).toUpperCase()}`,
        discom: input.site?.discom ?? 'UPPCL',
        tariffCategory: input.site?.tariffCategory ?? 'HV-2',
        periodStart: period.ps,
        periodEnd: period.pe,
        unitsKwh: kwh,
        unitsKvah: Math.round(kwh / pf),
        maxDemandKva: md,
        contractDemandKva: cd,
        powerFactor: pf,
        energyCharges: energy,
        fixedCharges: fixed,
        otherCharges: other,
        totalAmount: energy + fixed + other,
      };
      const confidence = Object.fromEntries(Object.keys(fields).map((k) => [k, conf()]));
      return { docType: 'electricity_bill', fields, confidence, provider: this.name, notes: 'Simulated extraction (MockProvider).' };
    }

    const fuels = [
      { type: 'diesel', unit: 'litre', base: 400, spread: 1200, rate: 90 },
      { type: 'coal', unit: 'kg', base: 8000, spread: 20000, rate: 11 },
      { type: 'lpg', unit: 'kg', base: 500, spread: 3000, rate: 78 },
      { type: 'png', unit: 'scm', base: 2000, spread: 8000, rate: 48 },
    ];
    const guess = fuels.find((f) => input.filename.toLowerCase().includes(f.type)) ?? fuels[Math.floor(rnd() * fuels.length)]!;
    const qty = Math.round(guess.base + rnd() * guess.spread);
    const rate = r2(guess.rate * (0.95 + rnd() * 0.1));
    const before = Math.round(qty * rate);
    const gst = Math.round(before * 0.05);
    const fields: FieldMap = {
      vendorName: 'Vendor name (simulated)',
      vendorGstin: null,
      invoiceNumber: `INV-${input.sha256.slice(0, 6).toUpperCase()}`,
      invoiceDate: period.pe,
      fuelType: guess.type,
      quantity: qty,
      unit: guess.unit,
      rate,
      amountBeforeTax: before,
      gstAmount: gst,
      totalAmount: before + gst,
      periodStart: period.ps,
      periodEnd: period.pe,
    };
    const confidence = Object.fromEntries(Object.keys(fields).map((k) => [k, conf(k === 'vendorName' ? 0.6 : 0.15)]));
    return { docType: 'fuel_invoice', fields, confidence, provider: this.name, notes: 'Simulated extraction (MockProvider).' };
  }
}

export function getProvider(): ExtractionProvider {
  return new MockProvider();
}
