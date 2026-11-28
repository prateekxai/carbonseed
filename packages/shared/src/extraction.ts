/**
 * Extraction document types, their fields, and how approved values become activity data.
 * Shared by the API (MockProvider, review, approval), the seed script and the review UI.
 */
import { ENERGY_CATEGORIES, type EnergyCategory } from './constants';

export type FieldType = 'string' | 'number' | 'date';

export interface FieldDef {
  key: string;
  type: FieldType;
  /** i18n key suffix used by the UI: `fields.<key>` */
  required?: boolean;
  unit?: string;
}

export const DOC_TYPES = ['electricity_bill', 'fuel_invoice', 'tally_voucher', 'meter_summary', 'manual'] as const;
export type DocType = (typeof DOC_TYPES)[number];

export const DOC_FIELDS: Record<DocType, FieldDef[]> = {
  electricity_bill: [
    { key: 'consumerNumber', type: 'string' },
    { key: 'discom', type: 'string' },
    { key: 'tariffCategory', type: 'string' },
    { key: 'periodStart', type: 'date', required: true },
    { key: 'periodEnd', type: 'date', required: true },
    { key: 'unitsKwh', type: 'number', required: true, unit: 'kWh' },
    { key: 'unitsKvah', type: 'number', unit: 'kVAh' },
    { key: 'maxDemandKva', type: 'number', unit: 'kVA' },
    { key: 'contractDemandKva', type: 'number', unit: 'kVA' },
    { key: 'powerFactor', type: 'number' },
    { key: 'energyCharges', type: 'number', unit: 'INR' },
    { key: 'fixedCharges', type: 'number', unit: 'INR' },
    { key: 'otherCharges', type: 'number', unit: 'INR' },
    { key: 'totalAmount', type: 'number', required: true, unit: 'INR' },
  ],
  fuel_invoice: [
    { key: 'vendorName', type: 'string' },
    { key: 'vendorGstin', type: 'string' },
    { key: 'invoiceNumber', type: 'string' },
    { key: 'invoiceDate', type: 'date', required: true },
    { key: 'fuelType', type: 'string', required: true },
    { key: 'quantity', type: 'number', required: true },
    { key: 'unit', type: 'string', required: true },
    { key: 'rate', type: 'number', unit: 'INR' },
    { key: 'amountBeforeTax', type: 'number', unit: 'INR' },
    { key: 'gstAmount', type: 'number', unit: 'INR' },
    { key: 'totalAmount', type: 'number', required: true, unit: 'INR' },
    { key: 'periodStart', type: 'date', required: true },
    { key: 'periodEnd', type: 'date', required: true },
  ],
  tally_voucher: [
    { key: 'voucherNumber', type: 'string' },
    { key: 'voucherDate', type: 'date', required: true },
    { key: 'voucherType', type: 'string' },
    { key: 'ledgerName', type: 'string' },
    { key: 'stockItem', type: 'string' },
    { key: 'category', type: 'string', required: true },
    { key: 'quantity', type: 'number', required: true },
    { key: 'unit', type: 'string', required: true },
    { key: 'amount', type: 'number', unit: 'INR' },
    { key: 'periodStart', type: 'date', required: true },
    { key: 'periodEnd', type: 'date', required: true },
  ],
  meter_summary: [
    { key: 'meterId', type: 'string', required: true },
    { key: 'periodStart', type: 'date', required: true },
    { key: 'periodEnd', type: 'date', required: true },
    { key: 'unitsKwh', type: 'number', required: true, unit: 'kWh' },
    { key: 'maxDemandKva', type: 'number', unit: 'kVA' },
    { key: 'powerFactor', type: 'number' },
    { key: 'rowCount', type: 'number' },
  ],
  manual: [
    { key: 'kind', type: 'string', required: true },
    { key: 'category', type: 'string', required: true },
    { key: 'quantity', type: 'number', required: true },
    { key: 'unit', type: 'string', required: true },
    { key: 'costInr', type: 'number', unit: 'INR' },
    { key: 'periodStart', type: 'date', required: true },
    { key: 'periodEnd', type: 'date', required: true },
    { key: 'process', type: 'string' },
    { key: 'productId', type: 'string' },
    { key: 'dataQuality', type: 'string' },
    { key: 'note', type: 'string' },
  ],
};

export type FieldValue = string | number | null;
export type FieldMap = Record<string, FieldValue>;

export interface Edit {
  field: string;
  value: FieldValue;
}

/** Original fields with corrections applied in order (originals are never mutated). */
export function applyEdits(fields: FieldMap, edits: Edit[]): FieldMap {
  const out: FieldMap = { ...fields };
  for (const e of edits) out[e.field] = e.value;
  return out;
}

/** Coerce a raw value to the field's declared type. Returns undefined when invalid. */
export function coerceField(def: FieldDef, value: unknown): FieldValue | undefined {
  if (value === null || value === undefined || value === '') return null;
  if (def.type === 'number') {
    const n = typeof value === 'number' ? value : Number(String(value).replace(/,/g, ''));
    return Number.isFinite(n) ? n : undefined;
  }
  if (def.type === 'date') {
    const s = String(value).slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) ? s : undefined;
  }
  return String(value).slice(0, 200);
}

export function missingRequired(docType: DocType, fields: FieldMap): string[] {
  return DOC_FIELDS[docType].filter((f) => f.required && (fields[f.key] === null || fields[f.key] === undefined || fields[f.key] === '')).map((f) => f.key);
}

export interface ActivityDraft {
  kind: 'electricity' | 'fuel' | 'production' | 'other';
  category: string;
  quantity: number;
  unit: string;
  costInr: number | null;
  periodStart: string;
  periodEnd: string;
  process: string | null;
  productId: string | null;
  dataQuality: 'actual' | 'estimated' | 'default_value';
  meta: Record<string, FieldValue>;
}

const num = (v: FieldValue | undefined): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : v == null ? null : Number(v));
const str = (v: FieldValue | undefined): string | null => (v == null || v === '' ? null : String(v));

/** Normalise a free-text fuel label (from an invoice or Tally ledger) to a known category key. */
export function normaliseCategory(label: string | null | undefined): string {
  const s = (label ?? '').toLowerCase();
  if (!s) return 'other';
  if ((Object.keys(ENERGY_CATEGORIES) as string[]).includes(s)) return s;
  if (/(electric|bijli|power|kwh)/.test(s)) return 'grid_electricity';
  if (/(diesel|hsd)/.test(s)) return 'diesel';
  if (/coal|koyla/.test(s)) return 'coal';
  if (/lpg/.test(s)) return 'lpg';
  if (/(png|natural gas|piped gas)/.test(s)) return 'png';
  if (/furnace oil/.test(s)) return 'furnace_oil';
  if (/petrol/.test(s)) return 'petrol';
  if (/(biomass|husk|wood)/.test(s)) return 'biomass';
  return 'other';
}

/** Turn approved (effective) extraction fields into activity data drafts. Throws on missing required fields. */
export function extractionToActivities(docType: DocType, fields: FieldMap): ActivityDraft[] {
  const missing = missingRequired(docType, fields);
  if (missing.length) throw new Error(`missing_fields:${missing.join(',')}`);
  const periodStart = String(fields.periodStart);
  const periodEnd = String(fields.periodEnd);
  switch (docType) {
    case 'electricity_bill':
      return [
        {
          kind: 'electricity',
          category: 'grid_electricity',
          quantity: num(fields.unitsKwh)!,
          unit: 'kWh',
          costInr: num(fields.totalAmount),
          periodStart,
          periodEnd,
          process: null,
          productId: null,
          dataQuality: 'actual',
          meta: {
            unitsKvah: num(fields.unitsKvah),
            maxDemandKva: num(fields.maxDemandKva),
            contractDemandKva: num(fields.contractDemandKva),
            powerFactor: num(fields.powerFactor),
            energyCharges: num(fields.energyCharges),
            fixedCharges: num(fields.fixedCharges),
            tariffCategory: str(fields.tariffCategory),
            consumerNumber: str(fields.consumerNumber),
          },
        },
      ];
    case 'meter_summary':
      return [
        {
          kind: 'electricity',
          category: 'grid_electricity',
          quantity: num(fields.unitsKwh)!,
          unit: 'kWh',
          costInr: null,
          periodStart,
          periodEnd,
          process: null,
          productId: null,
          dataQuality: 'actual',
          meta: { meterId: str(fields.meterId), maxDemandKva: num(fields.maxDemandKva), powerFactor: num(fields.powerFactor) },
        },
      ];
    case 'fuel_invoice': {
      const category = normaliseCategory(str(fields.fuelType));
      return [
        {
          kind: category === 'grid_electricity' ? 'electricity' : 'fuel',
          category,
          quantity: num(fields.quantity)!,
          unit: String(fields.unit),
          costInr: num(fields.totalAmount),
          periodStart,
          periodEnd,
          process: null,
          productId: null,
          dataQuality: 'actual',
          meta: { vendorName: str(fields.vendorName), invoiceNumber: str(fields.invoiceNumber), rate: num(fields.rate) },
        },
      ];
    }
    case 'tally_voucher': {
      const category = normaliseCategory(str(fields.category));
      return [
        {
          kind: category === 'grid_electricity' ? 'electricity' : 'fuel',
          category,
          quantity: num(fields.quantity)!,
          unit: String(fields.unit),
          costInr: num(fields.amount),
          periodStart,
          periodEnd,
          process: null,
          productId: null,
          dataQuality: 'actual',
          meta: { voucherNumber: str(fields.voucherNumber), ledgerName: str(fields.ledgerName), stockItem: str(fields.stockItem) },
        },
      ];
    }
    case 'manual': {
      const kind = String(fields.kind) as ActivityDraft['kind'];
      return [
        {
          kind,
          category: kind === 'production' ? 'production' : normaliseCategory(str(fields.category)) === 'other' ? String(fields.category) : normaliseCategory(str(fields.category)),
          quantity: num(fields.quantity)!,
          unit: String(fields.unit),
          costInr: num(fields.costInr),
          periodStart,
          periodEnd,
          process: str(fields.process),
          productId: str(fields.productId),
          dataQuality: (str(fields.dataQuality) as ActivityDraft['dataQuality']) ?? 'actual',
          meta: { note: str(fields.note) },
        },
      ];
    }
  }
}

/** Convert a quantity to the factor's activity unit. Returns null when no safe conversion exists. */
export function convertUnit(quantity: number, from: string, to: string): number | null {
  const f = normUnit(from);
  const t = normUnit(to);
  if (f === t) return quantity;
  const key = `${f}->${t}`;
  const table: Record<string, number> = {
    't->kg': 1000,
    'kg->t': 0.001,
    'mwh->kwh': 1000,
    'kwh->mwh': 0.001,
    'kl->litre': 1000,
    'litre->kl': 0.001,
  };
  return table[key] !== undefined ? quantity * table[key]! : null;
}

function normUnit(u: string): string {
  const s = u.trim().toLowerCase();
  if (['l', 'ltr', 'litre', 'litres', 'liter', 'liters'].includes(s)) return 'litre';
  if (['t', 'mt', 'tonne', 'tonnes', 'ton', 'tons'].includes(s)) return 't';
  if (['kg', 'kgs', 'kilogram', 'kilograms'].includes(s)) return 'kg';
  if (['kwh', 'unit', 'units'].includes(s)) return 'kwh';
  if (['scm', 'sm3', 'm3'].includes(s)) return 'scm';
  return s;
}

export function categoryScope(category: string): 1 | 2 | null {
  const c = ENERGY_CATEGORIES[category as EnergyCategory];
  return c ? c.scope : null;
}
