/** Shared helpers for db scripts: env loading and target-database safety checks. */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config as loadEnv } from 'dotenv';

const here = path.dirname(fileURLToPath(import.meta.url));
export const DB_PACKAGE_DIR = path.resolve(here, '..');
export const REPO_ROOT = path.resolve(here, '../../..');

/** Load the repo-root .env. Variables already set in the environment win. */
export function loadRootEnv(): void {
  loadEnv({ path: path.join(REPO_ROOT, '.env'), quiet: true });
}

export interface DbTarget {
  host: string;
  port: string;
  database: string;
  isLocal: boolean;
}

export function describeDatabaseUrl(url: string): DbTarget {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('DATABASE_URL is not a valid URL (expected postgresql://user:password@host/db).');
  }
  if (!['postgres:', 'postgresql:'].includes(parsed.protocol)) {
    throw new Error(`DATABASE_URL must start with postgresql:// (got ${parsed.protocol}//).`);
  }
  const host = parsed.hostname;
  const database = decodeURIComponent(parsed.pathname.replace(/^\//, '')) || '(default)';
  const isLocal = ['localhost', '127.0.0.1', '::1', '[::1]'].includes(host);
  return { host, port: parsed.port || '5432', database, isLocal };
}

export function requireDatabaseUrl(): string {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) {
    console.error(
      '\n✖ DATABASE_URL is missing.\n' +
        '  Put your Neon DIRECT (non-pooled) connection string in the repo-root .env, e.g.\n' +
        '  DATABASE_URL=postgresql://USER:PASSWORD@ep-xxxx.region.aws.neon.tech/neondb?sslmode=require\n',
    );
    process.exit(1);
  }
  return url;
}
