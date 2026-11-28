import type { AppType } from '@carbonseed/api';
import { hc } from 'hono/client';

/** Typed Hono RPC client. Same origin: the Pages Function (prod) or Vite proxy (dev) forwards /api to the Worker. */
export const client = hc<AppType>('/', { init: { credentials: 'same-origin' } });
export const api = client.api;

export interface Issue {
  path: string;
  message: string;
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly issues: Issue[] = [],
  ) {
    super(message);
  }
}

type JsonResponse = { ok: boolean; status: number; json(): Promise<unknown> };

/** Await a typed RPC call; throw ApiError on non-2xx. */
export async function call<R extends JsonResponse>(p: Promise<R>): Promise<Awaited<ReturnType<R['json']>>> {
  let res: R;
  try {
    res = await p;
  } catch {
    throw new ApiError(0, 'network', 'Network error');
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string; message?: string; details?: Issue[] };
    throw new ApiError(res.status, body.error ?? 'error', body.message ?? `HTTP ${res.status}`, Array.isArray(body.details) ? body.details : []);
  }
  return (await res.json()) as Awaited<ReturnType<R['json']>>;
}

/** Raw fetch for endpoints that take multipart bodies (uploads). */
export async function postForm<T>(url: string, form: FormData): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { method: 'POST', body: form, credentials: 'same-origin' });
  } catch {
    throw new ApiError(0, 'network', 'Network error');
  }
  const body = (await res.json().catch(() => ({}))) as T & { error?: string; message?: string; details?: Issue[] };
  if (!res.ok) throw new ApiError(res.status, body.error ?? 'error', body.message ?? `HTTP ${res.status}`, body.details ?? []);
  return body;
}
