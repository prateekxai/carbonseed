import type { Env } from '../env';
import { createDb } from '../lib/db';
import { generateReminders } from '../services/reminders';

/** Cron Trigger: daily reminders for SPCB consent expiry and pilot end dates. */
export async function handleScheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
  const db = await createDb(env);
  if (!db) return; // database not configured yet
  try {
    const job = await db.job.create({ data: { type: 'reminder', status: 'running', startedAt: new Date(), attempts: 1 } });
    try {
      const result = await generateReminders(db);
      await db.job.update({ where: { id: job.id }, data: { status: 'succeeded', finishedAt: new Date(), result } });
    } catch (err) {
      await db.job.update({ where: { id: job.id }, data: { status: 'failed', finishedAt: new Date(), lastError: String(err).slice(0, 2000) } });
      throw err;
    }
  } finally {
    ctx.waitUntil(db.$disconnect().catch(() => undefined));
  }
}
