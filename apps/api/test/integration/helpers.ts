import pg from 'pg';

export const API = process.env.API_URL ?? 'http://127.0.0.1:8788';
export const ADMIN = { email: process.env.E2E_ADMIN_EMAIL ?? '', password: process.env.E2E_ADMIN_PASSWORD ?? '' };
export const DEMO_PASSWORD = process.env.E2E_DEMO_PASSWORD ?? '';
export const DB_URL = process.env.TEST_DATABASE_URL ?? '';

export const ready = Boolean(process.env.API_URL && process.env.TEST_DATABASE_URL);

/** Minimal HTTP client that keeps the session cookie like a browser would. */
export class Client {
  cookie = '';
  ip: string;
  constructor(ip = `10.0.0.${Math.floor(Math.random() * 250) + 2}`) {
    this.ip = ip;
  }
  async req(method: string, path: string, body?: unknown, extra: RequestInit = {}) {
    const headers: Record<string, string> = { 'cf-connecting-ip': this.ip, ...(extra.headers as Record<string, string>) };
    if (this.cookie) headers.cookie = this.cookie;
    let payload: BodyInit | undefined;
    if (body instanceof FormData) payload = body;
    else if (body !== undefined) {
      headers['content-type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    const res = await fetch(`${API}${path}`, { ...extra, method, headers, body: payload, redirect: 'manual' });
    const set = res.headers.getSetCookie?.() ?? [];
    for (const c of set) {
      const [pair] = c.split(';');
      if (pair!.startsWith('cs_session=')) this.cookie = pair!.endsWith('=') ? '' : pair!;
    }
    const text = await res.text();
    let json: unknown;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = text;
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- test helper: responses are asserted structurally
    return { status: res.status, json: json as any, headers: res.headers, raw: text };
  }
  get = (p: string) => this.req('GET', p);
  post = (p: string, b?: unknown) => this.req('POST', p, b ?? {});
  patch = (p: string, b?: unknown) => this.req('PATCH', p, b ?? {});
  async login(email: string, password: string) {
    const r = await this.post('/api/auth/login', { email, password });
    if (r.status !== 200) throw new Error(`login ${email} failed: ${r.status} ${JSON.stringify(r.json)}`);
    return r.json;
  }
}

export async function sql<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
  const c = new pg.Client({ connectionString: DB_URL });
  await c.connect();
  try {
    return (await c.query(text, params)).rows as T[];
  } finally {
    await c.end();
  }
}

export async function companyId(name: string): Promise<string> {
  const rows = await sql<{ id: string }>('SELECT id FROM companies WHERE name = $1', [name]);
  if (!rows[0]) throw new Error(`company ${name} not found`);
  return rows[0].id;
}

/** Poll a job until it finishes. */
export async function waitForJob(client: Client, company: string, jobId: string, timeoutMs = 60_000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const r = await client.get(`/api/c/${company}/jobs/${jobId}`);
    if (r.json?.status === 'succeeded' || r.json?.status === 'failed') return r.json;
    await new Promise((res) => setTimeout(res, 750));
  }
  throw new Error(`job ${jobId} did not finish`);
}

/** A unique, valid tiny PDF (unique bytes => unique SHA-256, so duplicate detection never trips). */
export function uniquePdf(label: string): Blob {
  const body = `%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\n% ${label} ${Date.now()} ${Math.random()}\ntrailer<<>>\n%%EOF\n`;
  return new Blob([body], { type: 'application/pdf' });
}

export function upload(file: Blob, filename: string, fields: Record<string, string>): FormData {
  const fd = new FormData();
  fd.set('file', file, filename);
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}
