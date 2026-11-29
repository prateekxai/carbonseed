#!/usr/bin/env node
/**
 * npm run db:test-local
 *
 * Throwaway end-to-end verification against a LOCAL Postgres only:
 *   1. creates carbonseed_test_<timestamp> using LOCAL_PG_ADMIN_URL (refuses non-local hosts)
 *   2. runs `npm run db:setup` against it with DEMO_MODE=true
 *   3. starts the API with `wrangler dev --env test` (local R2, Queue, rate limits; isolated state dir)
 *   4. runs the API integration tests (Vitest)
 *   5. builds the web app, serves it with `vite preview` (proxying /api) and runs Playwright E2E at 375px and 1280px
 *   6. always stops the servers and drops the database
 * Screenshots land in test-results/ (gitignored).
 */
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config as loadEnv } from 'dotenv';
import pg from 'pg';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
loadEnv({ path: path.join(root, '.env'), quiet: true });

const API_PORT = 8788;
const WEB_PORT = 4174;
const args = new Set(process.argv.slice(2));
const skipE2E = args.has('--no-e2e');
const keepDb = args.has('--keep-db');

const adminUrl = process.env.LOCAL_PG_ADMIN_URL?.trim();
if (!adminUrl) {
  console.error('✖ LOCAL_PG_ADMIN_URL is not set in .env (e.g. postgresql://postgres:postgres@127.0.0.1:5432/postgres).');
  process.exit(1);
}
const admin = new URL(adminUrl);
if (!['localhost', '127.0.0.1', '::1', '[::1]'].includes(admin.hostname)) {
  console.error(`✖ Refusing to run: LOCAL_PG_ADMIN_URL host "${admin.hostname}" is not local.`);
  process.exit(1);
}

const stamp = new Date().toISOString().replace(/[-:T.Z]/g, '').slice(0, 14);
const dbName = `carbonseed_test_${stamp}`;
const testUrl = new URL(adminUrl);
testUrl.pathname = `/${dbName}`;
const DATABASE_URL = testUrl.toString();

const secrets = {
  SEED_ADMIN_EMAIL: 'e2e-admin@carbonseed.example',
  SEED_ADMIN_PASSWORD: `admin-${randomBytes(9).toString('base64url')}`,
  DEMO_PASSWORD: `demo-${randomBytes(9).toString('base64url')}`,
  PASSWORD_PEPPER: randomBytes(24).toString('base64url'),
  SESSION_SECRET: randomBytes(32).toString('base64url'),
};

const children = [];
const persistDir = fs.mkdtempSync(path.join(os.tmpdir(), 'carbonseed-wrangler-'));
const devVarsPath = path.join(root, 'apps/api/.dev.vars.test');
let failed = false;

const step = (msg) => console.log(`\n\x1b[1m▶ ${msg}\x1b[0m`);

function run(cmd, cmdArgs, opts = {}) {
  const r = spawnSync(cmd, cmdArgs, { stdio: 'inherit', cwd: root, ...opts, env: { ...process.env, ...opts.env } });
  if (r.status !== 0) throw new Error(`${cmd} ${cmdArgs.join(' ')} exited with ${r.status}`);
}

function start(name, cmd, cmdArgs, opts = {}) {
  const logPath = path.join(persistDir, `${name}.log`);
  const log = fs.openSync(logPath, 'w');
  const child = spawn(cmd, cmdArgs, { cwd: root, detached: true, stdio: ['ignore', log, log], ...opts, env: { ...process.env, ...opts.env } });
  children.push({ name, child, logPath });
  return child;
}

async function waitFor(url, timeoutMs, name) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 750));
  }
  const c = children.find((x) => x.name === name);
  if (c) console.error(fs.readFileSync(c.logPath, 'utf8').slice(-4000));
  throw new Error(`${name} did not become ready at ${url}`);
}

async function cleanup() {
  for (const { child } of children) {
    try {
      process.kill(-child.pid, 'SIGTERM');
    } catch {
      /* already gone */
    }
  }
  await new Promise((r) => setTimeout(r, 1500));
  for (const { child } of children) {
    try {
      process.kill(-child.pid, 'SIGKILL');
    } catch {
      /* already gone */
    }
  }
  try {
    fs.rmSync(devVarsPath, { force: true });
  } catch {
    /* ignore */
  }
  if (!keepDb) {
    const client = new pg.Client({ connectionString: adminUrl });
    try {
      await client.connect();
      await client.query(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`);
      console.log(`\n✓ dropped ${dbName}`);
    } catch (err) {
      console.error(`! could not drop ${dbName}: ${err.message}`);
    } finally {
      await client.end().catch(() => undefined);
    }
  } else {
    console.log(`\n• kept ${dbName} (--keep-db)`);
  }
  fs.rmSync(persistDir, { recursive: true, force: true });
}

process.on('SIGINT', async () => {
  await cleanup();
  process.exit(130);
});

try {
  step(`create ${dbName} on ${admin.hostname}:${admin.port || 5432}`);
  const client = new pg.Client({ connectionString: adminUrl });
  await client.connect();
  await client.query(`CREATE DATABASE "${dbName}"`);
  await client.end();

  step('db:setup (migrate deploy + base seed + DEMO_MODE seed)');
  run('npm', ['run', 'db:setup'], {
    env: {
      DATABASE_URL,
      DEMO_MODE: 'true',
      SEED_ADMIN_EMAIL: secrets.SEED_ADMIN_EMAIL,
      SEED_ADMIN_PASSWORD: secrets.SEED_ADMIN_PASSWORD,
      DEMO_PASSWORD: secrets.DEMO_PASSWORD,
      PASSWORD_PEPPER: '', // seed without the pepper: exercises the upgrade-on-first-login path
    },
  });

  step(`start API (wrangler dev --env test) on :${API_PORT}`);
  fs.writeFileSync(
    devVarsPath,
    [`DATABASE_URL=${DATABASE_URL}`, `PASSWORD_PEPPER=${secrets.PASSWORD_PEPPER}`, `SESSION_SECRET=${secrets.SESSION_SECRET}`, ''].join('\n'),
    { mode: 0o600 },
  );
  start('api', 'npx', ['wrangler', 'dev', '--env', 'test', '--port', String(API_PORT), '--ip', '127.0.0.1', '--persist-to', persistDir, '--test-scheduled', '--show-interactive-dev-session=false'], {
    cwd: path.join(root, 'apps/api'),
  });
  await waitFor(`http://127.0.0.1:${API_PORT}/api/health`, 120_000, 'api');
  const health = await (await fetch(`http://127.0.0.1:${API_PORT}/api/health`)).json();
  if (health.database !== 'ok') throw new Error(`API health: database=${health.database}`);
  console.log('✓ API healthy, database ok');

  const testEnv = {
    API_URL: `http://127.0.0.1:${API_PORT}`,
    TEST_DATABASE_URL: DATABASE_URL,
    E2E_ADMIN_EMAIL: secrets.SEED_ADMIN_EMAIL,
    E2E_ADMIN_PASSWORD: secrets.SEED_ADMIN_PASSWORD,
    E2E_DEMO_PASSWORD: secrets.DEMO_PASSWORD,
  };

  step('API integration tests');
  try {
    run('npx', ['vitest', 'run', '--project', 'integration'], { cwd: path.join(root, 'apps/api'), env: testEnv });
  } catch (err) {
    failed = true;
    console.error(`✖ integration tests failed: ${err.message}`);
  }

  if (!skipE2E) {
    step('build web');
    run('npm', ['run', 'build', '-w', '@carbonseed/web']);
    step(`start web (vite preview) on :${WEB_PORT}`);
    start('web', 'npx', ['vite', 'preview', '--port', String(WEB_PORT), '--strictPort', '--host', '127.0.0.1'], {
      cwd: path.join(root, 'apps/web'),
      env: { API_URL: `http://127.0.0.1:${API_PORT}` },
    });
    await waitFor(`http://127.0.0.1:${WEB_PORT}/`, 60_000, 'web');
    step('Playwright E2E (375px and 1280px)');
    try {
      run('npx', ['playwright', 'test'], { cwd: path.join(root, 'apps/web'), env: { ...testEnv, BASE_URL: `http://localhost:${WEB_PORT}` } });
    } catch (err) {
      failed = true;
      console.error(`✖ E2E failed: ${err.message}`);
    }
  }
} catch (err) {
  failed = true;
  console.error(`\n✖ ${err.message}`);
  for (const c of children) {
    console.error(`\n--- ${c.name} log (tail) ---\n${fs.existsSync(c.logPath) ? fs.readFileSync(c.logPath, 'utf8').slice(-3000) : ''}`);
  }
} finally {
  await cleanup();
}

console.log(failed ? '\n✖ db:test-local FAILED' : '\n✓ db:test-local passed');
process.exit(failed ? 1 : 0);
