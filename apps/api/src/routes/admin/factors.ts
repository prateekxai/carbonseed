import { factorSchema, parseIsoDate } from '@carbonseed/shared';
import { Hono } from 'hono';
import { actor, appendAudit } from '../../lib/audit';
import { conflict, notFound } from '../../lib/errors';
import { v } from '../../lib/validate';
import { requirePlatform } from '../../middleware/auth';
import type { AppEnv } from '../../types';

/** Emission factor library: versioned values with source, URL and validity. */
export const adminFactorRoutes = new Hono<AppEnv>()
  .get('/', async (c) => {
    const db = c.get('db')!;
    const factors = await db.emissionFactor.findMany({ orderBy: [{ key: 'asc' }, { validFrom: 'desc' }, { createdAt: 'desc' }] });
    const used = await db.$queryRaw<{ id: string }[]>`
      SELECT DISTINCT f->>'id' AS id FROM calculation_runs, jsonb_array_elements("factorVersions") AS f`;
    const usedIds = new Set(used.map((u) => u.id));
    return c.json(factors.map((f) => ({ ...f, usedInRuns: usedIds.has(f.id) })));
  })

  .post('/', requirePlatform('factor.manage'), v('json', factorSchema), async (c) => {
    const db = c.get('db')!;
    const input = c.req.valid('json');
    if (await db.emissionFactor.findUnique({ where: { key_version: { key: input.key, version: input.version } }, select: { id: true } })) {
      throw conflict('version_exists', `Version ${input.version} of ${input.key} already exists.`);
    }
    const f = await db.$transaction(async (tx) => {
      const f = await tx.emissionFactor.create({
        data: {
          ...input,
          sourceUrl: input.sourceUrl ?? null,
          validFrom: parseIsoDate(input.validFrom),
          validTo: input.validTo ? parseIsoDate(input.validTo) : null,
          isPlaceholder: input.value === null,
          isDemo: false,
          notes: input.notes ?? null,
          createdById: c.get('auth')!.user.id,
        },
      });
      await appendAudit(tx, { ...actor(c), companyId: null, action: 'factor.created', entityType: 'emission_factor', entityId: f.id, data: { key: f.key, version: f.version, value: f.value, unit: f.unit, source: f.sourceName } });
      return f;
    });
    return c.json(f, 201);
  })

  /** Edit a factor version. Versions already used by a calculation run are immutable — add a new version instead. */
  .patch('/:id', requirePlatform('factor.manage'), v('json', factorSchema.partial()), async (c) => {
    const db = c.get('db')!;
    const id = c.req.param('id');
    const input = c.req.valid('json');
    const existing = await db.emissionFactor.findUnique({ where: { id } });
    if (!existing) throw notFound('factor');
    if (existing.isDemo) throw conflict('demo_factor', 'Demo factors cannot be edited.');
    const used = await db.$queryRaw<{ n: number }[]>`
      SELECT count(*)::int AS n FROM calculation_runs, jsonb_array_elements("factorVersions") AS f WHERE f->>'id' = ${id}`;
    if ((used[0]?.n ?? 0) > 0) throw conflict('factor_in_use', 'This version is used by a calculation run. Create a new version instead.');
    const { validFrom, validTo, ...rest } = input;
    const f = await db.$transaction(async (tx) => {
      const f = await tx.emissionFactor.update({
        where: { id },
        data: {
          ...rest,
          ...(validFrom ? { validFrom: parseIsoDate(validFrom) } : {}),
          ...(validTo !== undefined ? { validTo: validTo ? parseIsoDate(validTo) : null } : {}),
          ...(rest.value !== undefined ? { isPlaceholder: rest.value === null } : {}),
        },
      });
      await appendAudit(tx, {
        ...actor(c),
        companyId: null,
        action: 'factor.updated',
        entityType: 'emission_factor',
        entityId: id,
        data: { key: f.key, version: f.version, before: { value: existing.value, sourceName: existing.sourceName }, after: { value: f.value, sourceName: f.sourceName } },
      });
      return f;
    });
    return c.json(f);
  });
