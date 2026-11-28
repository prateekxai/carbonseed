/**
 * npm run db:setup  — the ONE command to run against Neon.
 *   1. reads DATABASE_URL from the repo-root .env and prints the target host and database
 *   2. `prisma migrate deploy` (applies committed migrations only; never resets data)
 *   3. idempotent base seed (super_admin, emission-factor placeholders, templates); demo data when DEMO_MODE=true
 * Safe to run twice.
 *
 * Flags: --migrate-only (npm run db:migrate), --seed-only (npm run db:seed)
 */
import { spawnSync } from 'node:child_process';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/node/client';
import { runSeed } from '../src/seed/index';
import { DB_PACKAGE_DIR, describeDatabaseUrl, loadRootEnv, requireDatabaseUrl } from './guard';

loadRootEnv();
const args = new Set(process.argv.slice(2));
const migrateOnly = args.has('--migrate-only');
const seedOnly = args.has('--seed-only');

const url = requireDatabaseUrl();
const target = describeDatabaseUrl(url);
console.log('\nCarbonseed database setup');
console.log(`  target host:     ${target.host}${target.port !== '5432' ? `:${target.port}` : ''}`);
console.log(`  target database: ${target.database}`);
if (/-pooler\./.test(target.host)) {
  console.warn('  ! This looks like a Neon POOLED host. Migrations need the DIRECT (non-pooled) connection string.');
}

if (!seedOnly) {
  console.log('\n→ prisma migrate deploy');
  const r = spawnSync('npx', ['prisma', 'migrate', 'deploy'], { cwd: DB_PACKAGE_DIR, stdio: 'inherit', env: process.env });
  if (r.status !== 0) {
    console.error('\n✖ prisma migrate deploy failed. Nothing was seeded.');
    process.exit(r.status ?? 1);
  }
}

if (!migrateOnly) {
  console.log('\n→ seed');
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
  try {
    await runSeed({
      prisma,
      adminEmail: process.env.SEED_ADMIN_EMAIL,
      adminPassword: process.env.SEED_ADMIN_PASSWORD,
      pepper: process.env.PASSWORD_PEPPER || undefined,
      demo: process.env.DEMO_MODE === 'true',
      demoPassword: process.env.DEMO_PASSWORD || undefined,
    });
  } catch (err) {
    console.error('\n✖ seed failed:', err instanceof Error ? err.message : err);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

if (!process.exitCode) console.log('\n✓ done\n');
