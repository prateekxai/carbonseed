import { AlignmentType, Document, Footer, Header, HeadingLevel, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType } from 'docx';
import { createPdf } from '../pdf';
import { DOCX_MIME, XLSX_MIME, periodLabel, r, runNote, workbook, ymd, type ReportData } from './data';

export interface GeneratedFile {
  name: string;
  mimeType: string;
  bytes: Uint8Array;
}

const DISCLAIMER =
  'Prepared by Carbonseed from data approved by the company. Supporting data for your buyer and verifier; not a verification or assurance statement.';

const flagLines = (d: ReportData) =>
  d.outputs.flags.map((f) => `${f.code}${f.category ? ` (${f.category})` : ''}${f.count ? ` x${f.count}` : ''}${f.detail ? ` — ${f.detail}` : ''}`);

const factorSourceText = (d: ReportData) =>
  d.factorVersions.map((f) => `${f.name} ${f.version}: ${f.value ?? 'n/a'} ${f.unit} (${f.sourceName}${f.isDemo ? ', DEMO' : ''})`).join('; ');

// ---------------- CBAM data pack: XLSX + PDF ----------------

export async function cbamPack(d: ReportData, start: Date, end: Date): Promise<GeneratedFile[]> {
  const site = d.company.sites[0];
  const kwh = d.outputs.totals.electricityKwh;
  const fieldValue = (field: string, p: ReportData['outputs']['byProduct'][number]): string | number | null => {
    switch (field) {
      case 'periodStart':
        return ymd(start);
      case 'periodEnd':
        return ymd(end);
      case 'companyName':
        return d.company.legalName ?? d.company.name;
      case 'siteName':
        return d.company.sites.length === 1 ? (site?.name ?? '') : `${d.company.sites.length} sites`;
      case 'siteAddress':
        return site?.address ?? d.company.city;
      case 'country':
        return 'IN';
      case 'cnCode':
        return p.cnCode;
      case 'productName':
        return p.name;
      case 'productionTonnes':
        return r(p.tonnes);
      case 'scope1Tco2e':
        return r(p.scope1, 4);
      case 'scope2Tco2e':
        return r(p.scope2, 4);
      case 'directPerTonne':
        return r(p.directPerTonne, 4);
      case 'indirectPerTonne':
        return r(p.indirectPerTonne, 4);
      case 'electricityMwh':
        return r(kwh / 1000, 3);
      case 'factorSources':
        return factorSourceText(d);
      case 'method':
        return 'Actual data: activity data x emission factor; allocated to goods by production weight per process';
      case 'flags':
        return flagLines(d).join('; ') || 'none';
      default:
        return null;
    }
  };
  const mapping = d.cbamMapping?.columns ?? [];
  const xlsx = workbook([
    {
      name: 'Summary',
      widths: [34, 80],
      rows: [
        ['CBAM data pack', d.company.name],
        ['Period', `${ymd(start)} to ${ymd(end)}`],
        ['Calculation', runNote(d)],
        ['Direct emissions (tCO2e)', r(d.outputs.totals.scope1, 4)],
        ['Indirect emissions (tCO2e)', r(d.outputs.totals.scope2, 4)],
        ['Electricity (kWh)', r(kwh, 0)],
        ['Production (t)', r(d.outputs.totals.productionTonnes)],
        ['Data quality flags', flagLines(d).join('; ') || 'none'],
        ['Mapping note', d.cbamMapping?.note ?? ''],
        ['Disclaimer', d.reportTemplates.cbam_pack?.disclaimer ?? DISCLAIMER],
      ],
    },
    { name: 'CBAM mapping', widths: mapping.map(() => 22), rows: [mapping.map((c) => c.header), ...d.outputs.byProduct.map((p) => mapping.map((c) => fieldValue(c.field, p)))] },
    {
      name: 'Per CN code',
      rows: [['CN code', 'Goods', 'Production (t)', 'Direct (tCO2e)', 'Indirect (tCO2e)', 'Total (tCO2e)', 'tCO2e per t'], ...d.outputs.byCn.map((c) => [c.cnCode, c.products.join(', '), r(c.tonnes), r(c.scope1, 4), r(c.scope2, 4), r(c.total, 4), r(c.perTonne, 4)])],
    },
    {
      name: 'Emissions by source',
      rows: [['Source', 'Scope', 'Quantity', 'Unit', 'tCO2e', 'Cost (INR)', 'Factor', 'Factor version'], ...d.outputs.byCategory.map((c) => [c.category, c.scope, r(c.quantity), c.unit, r(c.tco2e, 4), r(c.costInr, 0), c.factorKey, c.factorVersion])],
    },
    {
      name: 'Activity data',
      rows: [
        ['Activity ID', 'Type', 'Category', 'Quantity', 'Unit', 'Cost (INR)', 'Period start', 'Period end', 'Process', 'Product', 'Data quality', 'Document'],
        ...d.activities.map((a) => [a.id, a.kind, a.category, a.quantity, a.unit, a.costInr, ymd(a.periodStart), ymd(a.periodEnd), a.process, d.company.products.find((p) => p.id === a.productId)?.name ?? null, a.dataQuality, d.documents.find((x) => x.id === a.documentId)?.filename ?? null]),
      ],
    },
    {
      name: 'Emission factors',
      rows: [['Key', 'Name', 'Version', 'Value', 'Unit', 'Scope', 'Source', 'URL', 'Valid from', 'Demo'], ...d.factorVersions.map((f) => [f.key, f.name, f.version, f.value, f.unit, f.scope, f.sourceName, f.sourceUrl, f.validFrom, f.isDemo ? 'yes' : 'no'])],
    },
  ]);

  const pdf = await createPdf('CBAM data pack', periodLabel(d.company, start, end));
  pdf.text(runNote(d), { size: 8, color: [0.4, 0.4, 0.4] });
  pdf.gap(6);
  pdf.text('Totals', { bold: true, size: 12 });
  pdf.table(
    ['Direct (tCO2e)', 'Indirect (tCO2e)', 'Total (tCO2e)', 'Electricity (kWh)', 'Production (t)'],
    [[r(d.outputs.totals.scope1, 3), r(d.outputs.totals.scope2, 3), r(d.outputs.totals.total, 3), r(kwh, 0), r(d.outputs.totals.productionTonnes, 2)]],
    [100, 100, 100, 100, 99],
  );
  pdf.text('Specific embedded emissions by good', { bold: true, size: 12 });
  pdf.table(
    ['Good', 'CN code', 'Tonnes', 'Direct t/t', 'Indirect t/t', 'Total t/t'],
    d.outputs.byProduct.map((p) => [p.name, p.cnCode, r(p.tonnes, 2), r(p.directPerTonne, 4), r(p.indirectPerTonne, 4), r(p.perTonne, 4)]),
    [150, 70, 70, 70, 70, 69],
  );
  pdf.text('Emission factors used', { bold: true, size: 12 });
  pdf.table(['Factor', 'Version', 'Value', 'Source'], d.factorVersions.map((f) => [f.name, f.version, `${f.value} ${f.unit}`, f.sourceName]), [130, 70, 100, 199]);
  if (d.outputs.flags.length) {
    pdf.text('Data quality flags', { bold: true, size: 12 });
    for (const l of flagLines(d)) pdf.text(`• ${l}`, { size: 9 });
  }
  pdf.gap(10);
  pdf.text(d.reportTemplates.cbam_pack?.disclaimer ?? DISCLAIMER, { size: 8, color: [0.4, 0.4, 0.4] });
  const slug = `${ymd(start)}_${ymd(end)}`;
  return [
    { name: `cbam-data-pack_${slug}.xlsx`, mimeType: XLSX_MIME, bytes: xlsx },
    { name: `cbam-data-pack_${slug}.pdf`, mimeType: 'application/pdf', bytes: await pdf.finish(d.run?.status === 'locked' ? undefined : 'NOT LOCKED') },
  ];
}

// ---------------- Monitoring plan draft: DOCX + watermarked PDF ----------------

export async function monitoringPlan(d: ReportData, start: Date, end: Date): Promise<GeneratedFile[]> {
  const tpl = d.reportTemplates.monitoring_plan ?? {};
  const watermark = tpl.watermark ?? 'Draft for verifier review';
  const sources = d.outputs.byCategory.map((c) => {
    const srcs = [...new Set(d.activities.filter((a) => a.category === c.category).map((a) => a.kind))];
    return { category: c.category, scope: c.scope, quantity: c.quantity, unit: c.unit, how: srcs.join(', '), factor: `${c.factorKey ?? 'missing'} ${c.factorVersion ?? ''}`.trim() };
  });
  const sections: { title: string; paras: string[]; table?: { head: string[]; rows: (string | number | null)[][] } }[] = [
    {
      title: '1. Installation and boundaries',
      paras: [`Operator: ${d.company.legalName ?? d.company.name}, ${d.company.city}, ${d.company.state}, India.`, `Monitoring period covered by this draft: ${ymd(start)} to ${ymd(end)}.`],
      table: { head: ['Site', 'Address', 'DISCOM', 'Consumer no.', 'Contract demand (kVA)'], rows: d.company.sites.map((s) => [s.name, s.address ?? '', s.discom ?? '', s.consumerNumber ?? '', s.contractDemandKva ?? '']) },
    },
    { title: '2. Goods produced and production processes', paras: ['Goods and CN codes as recorded in Carbonseed settings.'], table: { head: ['Good', 'CN code', 'HSN', 'Main product'], rows: d.company.products.map((p) => [p.name, p.cnCode, p.hsnCode ?? '', p.isMain ? 'yes' : '']) } },
    {
      title: '3. Source streams and activity data',
      paras: ['Activity data come from electricity bills, fuel invoices, Tally exports, meter CSV exports and manual entries with evidence. Every value is approved by a named person before use; edits require a reason and are stored separately from the original extraction.'],
      table: { head: ['Source stream', 'Scope', 'Quantity in period', 'Unit', 'Data type', 'Factor'], rows: sources.map((s) => [s.category, s.scope, r(s.quantity, 2), s.unit, s.how, s.factor]) },
    },
    {
      title: '4. Emission factors and their sources',
      paras: ['Factors are versioned with source, URL and validity. Placeholders without a value are never used in calculations.'],
      table: { head: ['Factor', 'Version', 'Value', 'Source'], rows: d.factorVersions.map((f) => [f.name, f.version, `${f.value} ${f.unit}`, `${f.sourceName}${f.sourceUrl ? ` (${f.sourceUrl})` : ''}`]) },
    },
    {
      title: '5. Attribution of emissions to goods',
      paras: [
        'Emissions = activity data × emission factor. Direct emissions (fuel combustion) are Scope 1; indirect emissions (purchased electricity) are Scope 2.',
        'Emissions of each production process are attributed to the goods produced in that process in proportion to production weight. Site-wide consumption is attributed by total production weight.',
      ],
    },
    {
      title: '6. Data flow, controls and record keeping',
      paras: [
        'Upload → automated extraction → human review (approve, edit with reason, reject) → calculation run (inputs, factor versions and outputs hashed with SHA-256) → review → lock. A period cannot be locked while reviews are open; locked periods cannot be edited.',
        'Every action is written to an append-only audit log in which each entry includes the hash of the previous one; the database rejects updates and deletes.',
        runNote(d),
      ],
    },
    { title: '7. Roles and responsibilities', paras: [], table: { head: ['Name', 'Email', 'Role'], rows: d.company.memberships.map((m) => [m.user.name, m.user.email, m.role]) } },
  ];

  const cell = (text: string | number | null, bold = false) =>
    new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: text === null ? '' : String(text), bold, size: 18 })] })] });
  const doc = new Document({
    creator: 'Carbonseed',
    title: `Monitoring plan — ${watermark}`,
    sections: [
      {
        headers: { default: new Header({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: watermark.toUpperCase(), bold: true, color: 'C0392B', size: 24 })] })] }) },
        footers: { default: new Footer({ children: [new Paragraph({ children: [new TextRun({ text: `${watermark} · Carbonseed · ${d.company.name}`, size: 16, color: '777777' })] })] }) },
        children: [
          new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun(`${tpl.title ?? 'Monitoring plan'} — ${d.company.name}`)] }),
          new Paragraph({ children: [new TextRun({ text: watermark, bold: true, color: 'C0392B' })] }),
          new Paragraph({ children: [new TextRun({ text: `Period: ${ymd(start)} to ${ymd(end)}. ${DISCLAIMER}`, size: 18, color: '555555' })] }),
          ...sections.flatMap((s) => [
            new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun(s.title)] }),
            ...s.paras.map((p) => new Paragraph({ children: [new TextRun({ text: p, size: 20 })] })),
            ...(s.table && s.table.rows.length
              ? [
                  new Table({
                    width: { size: 100, type: WidthType.PERCENTAGE },
                    rows: [new TableRow({ children: s.table.head.map((h) => cell(h, true)) }), ...s.table.rows.map((row) => new TableRow({ children: row.map((c) => cell(c)) }))],
                  }),
                ]
              : []),
          ]),
        ],
      },
    ],
  });
  const docx = new Uint8Array(await Packer.toArrayBuffer(doc));

  const pdf = await createPdf(`${tpl.title ?? 'Monitoring plan'} — ${d.company.name}`, `${watermark} · ${ymd(start)} to ${ymd(end)}`);
  for (const s of sections) {
    pdf.gap(4);
    pdf.text(s.title, { bold: true, size: 12 });
    for (const p of s.paras) pdf.text(p, { size: 9 });
    if (s.table && s.table.rows.length) {
      const w = Math.floor(499 / s.table.head.length);
      pdf.table(s.table.head, s.table.rows, s.table.head.map(() => w));
    }
  }
  const slug = `${ymd(start)}_${ymd(end)}`;
  return [
    { name: `monitoring-plan-DRAFT_${slug}.docx`, mimeType: DOCX_MIME, bytes: docx },
    { name: `monitoring-plan-DRAFT_${slug}.pdf`, mimeType: 'application/pdf', bytes: await pdf.finish(watermark) },
  ];
}

// ---------------- BRSR supplier sheet: XLSX ----------------

export async function brsrSupplier(d: ReportData, start: Date, end: Date): Promise<GeneratedFile[]> {
  const kwh = d.outputs.totals.electricityKwh;
  const fuels = d.outputs.byCategory.filter((c) => c.category !== 'grid_electricity');
  const main = d.outputs.byProduct.find((p) => p.isMain) ?? d.outputs.byProduct[0];
  const xlsx = workbook([
    {
      name: 'Supplier sheet',
      widths: [52, 20, 14, 70],
      rows: [
        ['BRSR value-chain supplier sheet', d.company.name, '', ''],
        ['Reporting period', `${ymd(start)} to ${ymd(end)}`, '', ''],
        ['Indicator', 'Value', 'Unit', 'Basis / source'],
        ['Total electricity consumption', r(kwh, 0), 'kWh', 'Approved electricity bills and meter data'],
        ['Total electricity consumption', r(kwh * 0.0036, 2), 'GJ', '1 kWh = 0.0036 GJ'],
        ...fuels.map((f) => [`Fuel consumption — ${f.category}`, r(f.quantity, 2), f.unit, 'Approved invoices / Tally vouchers (energy in GJ needs calorific values from the supplier)']),
        ['Scope 1 emissions', r(d.outputs.totals.scope1, 3), 'tCO2e', factorSourceText(d)],
        ['Scope 2 emissions', r(d.outputs.totals.scope2, 3), 'tCO2e', 'Location-based, grid emission factor as listed'],
        ['Total production', r(d.outputs.totals.productionTonnes, 2), 't', 'Production register entries with evidence'],
        ['Emission intensity (Scope 1+2) — main product', r(main?.perTonne ?? null, 4), 'tCO2e/t', main ? `${main.name} (CN ${main.cnCode})` : 'No production data'],
        ['Energy cost', r(d.outputs.totals.energyCostInr, 0), 'INR', 'Bills and invoices, incl. taxes where shown'],
        ['Data quality flags', flagLines(d).join('; ') || 'none', '', ''],
        ['Calculation', runNote(d), '', ''],
        ['Note', d.reportTemplates.brsr_supplier?.disclaimer ?? DISCLAIMER, '', ''],
      ],
    },
    { name: 'Monthly', rows: [['Month', 'kWh', 'Scope 1 (tCO2e)', 'Scope 2 (tCO2e)', 'Energy cost (INR)', 'Production (t)'], ...d.outputs.byMonth.map((m) => [m.month, r(m.kwh, 0), r(m.scope1, 3), r(m.scope2, 3), r(m.costInr, 0), r(m.tonnes, 2)])] },
  ]);
  return [{ name: `brsr-supplier-sheet_${ymd(start)}_${ymd(end)}.xlsx`, mimeType: XLSX_MIME, bytes: xlsx }];
}

// ---------------- Monthly energy report: PDF ----------------

export async function monthlyEnergy(d: ReportData, start: Date, end: Date, insights: { month: string; code: string; params: Record<string, string | number> }[]): Promise<GeneratedFile[]> {
  const pdf = await createPdf('Monthly energy report', periodLabel(d.company, start, end));
  pdf.text(runNote(d), { size: 8, color: [0.4, 0.4, 0.4] });
  pdf.gap(4);
  pdf.text('Energy by month', { bold: true, size: 12 });
  pdf.table(
    ['Month', 'kWh', 'Energy cost (Rs)', 'Production (t)', 'Rs per t', 'kWh per t'],
    d.outputs.byMonth.map((m) => [m.month, r(m.kwh, 0), r(m.costInr, 0), r(m.tonnes, 1), m.tonnes ? r(m.costInr / m.tonnes, 0) : null, m.tonnes ? r(m.kwh / m.tonnes, 1) : null]),
    [70, 80, 100, 80, 80, 89],
  );
  pdf.text('Fuel and electricity by source', { bold: true, size: 12 });
  pdf.table(['Source', 'Quantity', 'Unit', 'Cost (Rs)', 'tCO2e'], d.outputs.byCategory.map((c) => [c.category, r(c.quantity, 1), c.unit, r(c.costInr, 0), r(c.tco2e, 3)]), [140, 90, 60, 110, 99]);
  pdf.text('What we noticed', { bold: true, size: 12 });
  if (!insights.length) pdf.text('Nothing unusual in this period.', { size: 9 });
  for (const i of insights) pdf.text(`• ${i.month}: ${insightText(i.code, i.params)}`, { size: 9 });
  return [{ name: `monthly-energy-report_${ymd(start)}_${ymd(end)}.pdf`, mimeType: 'application/pdf', bytes: await pdf.finish() }];
}

export function insightText(code: string, p: Record<string, string | number>): string {
  switch (code) {
    case 'pf_low':
      return `Power factor ${p.pf} was below the ${p.threshold} threshold; a PF surcharge may apply.`;
    case 'demand_exceeded':
      return `Maximum demand ${p.md} kVA exceeded contract demand ${p.cd} kVA by ${p.over} kVA.`;
    case 'demand_underused':
      return `Maximum demand stayed below ${p.pct}% of the ${p.cd} kVA contract demand for ${p.months} months (peak ${p.peak} kVA).`;
    case 'tariff_change':
      return `Effective energy rate moved from Rs ${p.from} to Rs ${p.to} per kWh (${p.change}%).`;
    case 'fuel_price_change':
      return `${p.category} price moved from Rs ${p.from} to Rs ${p.to} per ${p.unit} (${p.change}%).`;
    default:
      return code;
  }
}
