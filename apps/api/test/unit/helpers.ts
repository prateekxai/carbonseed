import type { Env } from '../../src/env';

/** Minimal env for exercising the app in Node without Cloudflare bindings or a database. */
export function testEnv(overrides: Partial<Env> = {}): Env {
  return {
    APP_ENV: 'test',
    APP_ORIGIN: 'http://localhost:4174',
    FILES: {} as R2Bucket,
    JOBS: { send: async () => undefined } as unknown as Queue<{ jobId: string }>,
    SESSION_SECRET: 'unit-test-secret',
    PASSWORD_PEPPER: 'unit-test-pepper',
    ...overrides,
  };
}
