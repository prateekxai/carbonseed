import type { CompanyRole, PlatformRole } from '@carbonseed/shared';
import type { Env } from './env';
import type { Db } from './lib/db';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  platformRole: PlatformRole | null;
  locale: string;
}

export interface AuthContext {
  user: AuthUser;
  sessionId: string;
}

export interface GuestScope {
  siteId: string | null;
  periodStart: Date | null;
  periodEnd: Date | null;
}

export interface CompanyContext {
  companyId: string;
  company: { id: string; name: string; status: string; isDemo: boolean; settings: unknown };
  /** Company role when the user is a member; null when a platform user is viewing as the company. */
  role: CompanyRole | null;
  platformRole: PlatformRole | null;
  viewAs: boolean;
  scope: GuestScope;
}

export interface AppEnv {
  Bindings: Env;
  Variables: {
    requestId: string;
    ip: string;
    db: Db | null;
    auth: AuthContext | null;
    company: CompanyContext;
  };
}
