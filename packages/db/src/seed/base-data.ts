/**
 * Base reference data seeded into every environment.
 *
 * EMISSION FACTORS ARE PLACEHOLDERS ONLY. No numeric values are seeded: each entry names the
 * authoritative source and must be filled in by a Carbonseed admin from that source before use.
 * The calculation engine flags any activity whose factor has no value.
 */

export interface FactorSeed {
  key: string;
  name: string;
  category: 'electricity' | 'fuel' | 'cbam_default';
  scope: 0 | 1 | 2;
  unit: string;
  activityUnit: string;
  sourceName: string;
  sourceUrl: string | null;
  notes: string;
}

const CEA = {
  sourceName: 'CEA CO2 Baseline Database for the Indian Power Sector',
  sourceUrl: 'https://cea.nic.in/cdm-co2-baseline-database/?lang=en',
};
const IPCC = {
  sourceName: 'IPCC 2006 Guidelines for National Greenhouse Gas Inventories, Vol. 2 (Energy)',
  sourceUrl: 'https://www.ipcc-nggip.iges.or.jp/public/2006gl/vol2.html',
};
const CBAM = {
  sourceName: 'European Commission — CBAM default values',
  sourceUrl: 'https://taxation-customs.ec.europa.eu/carbon-border-adjustment-mechanism_en',
};

const ipccNote = (fuel: string, unit: string) =>
  `PLACEHOLDER — no value seeded. Derive kgCO2e per ${unit} of ${fuel} from the IPCC 2006 default emission factor ` +
  `(kg/TJ) and the net calorific value (prefer the supplier's test certificate), then record the version and validity dates.`;

export const FACTOR_PLACEHOLDERS: FactorSeed[] = [
  {
    key: 'grid_electricity',
    name: 'Grid electricity — India (weighted average)',
    category: 'electricity',
    scope: 2,
    unit: 'kgCO2e/kWh',
    activityUnit: 'kWh',
    ...CEA,
    notes:
      'PLACEHOLDER — no value seeded. Enter the weighted-average emission factor from the latest CEA CO2 Baseline ' +
      'Database version (tCO2/MWh equals kgCO2/kWh) and set the version and validity dates.',
  },
  { key: 'diesel', name: 'Diesel (HSD)', category: 'fuel', scope: 1, unit: 'kgCO2e/litre', activityUnit: 'litre', ...IPCC, notes: ipccNote('diesel', 'litre') },
  { key: 'coal', name: 'Coal (boiler / furnace)', category: 'fuel', scope: 1, unit: 'kgCO2e/kg', activityUnit: 'kg', ...IPCC, notes: ipccNote('coal', 'kg') + ' Indian coal calorific value varies widely — use the coal test report.' },
  { key: 'lpg', name: 'LPG', category: 'fuel', scope: 1, unit: 'kgCO2e/kg', activityUnit: 'kg', ...IPCC, notes: ipccNote('LPG', 'kg') },
  { key: 'png', name: 'Piped natural gas (PNG)', category: 'fuel', scope: 1, unit: 'kgCO2e/scm', activityUnit: 'scm', ...IPCC, notes: ipccNote('natural gas', 'standard cubic metre') },
  { key: 'furnace_oil', name: 'Furnace oil', category: 'fuel', scope: 1, unit: 'kgCO2e/litre', activityUnit: 'litre', ...IPCC, notes: ipccNote('furnace oil', 'litre') },
  { key: 'petrol', name: 'Petrol', category: 'fuel', scope: 1, unit: 'kgCO2e/litre', activityUnit: 'litre', ...IPCC, notes: ipccNote('petrol', 'litre') },
  {
    key: 'biomass',
    name: 'Biomass (husk, wood)',
    category: 'fuel',
    scope: 1,
    unit: 'kgCO2e/kg',
    activityUnit: 'kg',
    ...IPCC,
    notes: 'PLACEHOLDER — no value seeded. Biogenic CO2 is reported separately; enter CH4/N2O (as CO2e) per kg from IPCC 2006.',
  },
  {
    key: 'cbam_default_731815',
    name: 'EU CBAM default value — screws and bolts (HS 7318 15)',
    category: 'cbam_default',
    scope: 0,
    unit: 'tCO2e/t',
    activityUnit: 't',
    ...CBAM,
    notes: 'PLACEHOLDER — no value seeded. Enter the published EU default (direct + indirect) for the exact 8-digit CN code and period.',
  },
  {
    key: 'cbam_default_721720',
    name: 'EU CBAM default value — zinc-coated iron/steel wire (HS 7217 20)',
    category: 'cbam_default',
    scope: 0,
    unit: 'tCO2e/t',
    activityUnit: 't',
    ...CBAM,
    notes: 'PLACEHOLDER — no value seeded. Enter the published EU default (direct + indirect) for the exact 8-digit CN code and period.',
  },
];

export const PLACEHOLDER_VERSION = 'placeholder';
export const PLACEHOLDER_VALID_FROM = new Date('2020-01-01T00:00:00Z');

// ---------- templates ----------

export const CBAM_COLUMN_MAPPING = {
  note:
    'Simplified mapping from Carbonseed fields to the EU CBAM communication template for installations. ' +
    'Check against the latest official template before sharing with your EU importer.',
  columns: [
    { header: 'Reporting period start', field: 'periodStart' },
    { header: 'Reporting period end', field: 'periodEnd' },
    { header: 'Operator name', field: 'companyName' },
    { header: 'Installation name', field: 'siteName' },
    { header: 'Installation address', field: 'siteAddress' },
    { header: 'Country', field: 'country' },
    { header: 'CN code', field: 'cnCode' },
    { header: 'Goods description', field: 'productName' },
    { header: 'Production quantity (t)', field: 'productionTonnes' },
    { header: 'Direct emissions allocated (tCO2e)', field: 'scope1Tco2e' },
    { header: 'Indirect emissions allocated (tCO2e)', field: 'scope2Tco2e' },
    { header: 'Specific direct embedded emissions (tCO2e/t)', field: 'directPerTonne' },
    { header: 'Specific indirect embedded emissions (tCO2e/t)', field: 'indirectPerTonne' },
    { header: 'Electricity consumed (MWh)', field: 'electricityMwh' },
    { header: 'Emission factor sources', field: 'factorSources' },
    { header: 'Determination method', field: 'method' },
    { header: 'Data quality flags', field: 'flags' },
  ],
};

export const TALLY_LEDGER_PRESET = {
  note:
    'Ledger and stock-item names are matched case-insensitively against these words. Works with XML exports from ' +
    'Tally Prime and Tally.ERP 9 (Day Book / vouchers) and with Excel Day Book exports.',
  voucherTypes: ['Purchase', 'Journal', 'Payment'],
  rules: [
    { match: ['electricity', 'power bill', 'bijli', 'uppcl', 'kesco', 'mvvnl', 'pvvnl', 'dvvnl', 'puvvnl'], category: 'grid_electricity', unit: 'kWh' },
    { match: ['diesel', 'hsd'], category: 'diesel', unit: 'litre' },
    { match: ['coal', 'koyla'], category: 'coal', unit: 'kg' },
    { match: ['lpg'], category: 'lpg', unit: 'kg' },
    { match: ['png', 'natural gas', 'piped gas'], category: 'png', unit: 'scm' },
    { match: ['furnace oil'], category: 'furnace_oil', unit: 'litre' },
    { match: ['petrol'], category: 'petrol', unit: 'litre' },
    { match: ['biomass', 'husk', 'firewood'], category: 'biomass', unit: 'kg' },
  ],
};

export const HSN_CN_OVERRIDES = {
  rule:
    'Default: the first 6 digits of the CN code equal the first 6 digits of the HSN code. Add an override with the ' +
    'confirmed 8-digit CN code once your customs broker or EU importer confirms it.',
  overrides: [
    { hsn: '731815', cn6: '731815', cn8: null, description: 'Other screws and bolts', status: 'confirm_8_digit_cn' },
    { hsn: '731816', cn6: '731816', cn8: null, description: 'Nuts', status: 'confirm_8_digit_cn' },
    { hsn: '721710', cn6: '721710', cn8: null, description: 'Wire of iron or non-alloy steel, not plated or coated', status: 'confirm_8_digit_cn' },
    { hsn: '721720', cn6: '721720', cn8: null, description: 'Wire of iron or non-alloy steel, zinc plated or coated', status: 'confirm_8_digit_cn' },
  ],
};

export const REPORT_TEMPLATES = {
  cbam_pack: {
    title: 'CBAM data pack',
    disclaimer:
      'Prepared from data approved by the company. This is supporting data for your EU importer and verifier; it is not a verification statement.',
  },
  monitoring_plan: {
    title: 'Monitoring plan',
    watermark: 'Draft for verifier review',
    sections: [
      'Installation and boundaries',
      'Goods produced (CN codes) and production processes',
      'Source streams and activity data',
      'Emission factors and their sources',
      'Attribution of emissions to goods',
      'Data flow, controls and record keeping',
      'Roles and responsibilities',
    ],
  },
  brsr_supplier: {
    title: 'BRSR value-chain supplier sheet',
    disclaimer: 'Energy and emissions data for your customer’s BRSR value-chain disclosure. Assurance is performed by your customer’s assurance provider.',
  },
  monthly_energy: { title: 'Monthly energy report' },
  verification_pack: {
    title: 'Verification pack',
    readme:
      'This pack contains approved activity data, evidence files, calculation runs, the audit log and a SHA-256 manifest. ' +
      'Recompute any file hash and compare it with manifest.json to check integrity.',
  },
};

export const TEMPLATE_SEEDS = [
  { kind: 'cbam_column_mapping', key: 'default', name: 'CBAM communication — installation (simplified)', data: CBAM_COLUMN_MAPPING },
  { kind: 'tally_ledger_preset', key: 'default', name: 'Tally ledger presets — energy and fuel', data: TALLY_LEDGER_PRESET },
  { kind: 'hsn_cn_override', key: 'default', name: 'HSN to CN overrides', data: HSN_CN_OVERRIDES },
  { kind: 'report_template', key: 'default', name: 'Report templates', data: REPORT_TEMPLATES },
] as const;
