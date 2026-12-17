import { neon } from '@neondatabase/serverless';
import type { Env } from './types';

export type Sql = {
  /** Run a parameterised query and return its rows. */
  q: <T = any>(text: string, params?: unknown[]) => Promise<T[]>;
  /** Run a query and return the first row (or null). */
  one: <T = any>(text: string, params?: unknown[]) => Promise<T | null>;
  /** Run several statements in one transaction (one HTTP round trip). */
  tx: (statements: [string, unknown[]][]) => Promise<any[][]>;
};

/** Neon serverless driver over HTTP: one fetch per query, works on Cloudflare Workers. */
export function db(env: Env): Sql {
  const sql = neon(env.DATABASE_URL);
  const q = async <T = any>(text: string, params: unknown[] = []) => (await sql.query(text, params)) as unknown as T[];
  return {
    q,
    one: async <T = any>(text: string, params: unknown[] = []) => ((await q<T>(text, params))[0] ?? null),
    tx: async (statements) => {
      if (!statements.length) return [];
      return (await sql.transaction(statements.map(([t, p]) => sql.query(t, p)))) as unknown as any[][];
    },
  };
}

export class HttpError extends Error {
  status: number;
  constructor(status: number, detail: string) {
    super(detail);
    this.status = status;
  }
}
