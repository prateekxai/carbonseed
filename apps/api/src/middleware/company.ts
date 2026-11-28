import { can, isGuestRole, platformCan, type CompanyAction, type CompanyRole } from '@carbonseed/shared';
import type { Context } from 'hono';
import { createMiddleware } from 'hono/factory';
import { appendAudit } from '../lib/audit';
import { ApiError, dbNotConfigured, forbidden, notFound } from '../lib/errors';
import type { AppEnv, CompanyContext } from '../types';
import { getAuth } from './auth';

const ACTIVE_STATUSES = new Set(['lead', 'pilot', 'active', 'paused']);

/**
 * Resolves /api/c/:companyId into c.var.company. Every company query is scoped by this membership.
 * - members: their role (guests also carry a site + period scope and an expiry)
 * - platform users without membership: read-only "view as company"; every request is audit-logged
 * - anyone else: 404 (existence is not revealed)
 */
export const requireCompany = createMiddleware<AppEnv>(async (c, next) => {
  const db = c.get('db');
  if (!db) throw dbNotConfigured();
  const auth = getAuth(c);
  const companyId = c.req.param('companyId');
  if (!companyId || companyId.length > 64) throw notFound('company');

  const membership = await db.membership.findUnique({
    where: { userId_companyId: { userId: auth.user.id, companyId } },
    include: { company: { select: { id: true, name: true, status: true, isDemo: true, settings: true } } },
  });

  let ctx: CompanyContext;
  if (membership) {
    if (membership.expiresAt && membership.expiresAt < new Date()) {
      throw new ApiError(403, 'access_expired', 'Your guest access to this company has expired.');
    }
    ctx = {
      companyId,
      company: membership.company,
      role: membership.role as CompanyRole,
      platformRole: auth.user.platformRole,
      viewAs: false,
      scope: {
        siteId: isGuestRole(membership.role as CompanyRole) ? membership.siteId : null,
        periodStart: isGuestRole(membership.role as CompanyRole) ? membership.periodStart : null,
        periodEnd: isGuestRole(membership.role as CompanyRole) ? membership.periodEnd : null,
      },
    };
  } else if (auth.user.platformRole) {
    const company = await db.company.findUnique({
      where: { id: companyId },
      select: { id: true, name: true, status: true, isDemo: true, settings: true },
    });
    if (!company) throw notFound('company');
    ctx = {
      companyId,
      company,
      role: null,
      platformRole: auth.user.platformRole,
      viewAs: true,
      scope: { siteId: null, periodStart: null, periodEnd: null },
    };
    await db.$transaction((tx) =>
      appendAudit(tx, {
        companyId,
        actorUserId: auth.user.id,
        actorRole: auth.user.platformRole,
        action: 'admin.view_as',
        entityType: 'company',
        entityId: companyId,
        data: { method: c.req.method, path: new URL(c.req.url).pathname },
        ip: c.get('ip'),
      }),
    );
  } else {
    throw notFound('company');
  }

  // Pending / rejected companies: only the bare company record is readable until a super_admin approves.
  if (!ACTIVE_STATUSES.has(ctx.company.status) && !ctx.viewAs) {
    const path = new URL(c.req.url).pathname.replace(/\/+$/, '');
    const isRoot = path.endsWith(`/c/${companyId}`) && c.req.method === 'GET';
    if (!isRoot) throw new ApiError(403, 'company_pending', 'Your company is waiting for approval by the Carbonseed team.');
  }

  c.set('company', ctx);
  await next();
});

export function allowed(ctx: CompanyContext, action: CompanyAction): boolean {
  if (ctx.role) return can(ctx.role, action);
  if (ctx.viewAs && ctx.platformRole) return platformCan(ctx.platformRole, action);
  return false;
}

/** Route guard for a company action. */
export const requirePermission = (action: CompanyAction) =>
  createMiddleware<AppEnv>(async (c, next) => {
    if (!allowed(c.get('company'), action)) {
      throw forbidden(c.get('company').viewAs ? 'View-as mode is read-only.' : undefined);
    }
    await next();
  });

/** Prisma where-fragment applying a guest's site + period scope to period-bearing rows. */
export function scopeWhere(c: Context<AppEnv>): { siteId?: string; periodStart?: { gte: Date }; periodEnd?: { lte: Date } } {
  const { scope } = c.get('company');
  const w: { siteId?: string; periodStart?: { gte: Date }; periodEnd?: { lte: Date } } = {};
  if (scope.siteId) w.siteId = scope.siteId;
  if (scope.periodStart) w.periodStart = { gte: scope.periodStart };
  if (scope.periodEnd) w.periodEnd = { lte: scope.periodEnd };
  return w;
}

/** Site-only scope for rows without a period (documents, compliance records). */
export function siteScope(c: Context<AppEnv>): { siteId?: string } {
  const { scope } = c.get('company');
  return scope.siteId ? { siteId: scope.siteId } : {};
}
