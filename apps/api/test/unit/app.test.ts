import { describe, expect, it } from 'vitest';
import { app } from '../../src/app';
import { testEnv } from './helpers';

const env = testEnv();
const json = (body: unknown, headers: Record<string, string> = {}) => ({
  method: 'POST',
  headers: { 'content-type': 'application/json', ...headers },
  body: JSON.stringify(body),
});

describe('API without a database (tonight’s production state)', () => {
  it('health reports database: not configured', async () => {
    const res = await app.request('/api/health', {}, env);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { status: string; database: string };
    expect(body).toMatchObject({ status: 'ok', database: 'not configured' });
  });

  it('session endpoint returns 200 with a null user', async () => {
    const res = await app.request('/api/auth/session', {}, env);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ user: null, database: 'not configured' });
  });

  it('DB routes return 503 with a clear message', async () => {
    const lead = {
      name: 'Ravi Kumar',
      company: 'Kumar Wires',
      city: 'Kanpur',
      sector: 'wire',
      phone: '9876543210',
      email: 'ravi@example.com',
      needs: ['cbam'],
    };
    for (const [path, init] of [
      ['/api/leads', json(lead)],
      ['/api/auth/login', json({ email: 'a@b.co', password: 'x' })],
      ['/api/c/some-company', {}],
      ['/api/admin/overview', {}],
    ] as const) {
      const res = await app.request(path, init, env);
      expect(res.status, path).toBe(503);
      const body = (await res.json()) as { error: string; message: string };
      expect(body.error).toBe('database_not_configured');
      expect(body.message).toMatch(/db:setup/);
    }
  });

  it('logout works without a database', async () => {
    const res = await app.request('/api/auth/logout', { method: 'POST' }, env);
    expect(res.status).toBe(200);
  });

  it('unknown routes are JSON 404s', async () => {
    const res = await app.request('/api/nope', {}, env);
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ error: 'not_found' });
  });

  it('sets security headers and no-store caching', async () => {
    const res = await app.request('/api/health', {}, env);
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('x-request-id')).toBeTruthy();
  });

  it('blocks cross-origin unsafe requests', async () => {
    const res = await app.request('/api/leads', json({}, { origin: 'https://evil.example' }), env);
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ error: 'bad_origin' });
  });

  it('allows same-origin and configured-origin requests past the origin check', async () => {
    const res = await app.request('/api/auth/logout', { method: 'POST', headers: { origin: 'http://localhost:4174' } }, env);
    expect(res.status).toBe(200);
  });

  it('production refuses localhost origins', async () => {
    const prod = testEnv({ APP_ENV: 'production', APP_ORIGIN: 'https://carbonseed.pages.dev' });
    const res = await app.request('/api/auth/logout', { method: 'POST', headers: { origin: 'http://localhost:5173' } }, prod);
    expect(res.status).toBe(403);
  });
});
