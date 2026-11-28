import { GENESIS_HASH, PLATFORM_CHAIN, computeAuditHash, type AuditPayload } from '@carbonseed/shared';
import type { Context } from 'hono';
import type { AppEnv } from '../types';
import type { Db } from './db';

/** Prisma transaction client type (works for both the root client and interactive transactions). */
export type Tx = Omit<Db, '$connect' | '$disconnect' | '$on' | '$transaction' | '$extends'>;

export interface AuditInput {
  companyId: string | null;
  actorUserId: string | null;
  actorRole: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  data?: unknown;
  ip?: string | null;
}

/**
 * Append an event to its chain inside the given transaction.
 * An advisory transaction lock per chain serialises writers so prevHash is always the true previous hash.
 */
export async function appendAudit(tx: Tx, input: AuditInput): Promise<{ hash: string; seq: number }> {
  const chain = input.companyId ?? PLATFORM_CHAIN;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'audit:' + chain}))`;
  const last = await tx.auditEvent.findFirst({ where: { chain }, orderBy: { seq: 'desc' }, select: { hash: true } });
  const prevHash = last?.hash ?? GENESIS_HASH;
  const createdAt = new Date();
  const payload: AuditPayload = {
    chain,
    companyId: input.companyId,
    actorUserId: input.actorUserId,
    actorRole: input.actorRole,
    action: input.action,
    entityType: input.entityType,
    entityId: input.entityId ?? null,
    data: input.data ?? {},
    ip: input.ip ?? null,
    createdAt: createdAt.toISOString(),
  };
  const hash = await computeAuditHash(prevHash, payload);
  const row = await tx.auditEvent.create({
    data: {
      chain,
      companyId: payload.companyId,
      actorUserId: payload.actorUserId,
      actorRole: payload.actorRole,
      action: payload.action,
      entityType: payload.entityType,
      entityId: payload.entityId,
      data: payload.data as object,
      ip: payload.ip,
      prevHash,
      hash,
      createdAt,
    },
    select: { seq: true },
  });
  return { hash, seq: row.seq };
}

/** Actor fields from the request context. */
export function actor(c: Context<AppEnv>): Pick<AuditInput, 'actorUserId' | 'actorRole' | 'ip'> {
  const auth = c.get('auth');
  let role: string | null = auth?.user.platformRole ?? null;
  try {
    const company = c.get('company');
    if (company?.role) role = company.role;
  } catch {
    /* no company context on this route */
  }
  return { actorUserId: auth?.user.id ?? null, actorRole: role, ip: c.get('ip') };
}

/** Convenience: append an audit event in its own transaction. */
export async function audit(c: Context<AppEnv>, db: Db, input: Omit<AuditInput, 'actorUserId' | 'actorRole' | 'ip'>) {
  return db.$transaction((tx) => appendAudit(tx, { ...actor(c), ...input }));
}
