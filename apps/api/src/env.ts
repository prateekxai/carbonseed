import type { JobMessage } from './queue/messages';

/** Worker bindings. Kept as an explicit module type (not a generated global) so the web app can import AppType. */
export interface Env {
  APP_ENV: 'production' | 'development' | 'test';
  APP_ORIGIN: string;

  // database: Hyperdrive in production (added by `npm run cf:connect-db`), DATABASE_URL locally
  HYPERDRIVE?: Hyperdrive;
  DATABASE_URL?: string;

  /** Private R2 bucket. Optional so the Worker can run before R2 is enabled on the account. */
  FILES?: R2Bucket;
  JOBS: Queue<JobMessage>;

  RL_AUTH_IP?: RateLimit;
  RL_AUTH_ACCOUNT?: RateLimit;
  RL_FORM_IP?: RateLimit;

  // secrets
  PASSWORD_PEPPER?: string;
  SESSION_SECRET?: string;
}
