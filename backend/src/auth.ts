import bcrypt from 'bcryptjs';
import { sign, verify } from 'hono/jwt';
import type { Context, MiddlewareHandler } from 'hono';
import { db, HttpError, Sql } from './db';
import type { AppEnv, Env, FactoryRow, Role, UserRow } from './types';
import { iso } from './time';

// ---------------------------------------------------------------------------
// Passwords. New hashes use PBKDF2-SHA256 (WebCrypto, cheap enough for Workers).
// Hashes created by the old FastAPI backend are bcrypt; they are still accepted and are
// upgraded to PBKDF2 on the next successful login.
// ---------------------------------------------------------------------------
const PBKDF2_ITERATIONS = 100_000;
const enc = new TextEncoder();
const b64 = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b)));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function pbkdf2(password: string, salt: Uint8Array, iterations: number): Promise<ArrayBuffer> {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  return crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256);
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2_sha256$${PBKDF2_ITERATIONS}$${b64(salt)}$${b64(await pbkdf2(password, salt, PBKDF2_ITERATIONS))}`;
}

function safeEqual(a: Uint8Array, b: Uint8Array) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a[i] ^ b[i];
  return r === 0;
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  if (hash.startsWith('pbkdf2_sha256$')) {
    const [, it, salt, digest] = hash.split('$');
    const got = new Uint8Array(await pbkdf2(password, unb64(salt), Number(it)));
    return safeEqual(got, unb64(digest));
  }
  if (hash.startsWith('$2')) return bcrypt.compareSync(password, hash);
  return false;
}

export const needsRehash = (hash: string) => !hash.startsWith(`pbkdf2_sha256$${PBKDF2_ITERATIONS}$`);

// ---------------------------------------------------------------------------
// JWT (HS256, same claims as the FastAPI version: sub = email, role, exp)
// ---------------------------------------------------------------------------
export async function createToken(env: Env, user: UserRow): Promise<string> {
  const minutes = Number(env.ACCESS_TOKEN_EXPIRE_MINUTES || 1440);
  return sign({ sub: user.email, role: user.role, exp: Math.floor(Date.now() / 1000) + minutes * 60 }, env.SECRET_KEY, 'HS256');
}

// ---------------------------------------------------------------------------
// Users
// ---------------------------------------------------------------------------
export const USER_COLS = `id, email, full_name, lower(role::text) AS role, factory_id, is_active, created_at`;

export function userOut(u: UserRow) {
  return {
    id: u.id, email: u.email, full_name: u.full_name, role: u.role, factory_id: u.factory_id,
    is_active: !!u.is_active, created_at: iso(u.created_at),
  };
}

export const roleEnum = (r: Role) => r.toUpperCase();

/** Bearer-token auth: loads the active user into c.var.user. */
export const requireUser: MiddlewareHandler<AppEnv> = async (c, next) => {
  const header = c.req.header('Authorization') || '';
  if (!header.toLowerCase().startsWith('bearer ')) throw new HttpError(403, 'Not authenticated');
  let email: string | undefined;
  try {
    const payload = await verify(header.slice(7).trim(), c.env.SECRET_KEY, 'HS256');
    email = payload.sub as string | undefined;
  } catch {
    throw new HttpError(401, 'Could not validate credentials');
  }
  if (!email) throw new HttpError(401, 'Could not validate credentials');
  const user = await db(c.env).one<UserRow>(`SELECT ${USER_COLS} FROM users WHERE email = $1`, [email]);
  if (!user) throw new HttpError(401, 'Could not validate credentials');
  if (!user.is_active) throw new HttpError(400, 'Inactive user');
  c.set('user', user);
  await next();
};

// ---------------------------------------------------------------------------
// Access helpers (the two panels: super admin / industry)
// ---------------------------------------------------------------------------
export const FACTORY_COLS = `id, name, location, industry, contact_email, contact_phone, cto_number, pcb_category,
  annual_co2_limit_t, daily_threshold_pct, weekly_threshold_pct, monthly_threshold_pct, simulation_enabled, created_at`;

export function requireManager(user: UserRow) {
  if (user.role !== 'admin' && user.role !== 'factory_owner') {
    throw new HttpError(403, 'Only the industry owner or super admin can do this');
  }
}

export function requireAdmin(user: UserRow) {
  if (user.role !== 'admin') throw new HttpError(403, 'Super admin only');
}

/** Super admin may target any factory (factory_id required); everyone else gets their own. */
export async function resolveFactory(sql: Sql, user: UserRow, factoryId: number | null | undefined): Promise<FactoryRow> {
  let fid: number;
  if (user.role === 'admin') {
    if (!factoryId) throw new HttpError(400, 'factory_id is required for super admin');
    fid = factoryId;
  } else {
    if (!user.factory_id) throw new HttpError(403, 'Your account is not linked to an industry yet');
    fid = user.factory_id;
  }
  const f = await sql.one<FactoryRow>(`SELECT ${FACTORY_COLS} FROM factories WHERE id = $1`, [fid]);
  if (!f) throw new HttpError(404, 'Factory not found');
  return f;
}

export function checkDeviceAccess(user: UserRow, device: { factory_id: number }) {
  if (user.role !== 'admin' && device.factory_id !== user.factory_id) throw new HttpError(403, 'Not authorized for this node');
}

/** Optional integer query param. */
export function qInt(c: Context, name: string): number | null {
  const v = c.req.query(name);
  if (v === undefined || v === '') return null;
  const n = Number(v);
  if (!Number.isInteger(n)) throw new HttpError(422, `${name} must be an integer`);
  return n;
}

export async function body<T = any>(c: Context): Promise<T> {
  try {
    return (await c.req.json()) as T;
  } catch {
    throw new HttpError(422, 'Request body must be JSON');
  }
}
