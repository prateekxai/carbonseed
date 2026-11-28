import { Hono } from 'hono';
import { ApiError } from './lib/errors';
import { loadSession } from './middleware/auth';
import { baseContext, originCheck } from './middleware/context';
import { adminRoutes } from './routes/admin/index';
import { authRoutes } from './routes/auth';
import { fileRoutes } from './routes/files';
import { companyRoutes } from './routes/company/index';
import { healthRoutes } from './routes/health';
import { inviteRoutes } from './routes/invites';
import { leadRoutes } from './routes/leads';
import type { AppEnv } from './types';

const routes = new Hono<AppEnv>()
  .basePath('/api')
  .use('*', baseContext, originCheck, loadSession)
  .route('/health', healthRoutes)
  .route('/auth', authRoutes)
  .route('/leads', leadRoutes)
  .route('/invites', inviteRoutes)
  .route('/files', fileRoutes)
  .route('/c/:companyId', companyRoutes)
  .route('/admin', adminRoutes);

routes.notFound((c) => c.json({ error: 'not_found', message: 'No such API route.' }, 404));

routes.onError((err, c) => {
  if (err instanceof ApiError) {
    return c.json({ error: err.code, message: err.message, ...(err.details ? { details: err.details } : {}) }, err.status);
  }
  // Prisma "record not found" (findUniqueOrThrow / update on missing row)
  if (typeof err === 'object' && err && 'code' in err && (err as { code?: string }).code === 'P2025') {
    return c.json({ error: 'not_found', message: 'Not found.' }, 404);
  }
  console.error(JSON.stringify({ level: 'error', requestId: c.get('requestId'), path: c.req.path, message: err.message, stack: err.stack }));
  return c.json({ error: 'internal_error', message: 'Something went wrong. Please try again.', requestId: c.get('requestId') }, 500);
});

export const app = routes;
export type AppType = typeof routes;
