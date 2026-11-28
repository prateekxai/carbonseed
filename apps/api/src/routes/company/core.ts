import { companySettingsSchema, productSchema, siteSchema } from '@carbonseed/shared';
import { Hono } from 'hono';
import { actor, appendAudit } from '../../lib/audit';
import { notFound } from '../../lib/errors';
import { v } from '../../lib/validate';
import { allowed, requirePermission } from '../../middleware/company';
import type { AppEnv } from '../../types';

/** Company profile, settings, sites and products. Mounted under /api/c/:companyId. */
export const companyCoreRoutes = new Hono<AppEnv>()
  .get('/', async (c) => {
    const db = c.get('db')!;
    const ctx = c.get('company');
    const company = await db.company.findUniqueOrThrow({
      where: { id: ctx.companyId },
      include: {
        sites: { orderBy: { createdAt: 'asc' } },
        products: { orderBy: [{ isMain: 'desc' }, { createdAt: 'asc' }] },
      },
    });
    const sites = ctx.scope.siteId ? company.sites.filter((s) => s.id === ctx.scope.siteId) : company.sites;
    const permissions = (
      [
        'company.settings.write',
        'team.manage',
        'document.upload',
        'manual.create',
        'review.decide',
        'activity.correct',
        'calc.run',
        'calc.review',
        'calc.lock',
        'report.generate',
        'compliance.write',
      ] as const
    ).filter((a) => allowed(ctx, a));
    return c.json({
      id: company.id,
      name: company.name,
      legalName: company.legalName,
      gstin: company.gstin,
      city: company.city,
      state: company.state,
      sector: company.sector,
      status: company.status,
      plan: company.plan,
      pilotEndDate: company.pilotEndDate,
      isDemo: company.isDemo,
      settings: companySettingsSchema.parse(company.settings ?? {}),
      sites,
      products: company.products,
      access: {
        role: ctx.role,
        viewAs: ctx.viewAs,
        platformRole: ctx.platformRole,
        scope: ctx.scope,
        permissions,
      },
    });
  })

  .patch('/settings', requirePermission('company.settings.write'), v('json', companySettingsSchema), async (c) => {
    const db = c.get('db')!;
    const { companyId } = c.get('company');
    const settings = c.req.valid('json');
    await db.$transaction(async (tx) => {
      await tx.company.update({ where: { id: companyId }, data: { settings } });
      await appendAudit(tx, { ...actor(c), companyId, action: 'company.settings_updated', entityType: 'company', entityId: companyId, data: settings });
    });
    return c.json({ ok: true, settings });
  })

  .post('/sites', requirePermission('company.settings.write'), v('json', siteSchema), async (c) => {
    const db = c.get('db')!;
    const { companyId } = c.get('company');
    const input = c.req.valid('json');
    const site = await db.$transaction(async (tx) => {
      const site = await tx.site.create({ data: { companyId, ...input, contractDemandKva: input.contractDemandKva ?? null } });
      await appendAudit(tx, { ...actor(c), companyId, action: 'site.created', entityType: 'site', entityId: site.id, data: input });
      return site;
    });
    return c.json(site, 201);
  })

  .patch('/sites/:siteId', requirePermission('company.settings.write'), v('json', siteSchema.partial()), async (c) => {
    const db = c.get('db')!;
    const { companyId } = c.get('company');
    const siteId = c.req.param('siteId');
    const input = c.req.valid('json');
    const existing = await db.site.findFirst({ where: { id: siteId, companyId } });
    if (!existing) throw notFound('site');
    const site = await db.$transaction(async (tx) => {
      const site = await tx.site.update({ where: { id: siteId }, data: input });
      await appendAudit(tx, { ...actor(c), companyId, action: 'site.updated', entityType: 'site', entityId: siteId, data: input });
      return site;
    });
    return c.json(site);
  })

  .post('/products', requirePermission('company.settings.write'), v('json', productSchema), async (c) => {
    const db = c.get('db')!;
    const { companyId } = c.get('company');
    const input = c.req.valid('json');
    const product = await db.$transaction(async (tx) => {
      if (input.isMain) await tx.product.updateMany({ where: { companyId }, data: { isMain: false } });
      const product = await tx.product.create({ data: { companyId, ...input, hsnCode: input.hsnCode ?? null } });
      await appendAudit(tx, { ...actor(c), companyId, action: 'product.created', entityType: 'product', entityId: product.id, data: input });
      return product;
    });
    return c.json(product, 201);
  })

  .patch('/products/:productId', requirePermission('company.settings.write'), v('json', productSchema.partial()), async (c) => {
    const db = c.get('db')!;
    const { companyId } = c.get('company');
    const productId = c.req.param('productId');
    const input = c.req.valid('json');
    if (!(await db.product.findFirst({ where: { id: productId, companyId }, select: { id: true } }))) throw notFound('product');
    const product = await db.$transaction(async (tx) => {
      if (input.isMain) await tx.product.updateMany({ where: { companyId }, data: { isMain: false } });
      const product = await tx.product.update({ where: { id: productId }, data: input });
      await appendAudit(tx, { ...actor(c), companyId, action: 'product.updated', entityType: 'product', entityId: productId, data: input });
      return product;
    });
    return c.json(product);
  });
