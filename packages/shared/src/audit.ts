/**
 * Tamper-evident audit chain.
 * hash = SHA-256( prevHash + "\n" + canonicalJson(payload) )
 * One chain per company (chain = companyId) plus a "platform" chain for platform-level events.
 */
import { canonicalJson, sha256Hex } from './utils';

export const GENESIS_HASH = '0'.repeat(64);
export const PLATFORM_CHAIN = 'platform';

export interface AuditPayload {
  chain: string;
  companyId: string | null;
  actorUserId: string | null;
  actorRole: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  data: unknown;
  ip: string | null;
  createdAt: string; // ISO timestamp
}

export async function computeAuditHash(prevHash: string, payload: AuditPayload): Promise<string> {
  return sha256Hex(`${prevHash}\n${canonicalJson(payload)}`);
}

export interface StoredAuditEvent extends AuditPayload {
  seq: number;
  prevHash: string;
  hash: string;
}

export interface ChainVerification {
  ok: boolean;
  checked: number;
  firstBrokenSeq: number | null;
  reason: string | null;
}

/** Verify events of ONE chain, given in ascending seq order. */
export async function verifyAuditChain(events: StoredAuditEvent[]): Promise<ChainVerification> {
  let prev = GENESIS_HASH;
  for (const e of events) {
    if (e.prevHash !== prev) return { ok: false, checked: events.length, firstBrokenSeq: e.seq, reason: 'prev_hash_mismatch' };
    const { seq: _seq, prevHash: _p, hash, ...payload } = e;
    const expected = await computeAuditHash(prev, payload);
    if (expected !== hash) return { ok: false, checked: events.length, firstBrokenSeq: e.seq, reason: 'hash_mismatch' };
    prev = hash;
  }
  return { ok: true, checked: events.length, firstBrokenSeq: null, reason: null };
}
