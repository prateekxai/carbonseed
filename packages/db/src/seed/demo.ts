/**
 * DEMO_MODE seed: two fictional Kanpur companies with fake bills, invoices, Tally vouchers and production.
 * Every number here is made up for demonstration. Demo emission factors use the obviously-illustrative
 * value 1.0 and are only ever applied to demo companies (isDemo = true).
 */
import { extractionToActivities, hashPassword, sha256Hex, type DocType, type FieldMap } from '@carbonseed/shared';
import type { PrismaClient } from '../generated/node/client';
import { seedAudit } from './audit';

type Log = (m: string) => void;

const DEMO_MONTHS = ['2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10'];
/** The last month is left pending so the review queue has work in it. */
const PENDING_MONTH = '2026-10';

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const monthStart = (m: string) => `${m}-01`;
const monthEnd = (m: string) => {
  const [y, mo] = m.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10);
};
const addDays = (days: number) => new Date(Date.now() + days * 86_400_000);

interface UserSpec {
  email: string;
  name: string;
  role: 'owner' | 'compliance_officer' | 'operator' | 'viewer';
}

interface CompanySpec {
  name: string;
  legalName: string;
  city: string;
  sector: string;
  status: 'pilot' | 'active';
  pilotEndDays: number | null;
  site: { name: string; address: string; city: string; discom: string; consumerNumber: string; tariffCategory: string; contractDemandKva: number };
  products: { name: string; cnCode: string; hsnCode: string; isMain: boolean; baseTonnes: number; spread: number }[];
  users: UserSpec[];
  kwhBase: number;
  invoiceFuel: { category: string; unit: string; base: number; spread: number; rate: number; vendor: string };
  tallyFuel: { category: string; unit: string; base: number; spread: number; rate: number; ledger: string };
  lowPfMonth?: string;
  peakOverMonth?: string;
  tariffRiseFrom?: string;
  compliance: { kind: 'spcb_consent' | 'etp_log' | 'lab_report'; title: string; referenceNo?: string; validUntilDays?: number; issuedAt?: string }[];
  seed: number;
}

const COMPANIES: CompanySpec[] = [
  {
    name: 'Demo Fasteners',
    legalName: 'Demo Fasteners (demo data)',
    city: 'Kanpur',
    sector: 'fasteners',
    status: 'pilot',
    pilotEndDays: 10,
    site: {
      name: 'Panki Unit 1',
      address: 'Panki Industrial Area, Kanpur, Uttar Pradesh',
      city: 'Kanpur',
      discom: 'KESCo',
      consumerNumber: 'DEMO-PNK-0001',
      tariffCategory: 'HV-2',
      contractDemandKva: 500,
    },
    products: [
      { name: 'Hex bolts (demo)', cnCode: '731815', hsnCode: '731815', isMain: true, baseTonnes: 155, spread: 15 },
      { name: 'Hex nuts (demo)', cnCode: '731816', hsnCode: '731816', isMain: false, baseTonnes: 48, spread: 8 },
    ],
    users: [
      { email: 'owner@demo-fasteners.example', name: 'Demo Owner (Fasteners)', role: 'owner' },
      { email: 'compliance@demo-fasteners.example', name: 'Demo Compliance Officer', role: 'compliance_officer' },
      { email: 'operator@demo-fasteners.example', name: 'Demo Operator', role: 'operator' },
      { email: 'viewer@demo-fasteners.example', name: 'Demo Viewer', role: 'viewer' },
    ],
    kwhBase: 88_000,
    invoiceFuel: { category: 'diesel', unit: 'litre', base: 900, spread: 300, rate: 92, vendor: 'Demo Fuel Station, Panki' },
    tallyFuel: { category: 'lpg', unit: 'kg', base: 3_100, spread: 300, rate: 78, ledger: 'LPG Purchase (Heat Treatment)' },
    lowPfMonth: '2026-06',
    peakOverMonth: '2026-07',
    tariffRiseFrom: '2026-08',
    compliance: [
      { kind: 'spcb_consent', title: 'UPPCB Consent to Operate (demo)', referenceNo: 'DEMO-CTO-PNK-01', validUntilDays: 210, issuedAt: '2025-07-01' },
    ],
    seed: 1101,
  },
  {
    name: 'Demo Tannery',
    legalName: 'Demo Tannery (demo data)',
    city: 'Kanpur',
    sector: 'leather_tannery',
    status: 'active',
    pilotEndDays: null,
    site: {
      name: 'Jajmau Unit',
      address: 'Jajmau, Kanpur, Uttar Pradesh',
      city: 'Kanpur',
      discom: 'KESCo',
      consumerNumber: 'DEMO-JJM-0001',
      tariffCategory: 'HV-2',
      contractDemandKva: 250,
    },
    products: [{ name: 'Finished leather — bovine (demo)', cnCode: '4107', hsnCode: '4107', isMain: true, baseTonnes: 62, spread: 6 }],
    users: [{ email: 'owner@demo-tannery.example', name: 'Demo Owner (Tannery)', role: 'owner' }],
    kwhBase: 42_000,
    invoiceFuel: { category: 'coal', unit: 'kg', base: 21_000, spread: 2_500, rate: 11, vendor: 'Demo Coal Traders, Jajmau' },
    tallyFuel: { category: 'diesel', unit: 'litre', base: 550, spread: 150, rate: 92, ledger: 'Diesel for DG Set' },
    lowPfMonth: '2026-09',
    compliance: [
      { kind: 'spcb_consent', title: 'UPPCB Consent to Operate (demo)', referenceNo: 'DEMO-CTO-JJM-01', validUntilDays: 20, issuedAt: '2024-12-01' },
      { kind: 'etp_log', title: 'ETP daily log — October 2026 (demo)', issuedAt: '2026-10-31' },
      { kind: 'lab_report', title: 'Treated effluent lab report — September 2026 (demo)', referenceNo: 'DEMO-LAB-0926', issuedAt: '2026-09-28' },
    ],
    seed: 2202,
  },
];

const DEMO_FACTOR_KEYS: { key: string; name: string; category: string; scope: number; unit: string; activityUnit: string }[] = [
  { key: 'grid_electricity', name: 'Grid electricity — DEMO', category: 'electricity', scope: 2, unit: 'kgCO2e/kWh', activityUnit: 'kWh' },
  { key: 'diesel', name: 'Diesel — DEMO', category: 'fuel', scope: 1, unit: 'kgCO2e/litre', activityUnit: 'litre' },
  { key: 'coal', name: 'Coal — DEMO', category: 'fuel', scope: 1, unit: 'kgCO2e/kg', activityUnit: 'kg' },
  { key: 'lpg', name: 'LPG — DEMO', category: 'fuel', scope: 1, unit: 'kgCO2e/kg', activityUnit: 'kg' },
];

export async function runDemoSeed(prisma: PrismaClient, opts: { pepper?: string; demoPassword?: string; log: Log }) {
  const { log } = opts;
  let password = opts.demoPassword || process.env.DEMO_PASSWORD || '';
  let generated = false;
  if (!password) {
    const b = new Uint8Array(12);
    crypto.getRandomValues(b);
    password = `demo-${Buffer.from(b).toString('base64url')}`;
    generated = true;
  }
  const pw = await hashPassword(password, opts.pepper);
  const pwData = { passwordHash: pw.hash, passwordSalt: pw.salt, passwordAlgo: pw.algo, passwordIterations: pw.iterations };

  // demo factors — value 1.0 is deliberately illustrative, never a published number
  for (const f of DEMO_FACTOR_KEYS) {
    await prisma.emissionFactor.upsert({
      where: { key_version: { key: f.key, version: 'demo-1.0' } },
      update: {},
      create: {
        ...f,
        value: 1,
        sourceName: 'DEMO ONLY — illustrative value 1.0, not a published emission factor',
        sourceUrl: null,
        version: 'demo-1.0',
        validFrom: new Date('2020-01-01T00:00:00Z'),
        isPlaceholder: true,
        isDemo: true,
        notes: 'Used only for demo companies so the calculation can be shown end to end. Never applied to real companies.',
      },
    });
  }

  let anyCreated = false;
  const demoAdminEmail = 'demo-admin@carbonseed.example';
  if (!(await prisma.user.findUnique({ where: { email: demoAdminEmail } }))) {
    await prisma.user.create({ data: { email: demoAdminEmail, name: 'Demo Super Admin', platformRole: 'super_admin', ...pwData } });
    anyCreated = true;
    log(`  ✓ demo super_admin: ${demoAdminEmail}`);
  }

  for (const spec of COMPANIES) {
    const exists = await prisma.company.findFirst({ where: { name: spec.name, isDemo: true } });
    if (exists) {
      log(`  • ${spec.name} already seeded — skipped`);
      continue;
    }
    anyCreated = true;
    await seedCompany(prisma, spec, pwData);
    log(`  ✓ ${spec.name} (${spec.site.address})`);
  }

  if (anyCreated) {
    log(
      generated
        ? `  ! Demo users share a generated password (shown once): ${password}`
        : '  • Demo users use the password from DEMO_PASSWORD',
    );
  }
}

async function seedCompany(
  prisma: PrismaClient,
  spec: CompanySpec,
  pwData: { passwordHash: string; passwordSalt: string; passwordAlgo: string; passwordIterations: number },
) {
  const rnd = mulberry32(spec.seed);
  const jitter = (base: number, spread: number) => base + (rnd() * 2 - 1) * spread;

  const company = await prisma.company.create({
    data: {
      name: spec.name,
      legalName: spec.legalName,
      city: spec.city,
      sector: spec.sector,
      status: spec.status,
      plan: 'pilot',
      pilotEndDate: spec.pilotEndDays ? addDays(spec.pilotEndDays) : null,
      isDemo: true,
      approvedAt: new Date(),
      contactEmail: spec.users[0]!.email,
      settings: { pfThreshold: 0.9, productionUnit: 't', demandUtilisationLow: 0.75, priceChangeThreshold: 0.05, tariffName: 'HV-2 (demo)' },
      lastActivityAt: new Date(),
    },
  });
  const site = await prisma.site.create({ data: { companyId: company.id, ...spec.site } });
  const products = [];
  for (const p of spec.products) {
    products.push(await prisma.product.create({ data: { companyId: company.id, name: p.name, cnCode: p.cnCode, hsnCode: p.hsnCode, isMain: p.isMain } }));
  }

  const users: Record<string, string> = {};
  for (const u of spec.users) {
    const user =
      (await prisma.user.findUnique({ where: { email: u.email } })) ??
      (await prisma.user.create({ data: { email: u.email, name: u.name, ...pwData } }));
    await prisma.membership.create({ data: { userId: user.id, companyId: company.id, role: u.role } });
    users[u.role] = user.id;
  }
  const uploader = users.operator ?? users.owner!;
  const reviewer = users.compliance_officer ?? users.owner!;

  await seedAudit(prisma, {
    companyId: company.id,
    actorUserId: null,
    actorRole: 'system',
    action: 'demo.company_seeded',
    entityType: 'company',
    entityId: company.id,
    data: { name: spec.name, demo: true },
  });

  const tallyDoc = await createDoc(prisma, company.id, site.id, uploader, 'tally_export', `Tally-DayBook-FY2026-27-${spec.name.split(' ')[1]}.xml`, 'application/xml', null);

  for (const month of DEMO_MONTHS) {
    const pending = month === PENDING_MONTH;
    const ps = monthStart(month);
    const pe = monthEnd(month);
    const rateFactor = spec.tariffRiseFrom && month >= spec.tariffRiseFrom ? 1.08 : 1;

    // --- electricity bill ---
    const kwh = Math.round(jitter(spec.kwhBase, spec.kwhBase * 0.06));
    const pf = spec.lowPfMonth === month ? 0.86 : r2(0.92 + rnd() * 0.05);
    const cd = spec.site.contractDemandKva;
    const md = spec.peakOverMonth === month ? Math.round(cd * 1.04) : Math.round(cd * (0.7 + rnd() * 0.2));
    const energyCharges = Math.round(kwh * 7.1 * rateFactor);
    const fixedCharges = Math.round(Math.max(md, cd * 0.75) * 300);
    const otherCharges = Math.round(energyCharges * 0.05);
    const billFields: FieldMap = {
      consumerNumber: spec.site.consumerNumber,
      discom: spec.site.discom,
      tariffCategory: spec.site.tariffCategory,
      periodStart: ps,
      periodEnd: pe,
      unitsKwh: kwh,
      unitsKvah: Math.round(kwh / pf),
      maxDemandKva: md,
      contractDemandKva: cd,
      powerFactor: pf,
      energyCharges,
      fixedCharges,
      otherCharges,
      totalAmount: energyCharges + fixedCharges + otherCharges,
    };
    const billDoc = await createDoc(prisma, company.id, site.id, uploader, 'electricity_bill', `${spec.site.discom}-bill-${month}.pdf`, 'application/pdf', { ps, pe });
    await createExtraction(prisma, {
      companyId: company.id,
      siteId: site.id,
      documentId: billDoc.id,
      source: 'ai',
      docType: 'electricity_bill',
      fields: billFields,
      confidence: confidenceFor(billFields, rnd, pending ? ['maxDemandKva', 'powerFactor'] : []),
      pending,
      reviewer,
      uploader,
    });

    // --- fuel invoice (AI extracted) ---
    const fi = spec.invoiceFuel;
    const qty = Math.round(jitter(fi.base, fi.spread));
    const before = Math.round(qty * fi.rate * rateFactor);
    const gst = Math.round(before * 0.05);
    const invFields: FieldMap = {
      vendorName: fi.vendor,
      vendorGstin: null,
      invoiceNumber: `DEMO-INV-${month.replace('-', '')}-${spec.seed}`,
      invoiceDate: pe,
      fuelType: fi.category,
      quantity: qty,
      unit: fi.unit,
      rate: r2(fi.rate * rateFactor),
      amountBeforeTax: before,
      gstAmount: gst,
      totalAmount: before + gst,
      periodStart: ps,
      periodEnd: pe,
    };
    const invDoc = await createDoc(prisma, company.id, site.id, uploader, 'fuel_invoice', `${fi.category}-invoice-${month}.pdf`, 'application/pdf', { ps, pe });
    await createExtraction(prisma, {
      companyId: company.id,
      siteId: site.id,
      documentId: invDoc.id,
      source: 'ai',
      docType: 'fuel_invoice',
      fields: invFields,
      confidence: confidenceFor(invFields, rnd, pending ? ['quantity'] : []),
      pending,
      reviewer,
      uploader,
    });

    // --- Tally voucher ---
    const tf = spec.tallyFuel;
    const tq = Math.round(jitter(tf.base, tf.spread));
    const tallyFields: FieldMap = {
      voucherNumber: `P-${month.replace('-', '')}-${Math.round(rnd() * 900 + 100)}`,
      voucherDate: pe,
      voucherType: 'Purchase',
      ledgerName: tf.ledger,
      stockItem: tf.category.toUpperCase(),
      category: tf.category,
      quantity: tq,
      unit: tf.unit,
      amount: Math.round(tq * tf.rate * rateFactor),
      periodStart: ps,
      periodEnd: pe,
    };
    await createExtraction(prisma, {
      companyId: company.id,
      siteId: site.id,
      documentId: tallyDoc.id,
      source: 'tally',
      docType: 'tally_voucher',
      fields: tallyFields,
      confidence: confidenceFor(tallyFields, rnd, []),
      pending: false,
      reviewer,
      uploader,
    });

    // --- production (manual entry with evidence) ---
    if (!pending) {
      const evidence = await createDoc(prisma, company.id, site.id, uploader, 'evidence', `production-register-${month}.pdf`, 'application/pdf', { ps, pe });
      for (let i = 0; i < products.length; i++) {
        const p = spec.products[i]!;
        const prodFields: FieldMap = {
          kind: 'production',
          category: 'production',
          quantity: r2(jitter(p.baseTonnes, p.spread)),
          unit: 't',
          costInr: null,
          periodStart: ps,
          periodEnd: pe,
          process: null,
          productId: products[i]!.id,
          dataQuality: 'actual',
          note: 'From the production register (demo)',
        };
        await createExtraction(prisma, {
          companyId: company.id,
          siteId: site.id,
          documentId: evidence.id,
          source: 'manual',
          docType: 'manual',
          fields: prodFields,
          confidence: Object.fromEntries(Object.keys(prodFields).map((k) => [k, 1])),
          pending: false,
          reviewer,
          uploader,
        });
      }
    }
  }

  for (const c of spec.compliance) {
    await prisma.complianceRecord.create({
      data: {
        companyId: company.id,
        siteId: site.id,
        kind: c.kind,
        title: c.title,
        referenceNo: c.referenceNo ?? null,
        issuedAt: c.issuedAt ? new Date(`${c.issuedAt}T00:00:00Z`) : null,
        validUntil: c.validUntilDays ? addDays(c.validUntilDays) : null,
        notes: 'Demo record (record-keeping support).',
        createdById: users.owner!,
      },
    });
  }
}

function confidenceFor(fields: FieldMap, rnd: () => number, low: string[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const k of Object.keys(fields)) out[k] = low.includes(k) ? r2(0.55 + rnd() * 0.15) : r2(0.86 + rnd() * 0.13);
  return out;
}

async function createDoc(
  prisma: PrismaClient,
  companyId: string,
  siteId: string,
  uploadedById: string,
  kind: 'electricity_bill' | 'fuel_invoice' | 'tally_export' | 'evidence',
  filename: string,
  mimeType: string,
  period: { ps: string; pe: string } | null,
) {
  const id = crypto.randomUUID();
  const ext = filename.split('.').pop();
  // demo/ prefix: no object exists in R2; the API renders a labelled placeholder file on demand.
  const r2Key = `demo/${companyId}/${id}.${ext}`;
  return prisma.document.create({
    data: {
      companyId,
      siteId,
      kind,
      status: 'extracted',
      filename,
      mimeType,
      sizeBytes: 0,
      r2Key,
      sha256: await sha256Hex(r2Key),
      periodStart: period ? new Date(`${period.ps}T00:00:00Z`) : null,
      periodEnd: period ? new Date(`${period.pe}T00:00:00Z`) : null,
      uploadedById,
    },
  });
}

async function createExtraction(
  prisma: PrismaClient,
  x: {
    companyId: string;
    siteId: string;
    documentId: string;
    source: 'ai' | 'tally' | 'manual';
    docType: DocType;
    fields: FieldMap;
    confidence: Record<string, number>;
    pending: boolean;
    reviewer: string;
    uploader: string;
  },
) {
  const values = Object.values(x.confidence);
  const overall = values.length ? r2(Math.min(...values)) : 0;
  const ps = new Date(`${x.fields.periodStart}T00:00:00Z`);
  const pe = new Date(`${x.fields.periodEnd}T00:00:00Z`);
  const ex = await prisma.extraction.create({
    data: {
      companyId: x.companyId,
      siteId: x.siteId,
      documentId: x.documentId,
      source: x.source,
      provider: x.source === 'ai' ? 'mock' : x.source,
      docType: x.docType,
      fields: x.fields,
      confidence: x.confidence,
      overallConfidence: overall,
      status: x.pending ? 'pending' : 'approved',
      periodStart: ps,
      periodEnd: pe,
      reviewerId: x.pending ? null : x.reviewer,
      reviewedAt: x.pending ? null : new Date(),
      createdById: x.uploader,
    },
  });
  if (x.pending) return ex;
  for (const a of extractionToActivities(x.docType, x.fields)) {
    await prisma.activityData.create({
      data: {
        companyId: x.companyId,
        siteId: x.siteId,
        kind: a.kind,
        category: a.category,
        quantity: a.quantity,
        unit: a.unit,
        costInr: a.costInr,
        periodStart: new Date(`${a.periodStart}T00:00:00Z`),
        periodEnd: new Date(`${a.periodEnd}T00:00:00Z`),
        process: a.process,
        productId: a.productId,
        documentId: x.documentId,
        extractionId: ex.id,
        source: x.source === 'ai' ? (x.docType === 'electricity_bill' ? 'bill' : 'invoice') : x.source,
        dataQuality: a.dataQuality,
        meta: a.meta,
        createdById: x.uploader,
        approvedById: x.reviewer,
      },
    });
  }
  await seedAudit(prisma, {
    companyId: x.companyId,
    actorUserId: x.reviewer,
    actorRole: 'compliance_officer',
    action: 'extraction.approved',
    entityType: 'extraction',
    entityId: ex.id,
    data: { docType: x.docType, demo: true },
  });
  return ex;
}
