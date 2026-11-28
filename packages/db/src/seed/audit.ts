import { GENESIS_HASH, PLATFORM_CHAIN, computeAuditHash, type AuditPayload } from '@carbonseed/shared';
import type { PrismaClient } from '../generated/node/client';

/** Append one audit event to its chain (same algorithm as the Worker), serialised with an advisory lock. */
export async function seedAudit(
  prisma: PrismaClient,
  input: Omit<AuditPayload, 'chain' | 'createdAt' | 'ip'> & { ip?: string | null },
): Promise<void> {
  const chain = input.companyId ?? PLATFORM_CHAIN;
  await prisma.$transaction(async (tx) => {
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
      entityId: input.entityId,
      data: input.data ?? {},
      ip: input.ip ?? null,
      createdAt: createdAt.toISOString(),
    };
    const hash = await computeAuditHash(prevHash, payload);
    await tx.auditEvent.create({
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
    });
  });
}
