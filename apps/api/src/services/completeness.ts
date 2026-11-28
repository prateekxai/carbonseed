import { monthKey } from '@carbonseed/shared';
import type { Db } from '../lib/db';

export interface Completeness {
  months: string[];
  byMonth: Record<string, { electricity: boolean; fuel: boolean; production: boolean }>;
  percent: number;
}

/** Share of the last N complete months that have approved electricity, fuel and production data. */
export async function dataCompleteness(db: Db, companyId: string, months = 6, now = new Date()): Promise<Completeness> {
  const keys: string[] = [];
  for (let i = months; i >= 1; i--) {
    keys.push(monthKey(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1))));
  }
  const from = new Date(`${keys[0]}-01T00:00:00Z`);
  const rows = await db.activityData.findMany({
    where: { companyId, periodStart: { gte: from }, supersededBy: { is: null } },
    select: { kind: true, periodStart: true },
  });
  const byMonth: Completeness['byMonth'] = {};
  for (const k of keys) byMonth[k] = { electricity: false, fuel: false, production: false };
  for (const r of rows) {
    const k = monthKey(r.periodStart);
    const m = byMonth[k];
    if (!m) continue;
    if (r.kind === 'electricity') m.electricity = true;
    if (r.kind === 'fuel') m.fuel = true;
    if (r.kind === 'production') m.production = true;
  }
  const filled = Object.values(byMonth).reduce((n, m) => n + Number(m.electricity) + Number(m.fuel) + Number(m.production), 0);
  return { months: keys, byMonth, percent: Math.round((filled / (keys.length * 3)) * 100) };
}
