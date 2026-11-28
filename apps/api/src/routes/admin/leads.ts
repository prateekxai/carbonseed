import { LEAD_STATUSES, leadConvertSchema, leadNoteSchema, leadUpdateSchema, parseIsoDate } from '@carbonseed/shared';
import { Hono } from 'hono';
import { z } from 'zod';
import { actor, appendAudit } from '../../lib/audit';
import { badRequest, notFound } from '../../lib/errors';
import { v } from '../../lib/validate';
import { requirePlatform } from '../../middleware/auth';
import { createInvite } from '../../services/invites';
import type { AppEnv } from '../../types';

export const adminLeadRoutes = new Hono<AppEnv>()
  .get('/', v('query', z.object({ status: z.enum(LEAD_STATUSES).optional() })), async (c) => {
    const db = c.get('db')!;
    const { status } = c.req.valid('query');
    const leads = await db.lead.findMany({
      where: status ? { status } : {},
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: { _count: { select: { notes: true } }, convertedCompany: { select: { id: true, name: true } } },
    });
    return c.json(leads);
  })

  .get('/:id', async (c) => {
    const db = c.get('db')!;
    const lead = await db.lead.findUnique({
      where: { id: c.req.param('id') },
      include: { notes: { orderBy: { createdAt: 'desc' } }, convertedCompany: { select: { id: true, name: true, status: true } } },
    });
    if (!lead) throw notFound('lead');
    const authorIds = [...new Set(lead.notes.map((n) => n.authorId))];
    const authors = await db.user.findMany({ where: { id: { in: authorIds } }, select: { id: true, name: true } });
    const nameOf = new Map(authors.map((a) => [a.id, a.name]));
    return c.json({ ...lead, notes: lead.notes.map((n) => ({ ...n, authorName: nameOf.get(n.authorId) ?? 'Unknown' })) });
  })

  .patch('/:id', requirePlatform('lead.manage'), v('json', leadUpdateSchema), async (c) => {
    const db = c.get('db')!;
    const id = c.req.param('id');
    const { status } = c.req.valid('json');
    if (!(await db.lead.findUnique({ where: { id }, select: { id: true } }))) throw notFound('lead');
    await db.$transaction(async (tx) => {
      await tx.lead.update({ where: { id }, data: { status } });
      await appendAudit(tx, { ...actor(c), companyId: null, action: 'lead.status_changed', entityType: 'lead', entityId: id, data: { status } });
    });
    return c.json({ ok: true });
  })

  .post('/:id/notes', requirePlatform('lead.manage'), v('json', leadNoteSchema), async (c) => {
    const db = c.get('db')!;
    const id = c.req.param('id');
    if (!(await db.lead.findUnique({ where: { id }, select: { id: true } }))) throw notFound('lead');
    const note = await db.leadNote.create({ data: { leadId: id, authorId: c.get('auth')!.user.id, body: c.req.valid('json').body } });
    return c.json(note, 201);
  })

  /** Convert a lead into a company and (optionally) create a one-time owner invite link to share. */
  .post('/:id/convert', requirePlatform('company.manage'), v('json', leadConvertSchema), async (c) => {
    const db = c.get('db')!;
    const id = c.req.param('id');
    const input = c.req.valid('json');
    const lead = await db.lead.findUnique({ where: { id }, include: { convertedCompany: { select: { id: true } } } });
    if (!lead) throw notFound('lead');
    if (lead.convertedCompany) throw badRequest('already_converted', 'This lead is already a company.');
    const auth = c.get('auth')!;
    const company = await db.$transaction(async (tx) => {
      const company = await tx.company.create({
        data: {
          name: lead.company,
          city: lead.city,
          sector: lead.sector,
          status: input.status,
          contactEmail: lead.email,
          contactPhone: lead.phone,
          pilotEndDate: input.pilotEndDate ? parseIsoDate(input.pilotEndDate) : null,
          approvedAt: new Date(),
          approvedById: auth.user.id,
          leadId: lead.id,
          settings: { pfThreshold: 0.9, productionUnit: 't', demandUtilisationLow: 0.75, priceChangeThreshold: 0.05 },
        },
      });
      await tx.lead.update({ where: { id }, data: { status: 'converted' } });
      await appendAudit(tx, { ...actor(c), companyId: null, action: 'lead.converted', entityType: 'lead', entityId: id, data: { companyId: company.id } });
      await appendAudit(tx, { ...actor(c), companyId: company.id, action: 'company.created', entityType: 'company', entityId: company.id, data: { fromLead: id, status: input.status } });
      return company;
    });
    const invite = await createInvite(c, db, company.id, { role: 'owner', email: input.ownerEmail ?? lead.email });
    return c.json({ companyId: company.id, inviteUrl: invite.inviteUrl }, 201);
  });
