import { describe, expect, it } from 'vitest';
import {
  can,
  canonicalJson,
  cnCodeSchema,
  fiscalYearLabel,
  inviteCreateSchema,
  leadSchema,
  manualEntrySchema,
  monthBounds,
  phoneSchema,
  platformCan,
  sha256Hex,
  signupSchema,
} from './index';

describe('roles', () => {
  it('owner can do everything, viewer is read-only', () => {
    expect(can('owner', 'calc.lock')).toBe(true);
    expect(can('viewer', 'document.read')).toBe(true);
    expect(can('viewer', 'document.upload')).toBe(false);
  });
  it('operator uploads but cannot approve reviews', () => {
    expect(can('operator', 'document.upload')).toBe(true);
    expect(can('operator', 'review.decide')).toBe(false);
  });
  it('guests are read-only', () => {
    for (const r of ['verifier', 'energy_auditor'] as const) {
      expect(can(r, 'activity.read')).toBe(true);
      expect(can(r, 'manual.create')).toBe(false);
      expect(can(r, 'report.generate')).toBe(false);
    }
  });
  it('platform staff can review but not edit company data', () => {
    expect(platformCan('staff', 'review.decide')).toBe(true);
    expect(platformCan('staff', 'company.settings.write')).toBe(false);
  });
});

describe('schemas', () => {
  it('normalises email and validates Indian phone numbers', () => {
    expect(phoneSchema.parse('+91 98765 43210')).toBe('+919876543210');
    expect(phoneSchema.safeParse('12345').success).toBe(false);
    const s = signupSchema.parse({
      name: 'Asha Verma',
      email: '  Asha@Example.COM ',
      password: 'correct horse battery',
      companyName: 'Verma Fasteners',
      city: 'Kanpur',
      sector: 'fasteners',
    });
    expect(s.email).toBe('asha@example.com');
  });
  it('rejects short passwords', () => {
    const r = signupSchema.safeParse({
      name: 'A B',
      email: 'a@b.co',
      password: 'short',
      companyName: 'X Y',
      city: 'Kanpur',
      sector: 'wire',
    });
    expect(r.success).toBe(false);
  });
  it('pilot form needs at least one need and an empty honeypot', () => {
    const base = {
      name: 'Ravi Kumar',
      company: 'Kumar Wires',
      city: 'Kanpur',
      sector: 'wire',
      phone: '9876543210',
      email: 'ravi@example.com',
      needs: ['cbam'],
    };
    expect(leadSchema.safeParse(base).success).toBe(true);
    expect(leadSchema.safeParse({ ...base, needs: [] }).success).toBe(false);
    expect(leadSchema.safeParse({ ...base, website: 'spam' }).success).toBe(false);
  });
  it('guest invites require site, period and access days', () => {
    expect(inviteCreateSchema.safeParse({ role: 'verifier' }).success).toBe(false);
    expect(
      inviteCreateSchema.safeParse({
        role: 'verifier',
        siteId: 's1',
        periodStart: '2026-04-01',
        periodEnd: '2027-03-31',
        accessDays: 30,
      }).success,
    ).toBe(true);
    expect(inviteCreateSchema.safeParse({ role: 'operator' }).success).toBe(true);
  });
  it('manual entry requires evidence and a product for production rows', () => {
    const base = {
      kind: 'production',
      category: 'output',
      quantity: 10,
      unit: 't',
      periodStart: '2026-04-01',
      periodEnd: '2026-04-30',
      evidenceDocumentId: 'doc1',
    };
    expect(manualEntrySchema.safeParse(base).success).toBe(false);
    expect(manualEntrySchema.safeParse({ ...base, productId: 'p1' }).success).toBe(true);
    const { evidenceDocumentId: _e, ...noEvidence } = base;
    expect(manualEntrySchema.safeParse({ ...noEvidence, productId: 'p1' }).success).toBe(false);
  });
  it('CN codes are 4-8 digits', () => {
    expect(cnCodeSchema.parse('7318 15 90')).toBe('73181590');
    expect(cnCodeSchema.safeParse('73A8').success).toBe(false);
  });
});

describe('utils', () => {
  it('canonicalJson sorts keys deterministically', () => {
    expect(canonicalJson({ b: 1, a: { d: 2, c: [3, { f: 1, e: 2 }] } })).toBe(
      '{"a":{"c":[3,{"e":2,"f":1}],"d":2},"b":1}',
    );
  });
  it('sha256Hex matches the known vector', async () => {
    expect(await sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
  it('month bounds and fiscal year', () => {
    const { start, end } = monthBounds(new Date('2026-02-14T10:00:00Z'));
    expect(start.toISOString().slice(0, 10)).toBe('2026-02-01');
    expect(end.toISOString().slice(0, 10)).toBe('2026-02-28');
    expect(fiscalYearLabel(new Date('2026-05-01'))).toBe('FY2026-27');
    expect(fiscalYearLabel(new Date('2027-01-15'))).toBe('FY2026-27');
  });
});
