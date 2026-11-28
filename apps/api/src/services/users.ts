import {
  ALGO_PEPPERED,
  ALGO_UNPEPPERED,
  PBKDF2_ITERATIONS,
  SESSION_TTL_DAYS,
  hashPassword,
  type StoredPassword,
} from '@carbonseed/shared';
import type { Context } from 'hono';
import { setSessionCookie } from '../lib/cookies';
import { newToken } from '../lib/crypto';
import type { Db } from '../lib/db';
import { ApiError } from '../lib/errors';
import type { AppEnv } from '../types';

export interface UserRow {
  id: string;
  email: string;
  name: string;
  platformRole: 'super_admin' | 'staff' | null;
  locale: string;
  passwordHash: string;
  passwordSalt: string;
  passwordAlgo: string;
  passwordIterations: number;
}

export const publicUser = (u: Pick<UserRow, 'id' | 'email' | 'name' | 'platformRole' | 'locale'>) => ({
  id: u.id,
  email: u.email,
  name: u.name,
  platformRole: u.platformRole,
  locale: u.locale,
});

export const storedPassword = (u: UserRow): StoredPassword => ({
  hash: u.passwordHash,
  salt: u.passwordSalt,
  algo: u.passwordAlgo,
  iterations: u.passwordIterations,
});

/** Pepper is mandatory in production; local dev/test may fall back to a fixed dev pepper. */
export function getPepper(c: Context<AppEnv>): string {
  const p = c.env.PASSWORD_PEPPER;
  if (p) return p;
  if (c.env.APP_ENV === 'production') throw new ApiError(500, 'server_misconfigured', 'Password pepper is not configured.');
  return 'dev-only-pepper';
}

/** Dummy hash used to keep login timing similar when the account does not exist. */
export function dummyStored(peppered: boolean): StoredPassword {
  return {
    hash: btoa(String.fromCharCode(...new Uint8Array(32))),
    salt: btoa(String.fromCharCode(...new Uint8Array(16))),
    algo: peppered ? ALGO_PEPPERED : ALGO_UNPEPPERED,
    iterations: PBKDF2_ITERATIONS,
  };
}

export async function passwordFields(c: Context<AppEnv>, password: string) {
  const pw = await hashPassword(password, getPepper(c));
  return { passwordHash: pw.hash, passwordSalt: pw.salt, passwordAlgo: pw.algo, passwordIterations: pw.iterations };
}

/** Create a session row (only the token's SHA-256 is stored) and set the cookie. */
export async function startSession(c: Context<AppEnv>, db: Db, userId: string): Promise<void> {
  const { token, hash } = await newToken();
  await db.session.create({
    data: {
      userId,
      tokenHash: hash,
      ip: c.get('ip'),
      userAgent: c.req.header('user-agent')?.slice(0, 200) ?? null,
      expiresAt: new Date(Date.now() + SESSION_TTL_DAYS * 86_400_000),
    },
  });
  setSessionCookie(c, token);
}

export async function revokeAllSessions(db: Db, userId: string): Promise<number> {
  const r = await db.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
  return r.count;
}

/** Memberships visible to the user (expired guest access filtered out). */
export async function listMemberships(db: Db, userId: string) {
  const rows = await db.membership.findMany({
    where: { userId },
    include: { company: { select: { id: true, name: true, status: true, isDemo: true } } },
    orderBy: { createdAt: 'asc' },
  });
  const now = new Date();
  return rows
    .filter((m) => !m.expiresAt || m.expiresAt > now)
    .map((m) => ({
      companyId: m.companyId,
      companyName: m.company.name,
      companyStatus: m.company.status,
      isDemo: m.company.isDemo,
      role: m.role,
      expiresAt: m.expiresAt,
    }));
}
