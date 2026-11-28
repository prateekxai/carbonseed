import { describe, expect, it } from 'vitest';
import {
  ALGO_PEPPERED,
  ALGO_UNPEPPERED,
  GENESIS_HASH,
  computeAuditHash,
  hashPassword,
  needsRehash,
  passwordInputOk,
  verifyAuditChain,
  verifyPassword,
  type AuditPayload,
  type StoredAuditEvent,
} from './index';

describe('password hashing', () => {
  it('hashes with pepper and verifies', async () => {
    const stored = await hashPassword('a long passphrase here', 'pepper-1');
    expect(stored.algo).toBe(ALGO_PEPPERED);
    expect(stored.iterations).toBe(100_000);
    expect(await verifyPassword('a long passphrase here', stored, 'pepper-1')).toBe(true);
    expect(await verifyPassword('wrong passphrase here', stored, 'pepper-1')).toBe(false);
    // a different pepper must not verify
    expect(await verifyPassword('a long passphrase here', stored, 'pepper-2')).toBe(false);
  });
  it('uses a unique salt per hash', async () => {
    const a = await hashPassword('same password value', 'p');
    const b = await hashPassword('same password value', 'p');
    expect(a.salt).not.toBe(b.salt);
    expect(a.hash).not.toBe(b.hash);
  });
  it('unpeppered bootstrap hashes verify and are flagged for rehash', async () => {
    const stored = await hashPassword('bootstrap password 1');
    expect(stored.algo).toBe(ALGO_UNPEPPERED);
    expect(await verifyPassword('bootstrap password 1', stored, 'any-pepper')).toBe(true);
    expect(needsRehash(stored, true)).toBe(true);
    expect(needsRehash(stored, false)).toBe(false);
  });
  it('rejects oversized input before hashing', async () => {
    expect(passwordInputOk('x'.repeat(129))).toBe(false);
    expect(passwordInputOk('')).toBe(false);
    await expect(hashPassword('x'.repeat(10_000), 'p')).rejects.toThrow();
    const stored = await hashPassword('fine password!', 'p');
    expect(await verifyPassword('x'.repeat(10_000), stored, 'p')).toBe(false);
  });
});

describe('audit chain', () => {
  const mk = (action: string, i: number): AuditPayload => ({
    chain: 'c1',
    companyId: 'c1',
    actorUserId: 'u1',
    actorRole: 'owner',
    action,
    entityType: 'document',
    entityId: `d${i}`,
    data: { i, nested: { b: 2, a: 1 } },
    ip: '127.0.0.1',
    createdAt: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString(),
  });
  async function build(n: number): Promise<StoredAuditEvent[]> {
    const out: StoredAuditEvent[] = [];
    let prev = GENESIS_HASH;
    for (let i = 0; i < n; i++) {
      const p = mk(`a${i}`, i);
      const hash = await computeAuditHash(prev, p);
      out.push({ ...p, seq: i + 1, prevHash: prev, hash });
      prev = hash;
    }
    return out;
  }
  it('verifies an intact chain', async () => {
    const r = await verifyAuditChain(await build(5));
    expect(r.ok).toBe(true);
    expect(r.checked).toBe(5);
  });
  it('detects an edited event', async () => {
    const events = await build(5);
    events[2] = { ...events[2]!, data: { tampered: true } };
    const r = await verifyAuditChain(events);
    expect(r.ok).toBe(false);
    expect(r.firstBrokenSeq).toBe(3);
  });
  it('detects a deleted event', async () => {
    const events = await build(5);
    events.splice(1, 1);
    const r = await verifyAuditChain(events);
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('prev_hash_mismatch');
  });
});
