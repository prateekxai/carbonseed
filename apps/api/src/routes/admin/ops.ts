import { Hono } from 'hono';
import type { AppEnv } from '../../types';

/** Admin overview: companies by status, pending reviews, failed jobs, new leads. */
export const adminOpsRoutes = new Hono<AppEnv>().get('/overview', async (c) => {
  const db = c.get('db')!;
  const [byStatus, pendingReviews, failedJobs, newLeads, pendingSignups, reminders] = await Promise.all([
    db.company.groupBy({ by: ['status'], _count: { _all: true } }),
    db.extraction.count({ where: { status: 'pending' } }),
    db.job.count({ where: { status: 'failed' } }),
    db.lead.count({ where: { status: 'new' } }),
    db.company.findMany({
      where: { status: 'pending' },
      orderBy: { createdAt: 'desc' },
      take: 20,
      select: { id: true, name: true, city: true, sector: true, createdAt: true, contactEmail: true },
    }),
    db.reminder.findMany({
      where: { dismissedAt: null, dueDate: { lte: new Date(Date.now() + 45 * 86_400_000) } },
      orderBy: { dueDate: 'asc' },
      take: 20,
      include: { company: { select: { id: true, name: true } } },
    }),
  ]);
  const companies: Record<string, number> = { pending: 0, lead: 0, pilot: 0, active: 0, paused: 0, rejected: 0 };
  for (const s of byStatus) companies[s.status] = s._count._all;
  return c.json({ companies, pendingReviews, failedJobs, newLeads, pendingSignups, reminders });
});
