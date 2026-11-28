/** Small RFC 4180-style CSV parser (quotes, escaped quotes, CRLF). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const s = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    if (quoted) {
      if (ch === '"') {
        if (s[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += ch;
      continue;
    }
    if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && s[i + 1] === '\n') i++;
      row.push(field);
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
      field = '';
    } else field += ch;
  }
  row.push(field);
  if (row.some((c) => c.trim() !== '')) rows.push(row);
  return rows;
}

export function toCsv(rows: (string | number | null | undefined)[][]): string {
  return rows
    .map((r) =>
      r
        .map((v) => {
          const s = v === null || v === undefined ? '' : String(v);
          return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
        })
        .join(','),
    )
    .join('\r\n');
}

export const METER_TEMPLATE_HEADER = ['date', 'meter_id', 'kwh', 'max_demand_kva', 'power_factor'];

export const METER_TEMPLATE_CSV =
  toCsv([
    METER_TEMPLATE_HEADER,
    ['2026-10-01', 'MAIN-INCOMER', '2850', '410', '0.95'],
    ['2026-10-02', 'MAIN-INCOMER', '2910', '425', '0.94'],
    ['2026-10-01', 'FURNACE-FEEDER', '1200', '', ''],
  ]) + '\r\n';

export interface MeterRowError {
  row: number;
  message: string;
}

export interface MeterSummary {
  meterId: string;
  month: string; // YYYY-MM
  periodStart: string;
  periodEnd: string;
  unitsKwh: number;
  maxDemandKva: number | null;
  powerFactor: number | null;
  rowCount: number;
}

/** Parse a meter CSV (template columns) into per-meter, per-month summaries. */
export function summariseMeterCsv(text: string): { summaries: MeterSummary[]; errors: MeterRowError[]; rowCount: number } {
  const rows = parseCsv(text);
  const errors: MeterRowError[] = [];
  if (rows.length === 0) return { summaries: [], errors: [{ row: 0, message: 'File is empty' }], rowCount: 0 };
  const header = rows[0]!.map((h) => h.trim().toLowerCase().replace(/\s+/g, '_'));
  const idx = (name: string, alts: string[] = []) => [name, ...alts].map((n) => header.indexOf(n)).find((i) => i >= 0) ?? -1;
  const iDate = idx('date');
  const iMeter = idx('meter_id', ['meter', 'meterid']);
  const iKwh = idx('kwh', ['units', 'energy_kwh']);
  const iMd = idx('max_demand_kva', ['md_kva', 'max_demand']);
  const iPf = idx('power_factor', ['pf']);
  if (iDate < 0 || iKwh < 0) {
    return { summaries: [], errors: [{ row: 1, message: 'Header must include date and kwh columns (download the template).' }], rowCount: 0 };
  }
  const groups = new Map<string, { meterId: string; month: string; kwh: number; md: number | null; pfSum: number; pfN: number; n: number }>();
  for (let r = 1; r < rows.length; r++) {
    const cells = rows[r]!;
    const date = (cells[iDate] ?? '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) {
      errors.push({ row: r + 1, message: `Invalid date "${date}" (use YYYY-MM-DD)` });
      continue;
    }
    const kwh = Number((cells[iKwh] ?? '').replace(/,/g, ''));
    if (!Number.isFinite(kwh) || kwh < 0) {
      errors.push({ row: r + 1, message: `Invalid kWh "${cells[iKwh] ?? ''}"` });
      continue;
    }
    const meterId = (iMeter >= 0 ? cells[iMeter] : '')?.trim() || 'MAIN';
    const mdRaw = iMd >= 0 ? (cells[iMd] ?? '').trim() : '';
    const pfRaw = iPf >= 0 ? (cells[iPf] ?? '').trim() : '';
    const md = mdRaw ? Number(mdRaw) : null;
    const pf = pfRaw ? Number(pfRaw) : null;
    if (pf !== null && (!Number.isFinite(pf) || pf <= 0 || pf > 1)) {
      errors.push({ row: r + 1, message: `Invalid power factor "${pfRaw}"` });
      continue;
    }
    const month = date.slice(0, 7);
    const key = `${meterId}|${month}`;
    const g = groups.get(key) ?? { meterId, month, kwh: 0, md: null, pfSum: 0, pfN: 0, n: 0 };
    g.kwh += kwh;
    if (md !== null && Number.isFinite(md)) g.md = g.md === null ? md : Math.max(g.md, md);
    if (pf !== null) {
      g.pfSum += pf;
      g.pfN++;
    }
    g.n++;
    groups.set(key, g);
  }
  const summaries: MeterSummary[] = [...groups.values()]
    .sort((a, b) => (a.month + a.meterId).localeCompare(b.month + b.meterId))
    .map((g) => {
      const [y, m] = g.month.split('-').map(Number) as [number, number];
      return {
        meterId: g.meterId,
        month: g.month,
        periodStart: `${g.month}-01`,
        periodEnd: new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10),
        unitsKwh: Math.round(g.kwh * 100) / 100,
        maxDemandKva: g.md,
        powerFactor: g.pfN ? Math.round((g.pfSum / g.pfN) * 1000) / 1000 : null,
        rowCount: g.n,
      };
    });
  return { summaries, errors: errors.slice(0, 50), rowCount: rows.length - 1 };
}
