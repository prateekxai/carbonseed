#!/usr/bin/env node
/**
 * npm run deploy:api — deploys the carbonseed-api Worker (also used by the GitHub deploy workflow).
 *
 * apps/api/wrangler.toml always declares the private R2 bucket binding (FILES -> carbonseed-files).
 * If that bucket is not available yet (R2 not enabled on the account, or bucket not created), the Worker is
 * deployed WITHOUT the FILES binding so everything else keeps working; file routes then answer
 * 503 storage_not_configured. As soon as the bucket exists, the next deploy includes the binding automatically.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const apiDir = path.join(root, 'apps/api');
const BUCKET = 'carbonseed-files';
const R2_BLOCK = /\n\[\[r2_buckets\]\]\nbinding = "FILES"\nbucket_name = "carbonseed-files"\n/;

const probe = spawnSync('npx', ['wrangler', 'r2', 'bucket', 'info', BUCKET], { cwd: apiDir, encoding: 'utf8', env: process.env });
const probeOut = `${probe.stdout ?? ''}${probe.stderr ?? ''}`;
let config = 'wrangler.toml';
let generated = null;

if (probe.status !== 0) {
  if (/10042|enable R2|does not exist|not found|10006/i.test(probeOut)) {
    const toml = fs.readFileSync(path.join(apiDir, 'wrangler.toml'), 'utf8');
    const stripped = toml.replace(R2_BLOCK, '\n# [r2_buckets] FILES omitted for this deploy: bucket carbonseed-files is not available yet\n');
    if (stripped === toml) {
      console.error('✖ Could not find the FILES r2_buckets block in apps/api/wrangler.toml');
      process.exit(1);
    }
    generated = path.join(apiDir, 'wrangler.no-r2.toml');
    fs.writeFileSync(generated, stripped);
    config = 'wrangler.no-r2.toml';
    const reason = /10042|enable R2/i.test(probeOut) ? 'R2 is not enabled on this Cloudflare account' : `bucket ${BUCKET} does not exist`;
    console.warn(`\n⚠  ${reason}. Deploying WITHOUT the FILES binding (uploads/reports return 503 until R2 is ready).`);
    console.warn('   Fix: enable R2 in the Cloudflare dashboard, then run `npm run cf:connect-db` (creates the bucket and redeploys).\n');
  } else {
    console.error(`✖ Could not check R2 bucket ${BUCKET}:\n${probeOut}`);
    process.exit(1);
  }
} else {
  console.log(`✓ R2 bucket ${BUCKET} found — deploying with the FILES binding`);
}

const r = spawnSync('npx', ['wrangler', 'deploy', '--config', config, '--env', ''], { cwd: apiDir, stdio: 'inherit', env: process.env });
if (generated) fs.rmSync(generated, { force: true });
process.exit(r.status ?? 1);
