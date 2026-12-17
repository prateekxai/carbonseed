// Number / date formatting helpers (Indian locale, IST).

const nf = (d = 0) => new Intl.NumberFormat('en-IN', { maximumFractionDigits: d, minimumFractionDigits: d });

/** kg -> "842 kg" / "12.4 t" / "1,24,300 t" */
export function fmtCO2(kg: number | null | undefined, digits?: number): string {
  if (kg === null || kg === undefined || Number.isNaN(kg)) return '—';
  if (Math.abs(kg) < 1000) return `${nf(0).format(kg)} kg`;
  const t = kg / 1000;
  const d = digits ?? (t >= 1000 ? 0 : t >= 100 ? 1 : 2);
  return `${nf(d).format(t)} t`;
}

export function fmtT(t: number | null | undefined, digits = 1): string {
  if (t === null || t === undefined || Number.isNaN(t)) return '—';
  return `${nf(t >= 1000 ? 0 : digits).format(t)} t`;
}

export function fmtNum(v: number | null | undefined, digits = 0): string {
  if (v === null || v === undefined || Number.isNaN(v)) return '—';
  return nf(digits).format(v);
}

export function fmtPct(v: number | null | undefined, digits = 1, sign = true): string {
  if (v === null || v === undefined || Number.isNaN(v)) return '—';
  return `${sign && v > 0 ? '+' : ''}${v.toFixed(digits)}%`;
}

export function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit',
  });
}

export function fmtMonth(iso: string): string {
  const [y, m] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

export function timeAgo(iso: string | null | undefined): string {
  if (!iso) return 'never';
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return `${Math.round(s)}s ago`;
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}

/** IST "today" as YYYY-MM-DD */
export function istToday(): string {
  return new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
}

export const NODE_COLORS = ['#059669', '#0ea5e9', '#d97706', '#8b5cf6', '#e11d48', '#14b8a6'];
export const SCOPE1_COLOR = '#059669';
export const SCOPE2_COLOR = '#64748b';
