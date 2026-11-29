import { Hono } from 'hono';
import { requirePlatform } from '../../middleware/auth';
import type { AppEnv } from '../../types';
import { adminCompanyRoutes, adminUserRoutes } from './companies';
import { adminFactorRoutes } from './factors';
import { adminLeadRoutes } from './leads';
import { adminOpsRoutes } from './ops';

/** /api/admin — platform users only (super_admin, staff). */
export const adminRoutes = new Hono<AppEnv>()
  .use('*', requirePlatform('admin.read'))
  .route('/', adminOpsRoutes)
  .route('/leads', adminLeadRoutes)
  .route('/companies', adminCompanyRoutes)
  .route('/users', adminUserRoutes)
  .route('/factors', adminFactorRoutes);
