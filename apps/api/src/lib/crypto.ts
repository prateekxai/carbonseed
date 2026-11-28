import { randomBytes, sha256Hex } from '@carbonseed/shared';

const enc = new TextEncoder();

export function base64url(bytes: Uint8Array): string {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Random 32-byte token (base64url) and its SHA-256 hex digest. Only the digest is ever stored. */
export async function newToken(): Promise<{ token: string; hash: string }> {
  const token = base64url(randomBytes(32));
  return { token, hash: await sha256Hex(token) };
}

export const hashToken = (token: string) => sha256Hex(token);

async function hmacKey(secret: string) {
  return crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

export async function hmacSign(secret: string, data: string): Promise<string> {
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(secret), enc.encode(data));
  return base64url(new Uint8Array(sig));
}

export async function hmacVerify(secret: string, data: string, signature: string): Promise<boolean> {
  const expected = await hmacSign(secret, data);
  if (expected.length !== signature.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
  return diff === 0;
}

/**
 * Short-lived signed URL for a private R2 object, served by GET /api/files/:id.
 * Signature covers the resource id, purpose, and expiry, keyed with SESSION_SECRET.
 */
export async function signFileUrl(secret: string, kind: 'document' | 'report', id: string, ttlSeconds: number, fileIndex = 0): Promise<string> {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const payload = `${kind}:${id}:${fileIndex}:${exp}`;
  const sig = await hmacSign(secret, payload);
  return `/api/files/${kind}/${encodeURIComponent(id)}?i=${fileIndex}&exp=${exp}&sig=${sig}`;
}

export async function verifyFileSignature(
  secret: string,
  kind: string,
  id: string,
  fileIndex: number,
  exp: number,
  sig: string,
): Promise<boolean> {
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) return false;
  return hmacVerify(secret, `${kind}:${id}:${fileIndex}:${exp}`, sig);
}
