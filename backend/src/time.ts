/**
 * Time helpers. Everything is stored in UTC; every business period (day / week / month /
 * financial year) is evaluated in IST (UTC+05:30), because Indian compliance reporting
 * follows the local calendar.
 *
 * A "civil date" (CDate) is a Date at 00:00 UTC that stands for a calendar date in IST.
 */
export type CDate = Date;

export const IST_MS = 5.5 * 3600 * 1000;
export const HOUR_MS = 3600 * 1000;
export const DAY_MS = 24 * HOUR_MS;

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export const nowUtc = () => new Date();

export function toDate(v: unknown): Date | null {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v;
  const s = String(v);
  // Postgres text form "2026-12-17 03:10:50.75+00" -> ISO
  const d = new Date(s.includes('T') ? s : s.replace(' ', 'T').replace(/\+00$/, 'Z'));
  return Number.isNaN(d.getTime()) ? null : d;
}

export const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

/** Calendar date in IST of an instant. */
export function istToday(ref: Date = nowUtc()): CDate {
  const t = ref.getTime() + IST_MS;
  return new Date(Math.floor(t / DAY_MS) * DAY_MS);
}

/** IST midnight of a civil date, as an instant. */
export const istMidnight = (d: CDate) => new Date(d.getTime() - IST_MS);

/** Start of the IST hour containing ts (roll-up buckets are aligned to IST hours, xx:30 UTC). */
export function hourFloor(ts: Date): Date {
  const t = ts.getTime() + IST_MS;
  return new Date(Math.floor(t / HOUR_MS) * HOUR_MS - IST_MS);
}

/** IST wall-clock parts of an instant. */
export function istParts(ts: Date) {
  const l = new Date(ts.getTime() + IST_MS);
  return {
    y: l.getUTCFullYear(), m: l.getUTCMonth() + 1, d: l.getUTCDate(),
    h: l.getUTCHours(), min: l.getUTCMinutes(), s: l.getUTCSeconds(), dow: l.getUTCDay(),
  };
}

export const addDays = (d: CDate, n: number) => new Date(d.getTime() + n * DAY_MS);
export const cdate = (y: number, m: number, d: number): CDate => new Date(Date.UTC(y, m - 1, d));
export const monthStart = (d: CDate) => cdate(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
export const addMonths = (d: CDate, n: number) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1));
/** Monday of the ISO week containing d. */
export const weekStart = (d: CDate) => addDays(d, -((d.getUTCDay() + 6) % 7));
/** Indian financial year starts on 1 April. */
export const fyStart = (d: CDate) => cdate(d.getUTCMonth() + 1 >= 4 ? d.getUTCFullYear() : d.getUTCFullYear() - 1, 4, 1);
export const fyLabel = (s: CDate) => `FY ${s.getUTCFullYear()}-${String(s.getUTCFullYear() + 1).slice(-2)}`;
export const dstr = (d: CDate) => d.toISOString().slice(0, 10);
export function parseCDate(s: string): CDate | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s.trim());
  if (!m) return null;
  const d = cdate(+m[1], +m[2], +m[3]);
  return d.getUTCMonth() + 1 === +m[2] ? d : null;
}

export type Kind = 'day' | 'week' | 'month' | 'year';

/** [start, end) in IST civil dates for the period of `kind` containing `anchor`. */
export function periodBounds(kind: Kind, anchor: CDate): [CDate, CDate] {
  if (kind === 'day') return [anchor, addDays(anchor, 1)];
  if (kind === 'week') { const s = weekStart(anchor); return [s, addDays(s, 7)]; }
  if (kind === 'month') { const s = monthStart(anchor); return [s, addMonths(s, 1)]; }
  const s = fyStart(anchor);
  return [s, cdate(s.getUTCFullYear() + 1, 4, 1)];
}

export function previousPeriodStart(kind: Kind, start: CDate): CDate {
  if (kind === 'day') return addDays(start, -1);
  if (kind === 'week') return addDays(start, -7);
  if (kind === 'month') return addMonths(start, -1);
  return cdate(start.getUTCFullYear() - 1, 4, 1);
}

export function isoWeek(d: CDate): number {
  const thu = addDays(d, 3 - ((d.getUTCDay() + 6) % 7)); // Thursday of this ISO week
  const jan4 = cdate(thu.getUTCFullYear(), 1, 4);
  return 1 + Math.round(((thu.getTime() - jan4.getTime()) / DAY_MS - 3 + ((jan4.getUTCDay() + 6) % 7)) / 7);
}

const p2 = (n: number) => String(n).padStart(2, '0');
/** "16 Dec 2026" */
export const fmtDMY = (d: CDate) => `${p2(d.getUTCDate())} ${MON[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
/** "16 Dec" */
export const fmtDM = (d: CDate) => `${p2(d.getUTCDate())} ${MON[d.getUTCMonth()]}`;
/** "Wed 16 Dec" */
export const fmtADM = (d: CDate) => `${DOW[d.getUTCDay()]} ${p2(d.getUTCDate())} ${MON[d.getUTCMonth()]}`;
/** "Dec 2026" */
export const fmtMonY = (d: CDate) => `${MON[d.getUTCMonth()]} ${d.getUTCFullYear()}`;

export function periodLabel(kind: Kind, s: CDate): string {
  if (kind === 'day') return fmtDMY(s);
  if (kind === 'week') return `W${p2(isoWeek(s))} · ${fmtDM(s)} – ${fmtDMY(addDays(s, 6))}`;
  if (kind === 'month') return `${MONTH[s.getUTCMonth()]} ${s.getUTCFullYear()}`;
  return fyLabel(s);
}

export function shortLabel(kind: Kind, s: CDate): string {
  if (kind === 'day') return fmtDM(s);
  if (kind === 'week') return `W${p2(isoWeek(s))}`;
  if (kind === 'month') return `${MON[s.getUTCMonth()]} ${String(s.getUTCFullYear()).slice(-2)}`;
  return fyLabel(s);
}

/** "17 Dec 2026 09:00" in IST */
export function fmtIstDateTime(ts: Date): string {
  const p = istParts(ts);
  return `${p2(p.d)} ${MON[p.m - 1]} ${p.y} ${p2(p.h)}:${p2(p.min)}`;
}
export function fmtIstTime(ts: Date): string {
  const p = istParts(ts);
  return `${p2(p.h)}:${p2(p.min)}:${p2(p.s)}`;
}
