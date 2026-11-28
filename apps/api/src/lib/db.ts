import type { PrismaClient } from '@carbonseed/db/workerd';
import type { Env } from '../env';

export type Db = PrismaClient;

/** Connection string: Hyperdrive when bound (production), otherwise DATABASE_URL (local dev / tests). */
export function connectionString(env: Env): string | null {
  const hd = env.HYPERDRIVE?.connectionString;
  if (hd) return hd;
  const url = env.DATABASE_URL?.trim();
  return url ? url : null;
}

export function isDbConfigured(env: Env): boolean {
  return connectionString(env) !== null;
}

/**
 * Build a Prisma client with the pg driver adapter. One client per request (Hyperdrive pools connections).
 * The generated client is imported lazily so modules that only need types never load the query compiler.
 */
export async function createDb(env: Env): Promise<Db | null> {
  const url = connectionString(env);
  if (!url) return null;
  const [{ PrismaClient }, { PrismaPg }] = await Promise.all([import('@carbonseed/db/workerd'), import('@prisma/adapter-pg')]);
  const adapter = new PrismaPg({ connectionString: url, max: 3 });
  return new PrismaClient({ adapter });
}
