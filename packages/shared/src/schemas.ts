import { z } from 'zod';
import {
  ACTIVITY_KINDS,
  CITIES,
  COMPANY_STATUSES,
  COMPLIANCE_KINDS,
  DATA_QUALITY,
  LEAD_STATUSES,
  PASSWORD_MAX,
  PASSWORD_MIN,
  PILOT_NEEDS,
  REPORT_TYPES,
  SECTORS,
} from './constants';
import { COMPANY_ROLES, GUEST_ROLES } from './roles';

// ---------- primitives ----------

export const emailSchema = z.string().trim().toLowerCase().pipe(z.email('invalid_email').max(254));
export const passwordSchema = z
  .string()
  .min(PASSWORD_MIN, 'password_too_short')
  .max(PASSWORD_MAX, 'password_too_long');
export const nameSchema = z.string().trim().min(2, 'too_short').max(120);
/** Indian phone numbers: optional +91 / 0 prefix, 10 digits starting 6-9. Spaces and dashes allowed. */
export const phoneSchema = z
  .string()
  .trim()
  .transform((v) => v.replace(/[\s-]/g, ''))
  .pipe(z.string().regex(/^(\+91|0)?[6-9]\d{9}$/, 'invalid_phone'));
export const dateStr = z.iso.date();
export const idSchema = z.string().min(1).max(64);
/** CN codes: 4 to 8 digits (CBAM goods are declared at 8 digits). Spaces are stripped. */
export const cnCodeSchema = z
  .string()
  .trim()
  .transform((v) => v.replace(/\s/g, ''))
  .pipe(z.string().regex(/^\d{4,8}$/, 'invalid_cn'));

const optionalText = (max = 500) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v ? v : undefined));

// ---------- auth ----------

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'required').max(PASSWORD_MAX, 'password_too_long'),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const signupSchema = z.object({
  name: nameSchema,
  email: emailSchema,
  password: passwordSchema,
  companyName: z.string().trim().min(2, 'too_short').max(160),
  city: z.string().trim().min(2).max(80),
  sector: z.enum(SECTORS),
  phone: phoneSchema.optional().or(z.literal('').transform(() => undefined)),
});
export type SignupInput = z.infer<typeof signupSchema>;

export const passwordChangeSchema = z.object({
  currentPassword: z.string().min(1).max(PASSWORD_MAX),
  newPassword: passwordSchema,
});

export const resetPasswordSchema = z.object({ password: passwordSchema });

export const inviteAcceptSchema = z.object({
  name: nameSchema.optional(),
  email: emailSchema.optional(),
  password: passwordSchema.optional(),
});

// ---------- leads (/pilot) ----------

export const leadSchema = z.object({
  name: nameSchema,
  company: z.string().trim().min(2, 'too_short').max(160),
  city: z.string().trim().min(2, 'too_short').max(80),
  sector: z.enum(SECTORS),
  phone: phoneSchema,
  email: emailSchema,
  whatsappOptIn: z.boolean().default(false),
  needs: z.array(z.enum(PILOT_NEEDS)).min(1, 'pick_one'),
  message: optionalText(1000),
  /** honeypot — must stay empty */
  website: z.string().max(0).optional(),
});
export type LeadInput = z.input<typeof leadSchema>;

export const leadUpdateSchema = z.object({ status: z.enum(LEAD_STATUSES) });
export const leadNoteSchema = z.object({ body: z.string().trim().min(1).max(4000) });
export const leadConvertSchema = z.object({
  status: z.enum(['lead', 'pilot', 'active']).default('pilot'),
  pilotEndDate: dateStr.optional(),
  ownerEmail: emailSchema.optional(),
});

// ---------- companies ----------

export const companySettingsSchema = z.object({
  tariffName: optionalText(120),
  pfThreshold: z.number().min(0.5).max(1).default(0.9),
  productionUnit: z.literal('t').default('t'),
  demandUtilisationLow: z.number().min(0.1).max(1).default(0.75),
  priceChangeThreshold: z.number().min(0.01).max(1).default(0.05),
});
export type CompanySettings = z.infer<typeof companySettingsSchema>;

export const adminCompanySchema = z.object({
  name: z.string().trim().min(2).max(160),
  legalName: optionalText(200),
  gstin: optionalText(15),
  city: z.string().trim().min(2).max(80),
  sector: z.enum(SECTORS),
  status: z.enum(COMPANY_STATUSES).default('lead'),
  plan: z.string().trim().min(1).max(40).default('pilot'),
  pilotEndDate: dateStr.nullable().optional(),
  contactEmail: emailSchema.optional().or(z.literal('').transform(() => undefined)),
  contactPhone: optionalText(20),
});
export const adminCompanyUpdateSchema = adminCompanySchema.partial();

export const siteSchema = z.object({
  name: z.string().trim().min(2).max(120),
  address: optionalText(300),
  city: optionalText(80),
  discom: optionalText(40),
  consumerNumber: optionalText(40),
  tariffCategory: optionalText(40),
  contractDemandKva: z.number().positive().max(1_000_000).nullable().optional(),
});

export const productSchema = z.object({
  name: z.string().trim().min(2).max(160),
  cnCode: cnCodeSchema,
  hsnCode: optionalText(10),
  isMain: z.boolean().default(false),
});

// ---------- team / invites ----------

export const inviteCreateSchema = z
  .object({
    role: z.enum(COMPANY_ROLES),
    email: emailSchema.optional().or(z.literal('').transform(() => undefined)),
    siteId: idSchema.optional(),
    periodStart: dateStr.optional(),
    periodEnd: dateStr.optional(),
    accessDays: z.number().int().min(1).max(90).optional(),
  })
  .superRefine((v, ctx) => {
    if ((GUEST_ROLES as readonly string[]).includes(v.role)) {
      if (!v.siteId) ctx.addIssue({ code: 'custom', path: ['siteId'], message: 'required' });
      if (!v.periodStart) ctx.addIssue({ code: 'custom', path: ['periodStart'], message: 'required' });
      if (!v.periodEnd) ctx.addIssue({ code: 'custom', path: ['periodEnd'], message: 'required' });
      if (!v.accessDays) ctx.addIssue({ code: 'custom', path: ['accessDays'], message: 'required' });
      if (v.periodStart && v.periodEnd && v.periodStart > v.periodEnd)
        ctx.addIssue({ code: 'custom', path: ['periodEnd'], message: 'period_order' });
    }
  });
export type InviteCreateInput = z.infer<typeof inviteCreateSchema>;

// ---------- data in ----------

export const manualEntrySchema = z
  .object({
    kind: z.enum(ACTIVITY_KINDS),
    category: z.string().trim().min(1).max(60),
    quantity: z.number().positive().max(1e12),
    unit: z.string().trim().min(1).max(20),
    costInr: z.number().min(0).max(1e12).optional(),
    periodStart: dateStr,
    periodEnd: dateStr,
    siteId: idSchema.optional(),
    process: optionalText(80),
    productId: idSchema.optional(),
    dataQuality: z.enum(DATA_QUALITY).default('actual'),
    evidenceDocumentId: idSchema,
    note: optionalText(500),
  })
  .superRefine((v, ctx) => {
    if (v.periodStart > v.periodEnd) ctx.addIssue({ code: 'custom', path: ['periodEnd'], message: 'period_order' });
    if (v.kind === 'production' && !v.productId)
      ctx.addIssue({ code: 'custom', path: ['productId'], message: 'required' });
  });
export type ManualEntryInput = z.infer<typeof manualEntrySchema>;

export const fieldEditSchema = z.object({
  field: z.string().min(1).max(60),
  value: z.union([z.string().max(200), z.number(), z.null()]),
  reason: z.string().trim().min(3, 'reason_required').max(500),
});
export const extractionApproveSchema = z.object({
  edits: z.array(fieldEditSchema).max(50).default([]),
  siteId: idSchema.optional(),
});
export const extractionRejectSchema = z.object({ reason: z.string().trim().min(3, 'reason_required').max(500) });

export const activityCorrectionSchema = z.object({
  quantity: z.number().positive().optional(),
  costInr: z.number().min(0).optional(),
  periodStart: dateStr.optional(),
  periodEnd: dateStr.optional(),
  reason: z.string().trim().min(3, 'reason_required').max(500),
});

// ---------- calculation ----------

export const factorSchema = z.object({
  key: z.string().trim().min(2).max(60),
  name: z.string().trim().min(2).max(160),
  category: z.enum(['electricity', 'fuel', 'cbam_default']),
  /** 1 = direct, 2 = purchased electricity, 0 = product-level CBAM default (embedded emissions per tonne) */
  scope: z.union([z.literal(0), z.literal(1), z.literal(2)]),
  value: z.number().positive().nullable(),
  unit: z.string().trim().min(1).max(40),
  activityUnit: z.string().trim().min(1).max(20),
  sourceName: z.string().trim().min(2).max(200),
  sourceUrl: z.url().optional().or(z.literal('').transform(() => undefined)),
  version: z.string().trim().min(1).max(40),
  validFrom: dateStr,
  validTo: dateStr.nullable().optional(),
  notes: optionalText(1000),
});
export type FactorInput = z.infer<typeof factorSchema>;

export const periodSchema = z
  .object({ periodStart: dateStr, periodEnd: dateStr, siteId: idSchema.optional() })
  .refine((v) => v.periodStart <= v.periodEnd, { message: 'period_order', path: ['periodEnd'] });

export const reportRequestSchema = z.object({
  type: z.enum(REPORT_TYPES),
  periodStart: dateStr,
  periodEnd: dateStr,
  calculationRunId: idSchema.optional(),
});

// ---------- compliance ----------

export const complianceSchema = z.object({
  kind: z.enum(COMPLIANCE_KINDS),
  title: z.string().trim().min(2).max(200),
  siteId: idSchema.optional(),
  referenceNo: optionalText(80),
  issuedAt: dateStr.optional(),
  validUntil: dateStr.optional(),
  documentId: idSchema.optional(),
  notes: optionalText(2000),
});

// ---------- admin ----------

export const templateUpdateSchema = z.object({
  name: z.string().trim().min(2).max(160).optional(),
  data: z.unknown(),
  isActive: z.boolean().optional(),
});

export const cityOptions = CITIES;
