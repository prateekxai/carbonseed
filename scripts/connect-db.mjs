#!/usr/bin/env node
/**
 * npm run cf:connect-db
 *
 * 1. Creates (or reuses) the Cloudflare Hyperdrive config "carbonseed-db" from DATABASE_URL in the repo-root .env
 * 2. Writes its id into apps/api/wrangler.toml as the HYPERDRIVE binding
 * 3. Makes sure the private R2 bucket carbonseed-files exists (if R2 is enabled on the account)
 * 4. Redeploys the API Worker
 *
 * Never runs SQL. Never prints the connection string.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config as loadEnv } from 'dotenv';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
loadEnv({ path: path.join(root, '.env'), quiet: true });
const apiDir = path.join(root, 'apps/api');
const tomlPath = path.join(apiDir, 'wrangler.toml');
const NAME = 'carbonseed-db';

const url = process.env.DATABASE_URL?.trim();
if (!url) {
  console.error('✖ DATABASE_URL is missing in .env. Put the Neon connection string there first (see docs/REPORT.md).');
  process.exit(1);
}
let parsed;
try {
  parsed = new URL(url);
} catch {
  console.error('✖ DATABASE_URL is not a valid URL.');
  process.exit(1);
}
console.log(`Hyperdrive target: ${parsed.hostname}/${parsed.pathname.slice(1)}`);

const wrangler = (args, opts = {}) => spawnSync('npx', ['wrangler', ...args], { cwd: apiDir, encoding: 'utf8', env: process.env, ...opts });

// --- 1. Hyperdrive config (reuse by name if it exists) ---
let id = null;
const list = wrangler(['hyperdrive', 'list']);
const listOut = `${list.stdout ?? ''}${list.stderr ?? ''}`;
for (const line of listOut.split('\n')) {
  if (line.includes(NAME)) {
    const m = line.match(/[0-9a-f]{32}/);
    if (m) id = m[0];
  }
}
if (id) {
  console.log(`• Hyperdrive config ${NAME} exists (${id}); updating its origin from DATABASE_URL`);
  const upd = wrangler(['hyperdrive', 'update', id, '--connection-string', url]);
  if (upd.status !== 0) {
    console.error(`✖ wrangler hyperdrive update failed:\n${(upd.stderr || upd.stdout).replaceAll(url, '<DATABASE_URL>')}`);
    process.exit(1);
  }
} else {
  const create = wrangler(['hyperdrive', 'create', NAME, '--connection-string', url]);
  const out = `${create.stdout ?? ''}${create.stderr ?? ''}`.replaceAll(url, '<DATABASE_URL>');
  if (create.status !== 0) {
    console.error(`✖ wrangler hyperdrive create failed:\n${out}`);
    process.exit(1);
  }
  id = out.match(/id\s*=\s*"([0-9a-f]{32})"/)?.[1] ?? out.match(/[0-9a-f]{32}/)?.[0] ?? null;
  if (!id) {
    console.error(`✖ Created Hyperdrive config but could not read its id from wrangler output:\n${out}`);
    process.exit(1);
  }
  console.log(`✓ Hyperdrive config ${NAME} created (${id})`);
}

// --- 2. write the binding into wrangler.toml (top-level only, before [env.test]) ---
let toml = fs.readFileSync(tomlPath, 'utf8');
const block = `[[hyperdrive]]\nbinding = "HYPERDRIVE"\nid = "${id}"\n`;
if (/\[\[hyperdrive\]\][\s\S]*?id = "[0-9a-f]{32}"\n/.test(toml.split('[env.test]')[0])) {
  toml = toml.replace(/\[\[hyperdrive\]\]\nbinding = "HYPERDRIVE"\nid = "[0-9a-f]{32}"\n/, block);
} else {
  toml = toml.replace('# Hyperdrive binding is added by `npm run cf:connect-db`\n', `# Hyperdrive binding (written by \`npm run cf:connect-db\`)\n${block}`);
  if (!toml.includes(block)) {
    const [head, ...rest] = toml.split('\n[env.test]');
    toml = `${head.trimEnd()}\n\n# Hyperdrive binding (written by \`npm run cf:connect-db\`)\n${block}${rest.length ? `\n[env.test]${rest.join('\n[env.test]')}` : ''}`;
  }
}
fs.writeFileSync(tomlPath, toml);
console.log('✓ apps/api/wrangler.toml updated with the HYPERDRIVE binding (commit this change)');
console.log('  Local dev with this binding needs CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE set to a LOCAL database URL.');

// --- 3. R2 bucket ---
const info = wrangler(['r2', 'bucket', 'info', 'carbonseed-files']);
if (info.status === 0) {
  console.log('✓ R2 bucket carbonseed-files exists');
} else if (/10042|enable R2/i.test(`${info.stdout}${info.stderr}`)) {
  console.warn('⚠ R2 is not enabled on this account yet: enable it in the Cloudflare dashboard (R2 Object Storage), then run this again.');
} else {
  const mk = wrangler(['r2', 'bucket', 'create', 'carbonseed-files']);
  if (mk.status === 0) console.log('✓ R2 bucket carbonseed-files created (private)');
  else console.warn(`⚠ Could not create R2 bucket carbonseed-files:\n${mk.stderr || mk.stdout}`);
}

// --- 4. redeploy ---
console.log('\n→ redeploying the API Worker');
const deploy = spawnSync('node', [path.join(root, 'scripts/deploy-api.mjs')], { cwd: root, stdio: 'inherit', env: process.env });
process.exit(deploy.status ?? 1);
