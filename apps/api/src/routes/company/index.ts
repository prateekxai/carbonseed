import { Hono } from 'hono';
import { requireAuth } from '../../middleware/auth';
import { requireCompany } from '../../middleware/company';
import type { AppEnv } from '../../types';
import { calcRoutes } from './calc';
import { companyCoreRoutes } from './core';
import { documentRoutes } from './documents';
import { recordRoutes } from './records';
import { reviewRoutes } from './review';
import { teamRoutes } from './team';

/** /api/c/:companyId — everything a company workspace needs, always scoped by membership. */
export const companyRoutes = new Hono<AppEnv>()
  .use('*', requireAuth, requireCompany)
  .route('/', companyCoreRoutes)
  .route('/', teamRoutes)
  .route('/', documentRoutes)
  .route('/', reviewRoutes)
  .route('/', calcRoutes)
  .route('/', recordRoutes);
