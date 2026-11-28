import type { Db } from '../lib/db';

const DAY = 86_400_000;
export const CONSENT_WINDOW_DAYS = 30;
export const PILOT_WINDOW_DAYS = 14;

/**
 * Daily reminders (Cron Trigger): SPCB consent expiry and pilot end dates.
 * Idempotent — one reminder per (company, kind, record, due date) thanks to the unique index.
 * No email in v1: reminders appear in the workspace "next actions" and the admin overview.
 */
export async function generateReminders(db: Db, now = new Date()): Promise<{ created: number }> {
  let created = 0;
  const consents = await db.complianceRecord.findMany({
    where: { kind: 'spcb_consent', validUntil: { gte: new Date(now.getTime() - 7 * DAY), lte: new Date(now.getTime() + CONSENT_WINDOW_DAYS * DAY) } },
    select: { id: true, companyId: true, title: true, validUntil: true },
  });
  for (const r of consents) {
    const days = Math.ceil((r.validUntil!.getTime() - now.getTime()) / DAY);
    const message = days >= 0 ? `${r.title} expires in ${days} day(s). Start the renewal with UPPCB.` : `${r.title} expired ${-days} day(s) ago.`;
    created += await upsertReminder(db, r.companyId, 'spcb_consent_expiry', r.id, r.validUntil!, message);
  }
  const pilots = await db.company.findMany({
    where: { status: 'pilot', pilotEndDate: { gte: new Date(now.getTime() - 7 * DAY), lte: new Date(now.getTime() + PILOT_WINDOW_DAYS * DAY) } },
    select: { id: true, name: true, pilotEndDate: true },
  });
  for (const p of pilots) {
    const days = Math.ceil((p.pilotEndDate!.getTime() - now.getTime()) / DAY);
    const message = days >= 0 ? `Pilot for ${p.name} ends in ${days} day(s).` : `Pilot for ${p.name} ended ${-days} day(s) ago.`;
    created += await upsertReminder(db, p.id, 'pilot_end', p.id, p.pilotEndDate!, message);
  }
  return { created };
}

async function upsertReminder(db: Db, companyId: string, kind: string, refId: string, dueDate: Date, message: string): Promise<number> {
  const existing = await db.reminder.findUnique({ where: { companyId_kind_refId_dueDate: { companyId, kind, refId, dueDate } } });
  if (existing) {
    if (existing.message !== message) await db.reminder.update({ where: { id: existing.id }, data: { message } });
    return 0;
  }
  await db.reminder.create({ data: { companyId, kind, refId, dueDate, message } });
  return 1;
}
