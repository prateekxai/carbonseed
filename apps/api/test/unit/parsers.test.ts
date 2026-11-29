import { extractionToActivities, applyEdits, convertUnit, normaliseCategory } from '@carbonseed/shared';
import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { METER_TEMPLATE_CSV, parseCsv, summariseMeterCsv, toCsv } from '../../src/parsers/csv';
import { parseQty, parseTallyExcel, parseTallyXml, tallyDate, type TallyPreset } from '../../src/parsers/tally';
import { MockProvider } from '../../src/providers/mock';
import { checkUpload, safeFilename } from '../../src/services/storage';

const PRESET: TallyPreset = {
  voucherTypes: ['Purchase', 'Journal', 'Payment'],
  rules: [
    { match: ['electricity', 'uppcl', 'kesco'], category: 'grid_electricity', unit: 'kWh' },
    { match: ['diesel', 'hsd'], category: 'diesel', unit: 'litre' },
    { match: ['coal'], category: 'coal', unit: 'kg' },
  ],
};

describe('CSV', () => {
  it('parses quotes, escaped quotes and CRLF', () => {
    expect(parseCsv('a,"b,c","d ""q"""\r\n1,2,3\n')).toEqual([
      ['a', 'b,c', 'd "q"'],
      ['1', '2', '3'],
    ]);
    expect(parseCsv(toCsv([['x,y', 'z"'], [1, null]]))).toEqual([
      ['x,y', 'z"'],
      ['1', ''],
    ]);
  });

  it('summarises the meter template per meter and month', () => {
    const r = summariseMeterCsv(METER_TEMPLATE_CSV);
    expect(r.errors).toEqual([]);
    expect(r.rowCount).toBe(3);
    const main = r.summaries.find((s) => s.meterId === 'MAIN-INCOMER')!;
    expect(main).toMatchObject({ month: '2026-10', unitsKwh: 5760, maxDemandKva: 425, powerFactor: 0.945, rowCount: 2, periodEnd: '2026-10-31' });
    expect(r.summaries).toHaveLength(2);
  });

  it('reports bad rows without failing the whole file', () => {
    const r = summariseMeterCsv('date,meter_id,kwh,power_factor\n2026-10-01,M1,100,0.9\nbad-date,M1,5,\n2026-10-02,M1,abc,\n2026-10-03,M1,50,1.4\n');
    expect(r.summaries[0]!.unitsKwh).toBe(100);
    expect(r.errors.map((e) => e.row)).toEqual([3, 4, 5]);
  });

  it('rejects files without the required header', () => {
    expect(summariseMeterCsv('foo,bar\n1,2').errors[0]!.message).toMatch(/header/i);
  });
});

const TALLY_XML = `<?xml version="1.0"?>
<ENVELOPE><HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER>
<BODY><IMPORTDATA><REQUESTDATA>
<TALLYMESSAGE xmlns:UDF="TallyUDF">
  <VOUCHER VCHTYPE="Purchase" ACTION="Create">
    <DATE>20261015</DATE><VOUCHERTYPENAME>Purchase</VOUCHERTYPENAME><VOUCHERNUMBER>P-101</VOUCHERNUMBER>
    <ALLLEDGERENTRIES.LIST><LEDGERNAME>Diesel Purchase</LEDGERNAME><AMOUNT>45000.00</AMOUNT></ALLLEDGERENTRIES.LIST>
    <ALLINVENTORYENTRIES.LIST><STOCKITEMNAME>HSD</STOCKITEMNAME><ACTUALQTY> 500 Ltr</ACTUALQTY><AMOUNT>-45000.00</AMOUNT></ALLINVENTORYENTRIES.LIST>
  </VOUCHER>
</TALLYMESSAGE>
<TALLYMESSAGE>
  <VOUCHER VCHTYPE="Journal">
    <DATE>20261031</DATE><VOUCHERTYPENAME>Journal</VOUCHERTYPENAME><VOUCHERNUMBER>J-7</VOUCHERNUMBER>
    <ALLLEDGERENTRIES.LIST><LEDGERNAME>KESCo Electricity Charges</LEDGERNAME><AMOUNT>-312000.00</AMOUNT></ALLLEDGERENTRIES.LIST>
    <ALLLEDGERENTRIES.LIST><LEDGERNAME>Bank</LEDGERNAME><AMOUNT>312000.00</AMOUNT></ALLLEDGERENTRIES.LIST>
  </VOUCHER>
</TALLYMESSAGE>
<TALLYMESSAGE>
  <VOUCHER VCHTYPE="Sales"><DATE>20261020</DATE><VOUCHERTYPENAME>Sales</VOUCHERTYPENAME>
    <ALLLEDGERENTRIES.LIST><LEDGERNAME>Diesel recovery</LEDGERNAME><AMOUNT>100</AMOUNT></ALLLEDGERENTRIES.LIST>
  </VOUCHER>
</TALLYMESSAGE>
</REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>`;

describe('Tally', () => {
  it('parses dates and quantities', () => {
    expect(tallyDate('20261015')).toBe('2026-10-15');
    expect(tallyDate('15-10-2026')).toBe('2026-10-15');
    expect(tallyDate('1-Oct-26')).toBe('2026-10-01');
    expect(parseQty(' 1,200.5 Kgs')).toEqual({ qty: 1200.5, unit: 'kg' });
    expect(parseQty('500 Ltr')).toEqual({ qty: 500, unit: 'litre' });
  });

  it('extracts energy entries from XML; skips other voucher types', () => {
    const r = parseTallyXml(TALLY_XML, PRESET);
    expect(r.vouchers).toBe(3);
    expect(r.entries).toHaveLength(2);
    const diesel = r.entries.find((e) => e.category === 'diesel')!;
    expect(diesel).toMatchObject({ quantity: 500, unit: 'litre', amount: 45000, voucherNumber: 'P-101', periodStart: '2026-10-01', periodEnd: '2026-10-31' });
    const power = r.entries.find((e) => e.category === 'grid_electricity')!;
    expect(power.quantity).toBeNull(); // kWh is not in Tally — the reviewer enters it
    expect(power.amount).toBe(312000);
  });

  it('extracts energy entries from an Excel Day Book', () => {
    const ws = XLSX.utils.aoa_to_sheet([
      ['Demo Co', '', '', '', '', ''],
      ['Date', 'Particulars', 'Vch Type', 'Vch No.', 'Debit', 'Credit', 'Quantity'],
      ['05-10-2026', 'Coal Purchase', 'Purchase', 'P-9', '220000', '', '20000 kg'],
      ['06-10-2026', 'Office Rent', 'Payment', 'X-1', '50000', '', ''],
    ]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Day Book');
    const bytes = new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }));
    const r = parseTallyExcel(bytes, PRESET);
    expect(r.entries).toHaveLength(1);
    expect(r.entries[0]).toMatchObject({ category: 'coal', quantity: 20000, unit: 'kg', amount: 220000, voucherDate: '2026-10-05' });
  });
});

describe('uploads', () => {
  const pdf = new TextEncoder().encode('%PDF-1.4 test');
  it('accepts matching type, extension and magic bytes', () => {
    expect(checkUpload('bill.pdf', 'application/pdf', pdf).mimeType).toBe('application/pdf');
    expect(checkUpload('meter.csv', 'application/vnd.ms-excel', new TextEncoder().encode('date,kwh\n')).mimeType).toBe('text/csv');
  });
  it('rejects disallowed types and content mismatches', () => {
    expect(() => checkUpload('x.exe', 'application/octet-stream', pdf)).toThrow(/Upload a PDF/);
    expect(() => checkUpload('fake.pdf', 'application/pdf', new TextEncoder().encode('<html>'))).toThrow(/do not match/);
    expect(() => checkUpload('photo.png', 'image/png', pdf)).toThrow(/do not match/);
    expect(() => checkUpload('empty.pdf', 'application/pdf', new Uint8Array())).toThrow(/empty/);
    expect(() => checkUpload('big.pdf', 'application/pdf', new Uint8Array(16 * 1024 * 1024))).toThrow(/under/);
  });
  it('sanitises filenames', () => {
    expect(safeFilename('../../etc/passwd')).toBe('passwd');
    expect(safeFilename('बिल अक्टूबर.pdf')).toMatch(/\.pdf$/);
  });
});

describe('MockProvider', () => {
  const base = {
    documentId: 'd',
    filename: 'bill.pdf',
    mimeType: 'application/pdf',
    sizeBytes: 10,
    sha256: 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f9',
    kind: 'electricity_bill' as const,
    periodStart: '2026-10-01',
    periodEnd: '2026-10-31',
    site: { discom: 'KESCo', consumerNumber: 'C-1', tariffCategory: 'HV-2', contractDemandKva: 500 },
    bytes: null,
  };
  it('is deterministic per file hash and uses the given period and site', async () => {
    const p = new MockProvider();
    const a = await p.extract(base);
    const b = await p.extract(base);
    expect(a).toEqual(b);
    expect(a.fields).toMatchObject({ periodStart: '2026-10-01', discom: 'KESCo', contractDemandKva: 500 });
    expect(a.provider).toBe('mock');
    for (const c of Object.values(a.confidence)) expect(c).toBeGreaterThan(0.4);
    // the output maps cleanly to activity data
    expect(extractionToActivities('electricity_bill', a.fields)[0]!.unit).toBe('kWh');
  });
  it('guesses fuel type from the filename for invoices', async () => {
    const r = await new MockProvider().extract({ ...base, kind: 'fuel_invoice', filename: 'coal-invoice-oct.pdf' });
    expect(r.fields.fuelType).toBe('coal');
    expect(extractionToActivities('fuel_invoice', r.fields)[0]).toMatchObject({ kind: 'fuel', category: 'coal', unit: 'kg' });
  });
});

describe('extraction → activity mapping', () => {
  it('applies edits without mutating the original', () => {
    const original = { unitsKwh: 100, periodStart: '2026-10-01' };
    const eff = applyEdits(original, [{ field: 'unitsKwh', value: 120 }]);
    expect(eff.unitsKwh).toBe(120);
    expect(original.unitsKwh).toBe(100);
  });
  it('refuses to map when required fields are missing', () => {
    expect(() => extractionToActivities('tally_voucher', { category: 'diesel', quantity: null, unit: 'litre', voucherDate: '2026-10-01', periodStart: '2026-10-01', periodEnd: '2026-10-31' })).toThrow(/missing_fields:quantity/);
  });
  it('normalises categories and units', () => {
    expect(normaliseCategory('HSD Diesel')).toBe('diesel');
    expect(normaliseCategory('KESCo Electricity Charges')).toBe('grid_electricity');
    expect(convertUnit(2, 't', 'kg')).toBe(2000);
    expect(convertUnit(5, 'Ltr', 'litre')).toBe(5);
    expect(convertUnit(1, 'kg', 'litre')).toBeNull();
  });
});

import { pdfSafe } from '../../src/services/pdf';
describe('pdfSafe', () => {
  it('maps characters the standard PDF fonts cannot draw', () => {
    expect(pdfSafe('₹ 100 → ok • “x” – y')).toBe("Rs  100 -> ok - \"x\" - y");
    expect(pdfSafe('Kanpur × 2')).toBe('Kanpur × 2');
  });
});
