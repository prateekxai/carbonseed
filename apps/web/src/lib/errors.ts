import type { Dict } from '../i18n/en';
import { ApiError } from './api';

/** Human message for an error, in the current language when we know the code. */
export function errorText(t: Dict, err: unknown): string {
  if (err instanceof ApiError) {
    const known = (t.errors as Record<string, unknown>)[err.code];
    if (typeof known === 'string') return known;
    if (err.code === 'network') return t.errors.network;
    if (err.status === 403 && err.code === 'forbidden') return t.errors.forbidden;
    return err.message || t.errors.generic;
  }
  return t.errors.generic;
}

/** Translate a zod issue message (we use codes like 'invalid_email' in shared schemas). */
export function fieldError(t: Dict, message: string | undefined): string | undefined {
  if (!message) return undefined;
  const known = (t.errors as Record<string, unknown>)[message];
  if (typeof known === 'string') return known;
  if (/expected string|received undefined|Required/i.test(message)) return t.errors.required;
  return message;
}
