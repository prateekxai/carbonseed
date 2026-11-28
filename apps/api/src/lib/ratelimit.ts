import type { Env } from '../env';
import type { Db } from './db';

export type LimiterName = 'RL_AUTH_IP' | 'RL_AUTH_ACCOUNT' | 'RL_FORM_IP';

/** Limits used by the Postgres / in-memory fallback. Mirrors wrangler.toml. */
export const FALLBACK_LIMITS: Record<LimiterName, { limit: number; windowSeconds: number }> = {
  RL_AUTH_IP: { limit: 30, windowSeconds: 60 },
  RL_AUTH_ACCOUNT: { limit: 10, windowSeconds: 60 },
  RL_FORM_IP: { limit: 5, windowSeconds: 60 },
};

const memory = new Map<string, { count: number; resetAt: number }>();

/** In-isolate fallback when neither the binding nor a database is available (local dev without DB). */
export function memoryLimit(key: string, limit: number, windowSeconds: number, now = Date.now()): boolean {
  const entry = memory.get(key);
  if (!entry || entry.resetAt <= now) {
    memory.set(key, { count: 1, resetAt: now + windowSeconds * 1000 });
    return true;
  }
  entry.count++;
  return entry.count <= limit;
}

/** Fixed-window limiter in Postgres (rate_limits table). Atomic single-statement upsert. */
export async function postgresLimit(db: Db, key: string, limit: number, windowSeconds: number): Promise<boolean> {
  const rows = await db.$queryRaw<{ count: number }[]>`
    INSERT INTO rate_limits ("key", "count", "windowStart", "expiresAt")
    VALUES (${key}, 1, now(), now() + make_interval(secs => ${windowSeconds}))
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE WHEN rate_limits."expiresAt" <= now() THEN 1 ELSE rate_limits."count" + 1 END,
      "windowStart" = CASE WHEN rate_limits."expiresAt" <= now() THEN now() ELSE rate_limits."windowStart" END,
      "expiresAt" = CASE WHEN rate_limits."expiresAt" <= now() THEN now() + make_interval(secs => ${windowSeconds}) ELSE rate_limits."expiresAt" END
    RETURNING "count"`;
  return (rows[0]?.count ?? 0) <= limit;
}

/**
 * Returns true when the request may proceed.
 * Order of preference: Workers Rate Limiting binding → Postgres fallback → in-memory fallback.
 */
export async function rateLimit(env: Env, db: Db | null, name: LimiterName, key: string): Promise<boolean> {
  const binding = env[name];
  const fullKey = `${name}:${key}`;
  if (binding) {
    const { success } = await binding.limit({ key: fullKey });
    return success;
  }
  const { limit, windowSeconds } = FALLBACK_LIMITS[name];
  if (db) return postgresLimit(db, fullKey, limit, windowSeconds);
  return memoryLimit(fullKey, limit, windowSeconds);
}
