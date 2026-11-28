/**
 * `prisma migrate dev` wrapper that only ever runs against a LOCAL database.
 * migrate dev can reset the target database, so it must never point at Neon.
 * Usage: DATABASE_URL=postgresql://...@127.0.0.1:5432/scratch npm run migrate:dev -w @carbonseed/db -- --name my_change
 */
import { spawnSync } from 'node:child_process';
import { DB_PACKAGE_DIR, describeDatabaseUrl, loadRootEnv, requireDatabaseUrl } from './guard';

loadRootEnv();
const url = requireDatabaseUrl();
const target = describeDatabaseUrl(url);
if (!target.isLocal) {
  console.error(`✖ Refusing to run "prisma migrate dev" against non-local host ${target.host}. Use a throwaway local database.`);
  process.exit(1);
}
console.log(`→ prisma migrate dev on ${target.host}:${target.port}/${target.database}`);
const r = spawnSync('npx', ['prisma', 'migrate', 'dev', ...process.argv.slice(2)], {
  cwd: DB_PACKAGE_DIR,
  stdio: 'inherit',
  env: process.env,
});
process.exit(r.status ?? 1);
