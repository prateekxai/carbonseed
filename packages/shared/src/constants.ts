export const APP_NAME = 'Carbonseed';

export const SECTORS = [
  'steel_engineering',
  'fasteners',
  'wire',
  'castings',
  'metal_furniture',
  'leather_tannery',
  'supplier_listed',
  'other',
] as const;
export type Sector = (typeof SECTORS)[number];

export const CITIES = ['Kanpur', 'Lucknow', 'Other UP', 'Outside UP'] as const;

export const PILOT_NEEDS = ['energy', 'cbam', 'brsr', 'other'] as const;
export type PilotNeed = (typeof PILOT_NEEDS)[number];

export const COMPANY_STATUSES = ['pending', 'lead', 'pilot', 'active', 'paused', 'rejected'] as const;
export type CompanyStatus = (typeof COMPANY_STATUSES)[number];

export const LEAD_STATUSES = ['new', 'contacted', 'qualified', 'converted', 'closed'] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

export const DOCUMENT_KINDS = [
  'electricity_bill',
  'fuel_invoice',
  'tally_export',
  'meter_csv',
  'evidence',
  'compliance',
  'other',
] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

export const ACTIVITY_KINDS = ['electricity', 'fuel', 'production', 'other'] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];

/** Fuel / energy categories used for activity data and emission-factor keys. */
export const ENERGY_CATEGORIES = {
  grid_electricity: { kind: 'electricity', scope: 2, unit: 'kWh' },
  diesel: { kind: 'fuel', scope: 1, unit: 'litre' },
  coal: { kind: 'fuel', scope: 1, unit: 'kg' },
  lpg: { kind: 'fuel', scope: 1, unit: 'kg' },
  png: { kind: 'fuel', scope: 1, unit: 'scm' },
  furnace_oil: { kind: 'fuel', scope: 1, unit: 'litre' },
  petrol: { kind: 'fuel', scope: 1, unit: 'litre' },
  biomass: { kind: 'fuel', scope: 1, unit: 'kg' },
} as const;
export type EnergyCategory = keyof typeof ENERGY_CATEGORIES;
export const ENERGY_CATEGORY_KEYS = Object.keys(ENERGY_CATEGORIES) as EnergyCategory[];
export const FUEL_CATEGORY_KEYS = ENERGY_CATEGORY_KEYS.filter((k) => ENERGY_CATEGORIES[k].kind === 'fuel');

export const DATA_QUALITY = ['actual', 'estimated', 'default_value'] as const;
export type DataQuality = (typeof DATA_QUALITY)[number];

export const REPORT_TYPES = [
  'cbam_pack',
  'monitoring_plan',
  'brsr_supplier',
  'monthly_energy',
  'verification_pack',
] as const;
export type ReportType = (typeof REPORT_TYPES)[number];

export const COMPLIANCE_KINDS = ['spcb_consent', 'etp_log', 'lab_report', 'other'] as const;
export type ComplianceKind = (typeof COMPLIANCE_KINDS)[number];

export const TEMPLATE_KINDS = ['cbam_column_mapping', 'tally_ledger_preset', 'hsn_cn_override', 'report_template'] as const;
export type TemplateKind = (typeof TEMPLATE_KINDS)[number];

export const JOB_TYPES = ['extraction', 'tally_import', 'meter_import', 'report', 'reminder'] as const;
export type JobType = (typeof JOB_TYPES)[number];

export const CALC_STATUSES = ['draft', 'reviewed', 'locked'] as const;
export type CalcStatus = (typeof CALC_STATUSES)[number];

// ---- uploads ----
export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024; // 15 MB
export const ALLOWED_UPLOAD_TYPES: Record<string, string[]> = {
  'application/pdf': ['.pdf'],
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/png': ['.png'],
  'image/webp': ['.webp'],
  'image/heic': ['.heic'],
  'text/csv': ['.csv'],
  'application/vnd.ms-excel': ['.xls', '.csv'],
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
  'application/xml': ['.xml'],
  'text/xml': ['.xml'],
};

// ---- auth ----
export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 128;
export const SESSION_TTL_DAYS = 14;
export const SESSION_COOKIE = 'cs_session';
export const INVITE_TTL_DAYS = 7;
export const RESET_TTL_HOURS = 24;
export const SIGNED_URL_TTL_SECONDS = 300;

export const DEFAULT_CONTACT_EMAIL = 'contact@carbonseed.io';
