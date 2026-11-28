/**
 * Password hashing with WebCrypto only (runs in Workers, Node 20+ and browsers).
 *
 * - PBKDF2-SHA-256, 100,000 iterations (the Cloudflare Workers maximum), 16-byte per-user salt.
 * - Pepper: the password is first HMAC-SHA-256'd with a server-side secret (PASSWORD_PEPPER),
 *   so a database leak alone is not enough to brute-force hashes.
 * - Algorithm and iteration count are stored with every hash, so hashes can be upgraded on login.
 *   `pbkdf2-sha256` (no pepper) is only written by the local seed script, which does not know the
 *   Worker's pepper; the Worker rehashes it with the pepper on the first successful login.
 */
import { PASSWORD_MAX } from './constants';

export const PBKDF2_ITERATIONS = 100_000;
export const ALGO_PEPPERED = 'pbkdf2-sha256+hmac-pepper';
export const ALGO_UNPEPPERED = 'pbkdf2-sha256';
/** Hard upper bound on input size checked BEFORE any hashing work (UTF-8 bytes). */
export const PASSWORD_MAX_BYTES = PASSWORD_MAX * 4;

export interface StoredPassword {
  hash: string;
  salt: string;
  algo: string;
  iterations: number;
}

const enc = new TextEncoder();

export function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

export function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function randomBytes(n: number): Uint8Array<ArrayBuffer> {
  const b = new Uint8Array(n);
  crypto.getRandomValues(b);
  return b;
}

/** Returns false when the password is empty or too large to be worth hashing. */
export function passwordInputOk(password: unknown): password is string {
  if (typeof password !== 'string' || password.length === 0) return false;
  if (password.length > PASSWORD_MAX) return false;
  return enc.encode(password).byteLength <= PASSWORD_MAX_BYTES;
}

async function hmacSha256(key: string, data: string): Promise<Uint8Array<ArrayBuffer>> {
  const k = await crypto.subtle.importKey('raw', enc.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(data)));
}

async function pbkdf2(material: Uint8Array<ArrayBuffer>, salt: Uint8Array<ArrayBuffer>, iterations: number) {
  const key = await crypto.subtle.importKey('raw', material, 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256);
  return new Uint8Array(bits);
}

async function derive(password: string, algo: string, salt: Uint8Array<ArrayBuffer>, iterations: number, pepper?: string) {
  if (algo === ALGO_PEPPERED) {
    if (!pepper) throw new Error('PASSWORD_PEPPER is not configured');
    return pbkdf2(await hmacSha256(pepper, password), salt, iterations);
  }
  if (algo === ALGO_UNPEPPERED) return pbkdf2(new Uint8Array(enc.encode(password)), salt, iterations);
  throw new Error(`Unsupported password algorithm: ${algo}`);
}

/** Hash a password. With a pepper the peppered algorithm is used; without one, the unpeppered bootstrap algorithm. */
export async function hashPassword(password: string, pepper?: string, iterations = PBKDF2_ITERATIONS): Promise<StoredPassword> {
  if (!passwordInputOk(password)) throw new Error('Password input rejected');
  const salt = randomBytes(16);
  const algo = pepper ? ALGO_PEPPERED : ALGO_UNPEPPERED;
  const hash = await derive(password, algo, salt, iterations, pepper);
  return { hash: bytesToBase64(hash), salt: bytesToBase64(salt), algo, iterations };
}

function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i]! ^ b[i]!;
  return diff === 0;
}

export async function verifyPassword(password: string, stored: StoredPassword, pepper?: string): Promise<boolean> {
  if (!passwordInputOk(password)) return false;
  if (stored.iterations < 1 || stored.iterations > PBKDF2_ITERATIONS) return false;
  const derived = await derive(password, stored.algo, base64ToBytes(stored.salt), stored.iterations, pepper);
  return timingSafeEqual(derived, base64ToBytes(stored.hash));
}

/** True when a stored hash should be replaced with a fresh peppered one after a successful login. */
export function needsRehash(stored: StoredPassword, pepperAvailable: boolean): boolean {
  if (!pepperAvailable) return false;
  return stored.algo !== ALGO_PEPPERED || stored.iterations !== PBKDF2_ITERATIONS;
}
