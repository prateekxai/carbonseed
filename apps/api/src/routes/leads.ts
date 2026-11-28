import { leadSchema } from '@carbonseed/shared';
import { Hono } from 'hono';
import { appendAudit } from '../lib/audit';
import { tooManyRequests } from '../lib/errors';
import { rateLimit } from '../lib/ratelimit';
import { v } from '../lib/validate';
import { requireDb } from '../middleware/context';
import type { AppEnv } from '../types';

/** Public /pilot form submissions. */
export const leadRoutes = new Hono<AppEnv>().post('/', requireDb, v('json', leadSchema), async (c) => {
  const db = c.get('db')!;
  const input = c.req.valid('json');
  const ip = c.get('ip');
  if (!(await rateLimit(c.env, db, 'RL_FORM_IP', `pilot:${ip}`))) throw tooManyRequests();
  if (!(await rateLimit(c.env, db, 'RL_AUTH_ACCOUNT', `pilot:${input.email}`))) throw tooManyRequests();
  const lead = await db.$transaction(async (tx) => {
    const lead = await tx.lead.create({
      data: {
        name: input.name,
        company: input.company,
        city: input.city,
        sector: input.sector,
        phone: input.phone,
        email: input.email,
        whatsappOptIn: input.whatsappOptIn,
        needs: input.needs,
        message: input.message ?? null,
      },
    });
    await appendAudit(tx, {
      companyId: null,
      actorUserId: null,
      actorRole: 'public',
      action: 'lead.created',
      entityType: 'lead',
      entityId: lead.id,
      data: { company: lead.company, city: lead.city, sector: lead.sector, needs: lead.needs },
      ip,
    });
    return lead;
  });
  return c.json({ ok: true, id: lead.id }, 201);
});
