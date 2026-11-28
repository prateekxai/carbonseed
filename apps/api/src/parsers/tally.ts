import { XMLParser } from 'fast-xml-parser';
import * as XLSX from 'xlsx';

export interface TallyRule {
  match: string[];
  category: string;
  unit: string;
}

export interface TallyPreset {
  voucherTypes?: string[];
  rules: TallyRule[];
}

export interface TallyEntry {
  voucherNumber: string | null;
  voucherDate: string; // YYYY-MM-DD
  voucherType: string | null;
  ledgerName: string | null;
  stockItem: string | null;
  category: string;
  quantity: number | null;
  unit: string;
  amount: number | null;
  periodStart: string;
  periodEnd: string;
  /** what matched, for the reviewer */
  matchedOn: string;
}

const asArray = <T>(v: T | T[] | undefined): T[] => (v === undefined || v === null ? [] : Array.isArray(v) ? v : [v]);
const text = (v: unknown): string => (v === null || v === undefined ? '' : typeof v === 'object' ? String((v as { '#text'?: unknown })['#text'] ?? '') : String(v)).trim();

function monthBounds(ymd: string) {
  const [y, m] = ymd.split('-').map(Number) as [number, number];
  return { periodStart: `${ymd.slice(0, 7)}-01`, periodEnd: new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10) };
}

/** Tally dates are YYYYMMDD. Excel exports may carry dd-mm-yyyy, d-Mon-yy or serial numbers. */
export function tallyDate(raw: string | number): string | null {
  if (typeof raw === 'number' && raw > 20000 && raw < 80000) {
    const d = new Date(Date.UTC(1899, 11, 30) + raw * 86_400_000);
    return d.toISOString().slice(0, 10);
  }
  const s = String(raw).trim();
  if (/^\d{8}$/.test(s)) return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const dmy = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
  if (dmy) {
    const y = dmy[3]!.length === 2 ? `20${dmy[3]}` : dmy[3]!;
    return `${y}-${dmy[2]!.padStart(2, '0')}-${dmy[1]!.padStart(2, '0')}`;
  }
  const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const dMonY = s.match(/^(\d{1,2})[- ]([A-Za-z]{3})[a-z]*[- ,]+(\d{2,4})$/);
  if (dMonY) {
    const m = months.indexOf(dMonY[2]!.toLowerCase());
    if (m >= 0) {
      const y = dMonY[3]!.length === 2 ? `20${dMonY[3]}` : dMonY[3]!;
      return `${y}-${String(m + 1).padStart(2, '0')}-${dMonY[1]!.padStart(2, '0')}`;
    }
  }
  return null;
}

/** " 500 Ltr" / "1,200.50 Kgs" -> { qty, unit } */
export function parseQty(raw: string): { qty: number | null; unit: string | null } {
  const m = raw.replace(/,/g, '').trim().match(/^(-?\d+(?:\.\d+)?)\s*([A-Za-z.]+)?/);
  if (!m) return { qty: null, unit: null };
  return { qty: Math.abs(Number(m[1])), unit: m[2] ? normaliseUnit(m[2]) : null };
}

function normaliseUnit(u: string): string {
  const s = u.toLowerCase().replace(/\.$/, '');
  if (['l', 'ltr', 'ltrs', 'litre', 'litres', 'liter', 'liters'].includes(s)) return 'litre';
  if (['kg', 'kgs', 'kilo', 'kilogram'].includes(s)) return 'kg';
  if (['mt', 't', 'ton', 'tons', 'tonne', 'tonnes'].includes(s)) return 't';
  if (['scm', 'sm3', 'm3', 'cum'].includes(s)) return 'scm';
  if (['kwh', 'unit', 'units'].includes(s)) return 'kWh';
  return s;
}

export function matchRule(preset: TallyPreset, ...names: (string | null | undefined)[]): { rule: TallyRule; on: string } | null {
  for (const name of names) {
    if (!name) continue;
    const lower = name.toLowerCase();
    for (const rule of preset.rules) {
      if (rule.match.some((w) => lower.includes(w.toLowerCase()))) return { rule, on: name };
    }
  }
  return null;
}

/** Parse a Tally XML export (Tally Prime / Tally.ERP 9 ENVELOPE format) into energy-relevant entries. */
export function parseTallyXml(xml: string, preset: TallyPreset): { entries: TallyEntry[]; vouchers: number } {
  const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_', parseTagValue: false, trimValues: true });
  const doc = parser.parse(xml);
  const vouchers: Record<string, unknown>[] = [];
  const walk = (node: unknown) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) return node.forEach(walk);
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      if (k === 'VOUCHER') asArray(v as Record<string, unknown> | Record<string, unknown>[]).forEach((x) => vouchers.push(x));
      else walk(v);
    }
  };
  walk(doc);

  const entries: TallyEntry[] = [];
  for (const v of vouchers) {
    const date = tallyDate(text(v.DATE));
    if (!date) continue;
    const vType = text(v.VOUCHERTYPENAME) || text(v['@_VCHTYPE']) || null;
    if (preset.voucherTypes?.length && vType && !preset.voucherTypes.some((t) => vType.toLowerCase().includes(t.toLowerCase()))) continue;
    const vNo = text(v.VOUCHERNUMBER) || null;
    const narration = text(v.NARRATION);
    const ledgers = [...asArray(v['ALLLEDGERENTRIES.LIST']), ...asArray(v['LEDGERENTRIES.LIST'])] as Record<string, unknown>[];
    const inventory = [...asArray(v['ALLINVENTORYENTRIES.LIST']), ...asArray(v['INVENTORYENTRIES.LIST'])] as Record<string, unknown>[];
    // inventory entries may also be nested inside ledger entries
    for (const l of ledgers) inventory.push(...(asArray(l['INVENTORYALLOCATIONS.LIST']) as Record<string, unknown>[]));
    const bounds = monthBounds(date);
    let matchedInventory = false;

    for (const inv of inventory) {
      const item = text(inv.STOCKITEMNAME);
      const hit = matchRule(preset, item);
      if (!hit) continue;
      matchedInventory = true;
      const q = parseQty(text(inv.ACTUALQTY) || text(inv.BILLEDQTY));
      const amount = Number(text(inv.AMOUNT).replace(/,/g, ''));
      entries.push({
        voucherNumber: vNo,
        voucherDate: date,
        voucherType: vType,
        ledgerName: ledgers.map((l) => text(l.LEDGERNAME)).find((n) => n && matchRule(preset, n)) ?? (ledgers[0] ? text(ledgers[0].LEDGERNAME) : null),
        stockItem: item,
        category: hit.rule.category,
        quantity: q.qty,
        unit: q.unit ?? hit.rule.unit,
        amount: Number.isFinite(amount) ? Math.abs(amount) : null,
        ...bounds,
        matchedOn: `stock item: ${hit.on}`,
      });
    }
    if (matchedInventory) continue;
    for (const l of ledgers) {
      const name = text(l.LEDGERNAME);
      const hit = matchRule(preset, name, narration);
      if (!hit) continue;
      const amount = Number(text(l.AMOUNT).replace(/,/g, ''));
      entries.push({
        voucherNumber: vNo,
        voucherDate: date,
        voucherType: vType,
        ledgerName: name,
        stockItem: null,
        category: hit.rule.category,
        quantity: null, // not in the voucher — the reviewer fills it in from the bill
        unit: hit.rule.unit,
        amount: Number.isFinite(amount) ? Math.abs(amount) : null,
        ...bounds,
        matchedOn: `ledger: ${hit.on}`,
      });
      break;
    }
  }
  return { entries, vouchers: vouchers.length };
}

/** Parse an Excel Day Book export (Date / Particulars / Vch Type / Vch No. / Debit / Credit / Quantity). */
export function parseTallyExcel(bytes: Uint8Array, preset: TallyPreset): { entries: TallyEntry[]; vouchers: number } {
  const wb = XLSX.read(bytes, { type: 'array' });
  const entries: TallyEntry[] = [];
  let vouchers = 0;
  for (const sheetName of wb.SheetNames) {
    const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[sheetName]!, { header: 1, raw: true, blankrows: false });
    const headerIdx = rows.findIndex((r) => r.some((c) => String(c).trim().toLowerCase() === 'date') && r.some((c) => /particulars/i.test(String(c))));
    if (headerIdx < 0) continue;
    const header = rows[headerIdx]!.map((c) => String(c ?? '').trim().toLowerCase());
    const col = (re: RegExp) => header.findIndex((h) => re.test(h));
    const iDate = col(/^date$/);
    const iPart = col(/particulars/);
    const iType = col(/vch\s*type|voucher\s*type/);
    const iNo = col(/vch\s*no|voucher\s*no/);
    const iDebit = col(/debit/);
    const iCredit = col(/credit/);
    const iQty = col(/qty|quantity/);
    for (const r of rows.slice(headerIdx + 1)) {
      const date = tallyDate((r[iDate] as string | number) ?? '');
      if (!date) continue;
      vouchers++;
      const particulars = String(r[iPart] ?? '').trim();
      const hit = matchRule(preset, particulars);
      if (!hit) continue;
      const q = iQty >= 0 ? parseQty(String(r[iQty] ?? '')) : { qty: null, unit: null };
      const debit = Number(String(r[iDebit] ?? '').replace(/,/g, ''));
      const credit = Number(String(r[iCredit] ?? '').replace(/,/g, ''));
      const amount = Number.isFinite(debit) && debit ? debit : Number.isFinite(credit) && credit ? credit : null;
      entries.push({
        voucherNumber: iNo >= 0 ? String(r[iNo] ?? '') || null : null,
        voucherDate: date,
        voucherType: iType >= 0 ? String(r[iType] ?? '') || null : null,
        ledgerName: particulars,
        stockItem: null,
        category: hit.rule.category,
        quantity: q.qty,
        unit: q.unit ?? hit.rule.unit,
        amount,
        ...monthBounds(date),
        matchedOn: `particulars: ${hit.on}`,
      });
    }
  }
  return { entries, vouchers };
}
