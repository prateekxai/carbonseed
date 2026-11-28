import { Hono } from 'hono';
import type { AppEnv } from '../types';

export const healthRoutes = new Hono<AppEnv>().get('/', async (c) => {
  const db = c.get('db');
  let database: 'not configured' | 'ok' | 'error' = 'not configured';
  if (db) {
    try {
      await db.$queryRaw`SELECT 1`;
      database = 'ok';
    } catch {
      database = 'error';
    }
  }
  return c.json({
    status: 'ok' as const,
    service: 'carbonseed-api',
    database,
    environment: c.env.APP_ENV,
    time: new Date().toISOString(),
  });
});
