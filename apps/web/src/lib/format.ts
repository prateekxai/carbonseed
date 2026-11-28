import type { Lang } from '../config/site';

const loc = (lang: Lang) => (lang === 'hi' ? 'hi-IN' : 'en-IN');

export function fmtNumber(n: number | null | undefined, lang: Lang = 'en', digits = 0): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  return new Intl.NumberFormat(loc(lang), { maximumFractionDigits: digits, minimumFractionDigits: 0 }).format(n);
}

export function fmtINR(n: number | null | undefined, lang: Lang = 'en'): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  return new Intl.NumberFormat(loc(lang), { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(n);
}

/** Compact rupees: ₹7.4 L / ₹1.2 Cr (Indian units). */
export function fmtINRCompact(n: number | null | undefined, lang: Lang = 'en'): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  const abs = Math.abs(n);
  if (abs >= 1e7) return `₹${fmtNumber(n / 1e7, lang, 2)} ${lang === 'hi' ? 'करोड़' : 'Cr'}`;
  if (abs >= 1e5) return `₹${fmtNumber(n / 1e5, lang, 2)} ${lang === 'hi' ? 'लाख' : 'L'}`;
  return fmtINR(n, lang);
}

export function fmtDate(d: string | Date | null | undefined, lang: Lang = 'en'): string {
  if (!d) return '—';
  const date = typeof d === 'string' ? new Date(d) : d;
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat(loc(lang), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(date);
}

export function fmtDateTime(d: string | Date | null | undefined, lang: Lang = 'en'): string {
  if (!d) return '—';
  const date = typeof d === 'string' ? new Date(d) : d;
  return new Intl.DateTimeFormat(loc(lang), {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  }).format(date);
}

export function fmtMonth(d: string | Date, lang: Lang = 'en'): string {
  const date = typeof d === 'string' ? new Date(d.length === 7 ? `${d}-01T00:00:00Z` : d) : d;
  return new Intl.DateTimeFormat(loc(lang), { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(date);
}

/** YYYY-MM-DD of a date-ish value. */
export const ymd = (d: string | Date) => (typeof d === 'string' ? d.slice(0, 10) : d.toISOString().slice(0, 10));

export const shortHash = (h: string | null | undefined) => (h ? `${h.slice(0, 8)}…${h.slice(-4)}` : '—');
