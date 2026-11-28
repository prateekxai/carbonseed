import { describe, expect, it } from 'vitest';
import { hashToken, hmacVerify, hmacSign, newToken, signFileUrl, verifyFileSignature } from '../../src/lib/crypto';
import { memoryLimit } from '../../src/lib/ratelimit';
import { allowed } from '../../src/middleware/company';
import type { CompanyContext } from '../../src/types';

describe('tokens', () => {
  it('creates 32-byte base64url tokens and stores only the SHA-256', async () => {
    const { token, hash } = await newToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(await hashToken(token)).toBe(hash);
    const other = await newToken();
    expect(other.token).not.toBe(token);
  });
});

describe('HMAC + signed file URLs', () => {
  it('verifies valid signatures and rejects tampering', async () => {
    const sig = await hmacSign('k', 'data');
    expect(await hmacVerify('k', 'data', sig)).toBe(true);
    expect(await hmacVerify('k', 'data2', sig)).toBe(false);
    expect(await hmacVerify('k2', 'data', sig)).toBe(false);
  });

  it('signed URLs expire and are bound to the resource', async () => {
    const url = await signFileUrl('secret', 'document', 'doc-1', 60);
    const u = new URL(url, 'https://x.test');
    const exp = Number(u.searchParams.get('exp'));
    const sig = u.searchParams.get('sig')!;
    expect(await verifyFileSignature('secret', 'document', 'doc-1', 0, exp, sig)).toBe(true);
    expect(await verifyFileSignature('secret', 'document', 'doc-2', 0, exp, sig)).toBe(false);
    expect(await verifyFileSignature('secret', 'report', 'doc-1', 0, exp, sig)).toBe(false);
    expect(await verifyFileSignature('secret', 'document', 'doc-1', 1, exp, sig)).toBe(false);
    expect(await verifyFileSignature('secret', 'document', 'doc-1', 0, Math.floor(Date.now() / 1000) - 1, sig)).toBe(false);
  });
});

describe('in-memory rate limit fallback', () => {
  it('allows up to the limit within a window, then resets', () => {
    const key = `k-${Math.random()}`;
    const t0 = 1_000_000;
    const results = Array.from({ length: 4 }, () => memoryLimit(key, 3, 60, t0));
    expect(results).toEqual([true, true, true, false]);
    expect(memoryLimit(key, 3, 60, t0 + 61_000)).toBe(true);
  });
});

describe('company permission resolution', () => {
  const base: CompanyContext = {
    companyId: 'c',
    company: { id: 'c', name: 'C', status: 'active', isDemo: false, settings: {} },
    role: null,
    platformRole: null,
    viewAs: false,
    scope: { siteId: null, periodStart: null, periodEnd: null },
  };
  it('members use their company role', () => {
    expect(allowed({ ...base, role: 'operator' }, 'document.upload')).toBe(true);
    expect(allowed({ ...base, role: 'operator' }, 'review.decide')).toBe(false);
    expect(allowed({ ...base, role: 'verifier' }, 'activity.read')).toBe(true);
    expect(allowed({ ...base, role: 'verifier' }, 'document.upload')).toBe(false);
  });
  it('platform view-as is read-only except review decisions', () => {
    const viewAs = { ...base, viewAs: true, platformRole: 'staff' as const };
    expect(allowed(viewAs, 'activity.read')).toBe(true);
    expect(allowed(viewAs, 'review.decide')).toBe(true);
    expect(allowed(viewAs, 'company.settings.write')).toBe(false);
    expect(allowed(viewAs, 'calc.lock')).toBe(false);
  });
  it('no role and no view-as means nothing', () => {
    expect(allowed(base, 'company.read')).toBe(false);
  });
});
