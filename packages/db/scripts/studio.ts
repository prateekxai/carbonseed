/** npm run db:studio — opens Prisma Studio on DATABASE_URL from the repo-root .env (prints the target first). */
import { spawnSync } from 'node:child_process';
import { DB_PACKAGE_DIR, describeDatabaseUrl, loadRootEnv, requireDatabaseUrl } from './guard';

loadRootEnv();
const target = describeDatabaseUrl(requireDatabaseUrl());
console.log(`Prisma Studio → ${target.host}/${target.database}`);
const r = spawnSync('npx', ['prisma', 'studio'], { cwd: DB_PACKAGE_DIR, stdio: 'inherit', env: process.env });
process.exit(r.status ?? 0);
