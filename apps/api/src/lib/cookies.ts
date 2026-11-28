import { SESSION_COOKIE, SESSION_TTL_DAYS } from '@carbonseed/shared';
import type { Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { AppEnv } from '../types';

/**
 * Session cookie: HttpOnly, Secure, SameSite=Lax, Path=/, host-only (no Domain attribute), so the browser
 * scopes it to exactly the host that set it (carbonseed.pages.dev in production).
 */
export function setSessionCookie(c: Context<AppEnv>, token: string) {
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    secure: true,
    sameSite: 'Lax',
    path: '/',
    maxAge: SESSION_TTL_DAYS * 86_400,
  });
}

export function clearSessionCookie(c: Context<AppEnv>) {
  deleteCookie(c, SESSION_COOKIE, { path: '/', secure: true, httpOnly: true, sameSite: 'Lax' });
}

export function readSessionCookie(c: Context<AppEnv>): string | undefined {
  const v = getCookie(c, SESSION_COOKIE);
  return v && v.length <= 128 ? v : undefined;
}
