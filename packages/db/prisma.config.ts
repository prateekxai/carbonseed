import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config as loadEnv } from 'dotenv';
import { defineConfig } from 'prisma/config';

const here = path.dirname(fileURLToPath(import.meta.url));
// Prisma 7 does not load .env automatically. Values already in the environment win.
loadEnv({ path: path.resolve(here, '../../.env'), quiet: true });

// `prisma generate` needs no database; a placeholder keeps it working in CI.
// scripts/setup.ts refuses to run migrations when DATABASE_URL is missing.
const PLACEHOLDER = 'postgresql://placeholder:placeholder@127.0.0.1:1/placeholder';

export default defineConfig({
  schema: path.join(here, 'prisma/schema.prisma'),
  migrations: {
    path: path.join(here, 'prisma/migrations'),
  },
  datasource: {
    url: process.env.DATABASE_URL || PLACEHOLDER,
  },
});
