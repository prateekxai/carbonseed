'use client';

import { ReactNode, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { fmtPct } from '@/lib/format';

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`bg-surface-elevated rounded-2xl border border-border ${className}`}>{children}</div>;
}

export function CardHeader({ title, subtitle, right }: { title: string; subtitle?: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 mb-5">
      <div>
        <h2 className="text-base font-semibold text-ink">{title}</h2>
        {subtitle && <p className="text-xs text-ink-faint mt-0.5">{subtitle}</p>}
      </div>
      {right}
    </div>
  );
}

export function Stat({
  label, value, sub, accent, icon, live,
}: { label: string; value: ReactNode; sub?: ReactNode; accent?: 'green' | 'amber' | 'red' | 'slate'; icon?: ReactNode; live?: boolean }) {
  const ring = { green: 'text-accent-green bg-accent-green/10', amber: 'text-accent-amber bg-accent-amber/10', red: 'text-red-600 bg-red-50', slate: 'text-slate-600 bg-slate-100' }[accent || 'slate'];
  return (
    <Card className="p-5">
      <div className="flex items-center justify-between mb-3">
        <span className="text-xs font-medium text-ink-muted uppercase tracking-wider">{label}</span>
        {live ? (
          <span className="relative flex h-2.5 w-2.5">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-accent-green opacity-60" />
            <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-accent-green" />
          </span>
        ) : icon ? <span className={`w-8 h-8 rounded-lg flex items-center justify-center ${ring}`}>{icon}</span> : null}
      </div>
      <div className="text-2xl font-semibold text-ink tracking-tight">{value}</div>
      {sub && <div className="text-xs text-ink-muted mt-1.5">{sub}</div>}
    </Card>
  );
}

/** Coloured change pill: red above threshold, amber up, green down. */
export function ChangePill({ value, threshold, size = 'sm' }: { value: number | null | undefined; threshold?: number | null; size?: 'sm' | 'xs' }) {
  if (value === null || value === undefined) return <span className="text-xs text-ink-faint">no baseline</span>;
  const above = threshold !== undefined && threshold !== null && value > threshold;
  const cls = above ? 'bg-red-50 text-red-700 border-red-200' : value > 0 ? 'bg-amber-50 text-amber-700 border-amber-200' : 'bg-emerald-50 text-emerald-700 border-emerald-200';
  return (
    <span className={`inline-flex items-center gap-1 border rounded-full font-medium ${size === 'xs' ? 'text-[10px] px-1.5 py-0' : 'text-xs px-2 py-0.5'} ${cls}`}>
      {value > 0 ? '▲' : value < 0 ? '▼' : '■'} {fmtPct(value)}
    </span>
  );
}

export function Badge({ children, tone = 'slate' }: { children: ReactNode; tone?: 'green' | 'amber' | 'red' | 'slate' | 'blue' }) {
  const cls = {
    green: 'bg-emerald-50 text-emerald-700', amber: 'bg-amber-50 text-amber-700', red: 'bg-red-50 text-red-700',
    slate: 'bg-slate-100 text-slate-600', blue: 'bg-sky-50 text-sky-700',
  }[tone];
  return <span className={`inline-flex items-center text-[11px] font-medium px-2 py-0.5 rounded-full ${cls}`}>{children}</span>;
}

export function StatusDot({ status }: { status: 'online' | 'offline' | 'off' | null | undefined }) {
  const map = { online: ['bg-accent-green', 'Working'], offline: ['bg-amber-500', 'Not sending data'], off: ['bg-ink-faint', 'Switched off'] } as const;
  const [c, l] = map[status || 'off'];
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-ink-muted">
      <span className={`w-2 h-2 rounded-full ${c}`} />{l}
    </span>
  );
}

export function Button({
  children, onClick, variant = 'secondary', disabled, type = 'button', className = '', size = 'md',
}: { children: ReactNode; onClick?: () => void; variant?: 'primary' | 'secondary' | 'danger' | 'ghost'; disabled?: boolean; type?: 'button' | 'submit'; className?: string; size?: 'sm' | 'md' }) {
  const v = {
    primary: 'bg-ink text-white hover:bg-ink/90 border-ink',
    secondary: 'bg-surface-elevated text-ink border-border hover:bg-surface-muted',
    danger: 'bg-surface-elevated text-red-600 border-red-200 hover:bg-red-50',
    ghost: 'bg-transparent text-ink-muted border-transparent hover:bg-surface-muted hover:text-ink',
  }[variant];
  const s = size === 'sm' ? 'px-2.5 py-1.5 text-xs' : 'px-4 py-2 text-sm';
  return (
    <button type={type} onClick={onClick} disabled={disabled}
      className={`inline-flex items-center justify-center gap-2 font-medium border rounded-lg transition-all disabled:opacity-50 disabled:cursor-not-allowed ${v} ${s} ${className}`}>
      {children}
    </button>
  );
}

export function Toggle({ checked, onChange, disabled, label }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; label?: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 ${checked ? 'bg-accent-green' : 'bg-slate-300'}`}>
      <span className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-5' : 'translate-x-0.5'}`} />
    </button>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="block text-xs font-medium text-ink-muted mb-1.5">{label}</span>
      {children}
      {hint && <span className="block text-[11px] text-ink-faint mt-1">{hint}</span>}
    </label>
  );
}

export const inputCls = 'w-full px-3 py-2 text-sm bg-surface-elevated border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-accent-green/30 focus:border-accent-green';

export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-ink/40 backdrop-blur-sm"
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
          <motion.div onClick={(e) => e.stopPropagation()}
            initial={{ opacity: 0, y: 20, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 10 }}
            className={`bg-surface-elevated rounded-2xl border border-border shadow-2xl w-full ${wide ? 'max-w-3xl' : 'max-w-lg'} max-h-[90vh] overflow-y-auto`}>
            <div className="flex items-center justify-between px-6 py-4 border-b border-border">
              <h3 className="font-semibold text-ink">{title}</h3>
              <button onClick={onClose} className="text-ink-faint hover:text-ink text-xl leading-none" aria-label="Close">×</button>
            </div>
            <div className="p-6">{children}</div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function Spinner({ label }: { label?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-16">
      <div className="w-7 h-7 border-2 border-accent-green border-t-transparent rounded-full animate-spin" />
      {label && <span className="text-sm text-ink-muted">{label}</span>}
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="text-center py-12">
      <p className="text-sm font-medium text-ink">{title}</p>
      {children && <div className="text-xs text-ink-muted mt-1">{children}</div>}
    </div>
  );
}

export function Notice({ tone = 'amber', children }: { tone?: 'amber' | 'red' | 'green' | 'slate'; children: ReactNode }) {
  const cls = { amber: 'bg-amber-50 border-amber-200 text-amber-800', red: 'bg-red-50 border-red-200 text-red-800', green: 'bg-emerald-50 border-emerald-200 text-emerald-800', slate: 'bg-slate-50 border-slate-200 text-slate-700' }[tone];
  return <div className={`border rounded-xl px-4 py-3 text-sm ${cls}`}>{children}</div>;
}

/** Horizontal utilisation bar with a projected marker. */
export function LimitBar({ ytdPct, projectedPct, elapsedPct }: { ytdPct: number | null; projectedPct: number | null; elapsedPct?: number }) {
  if (ytdPct === null) return null;
  const clamp = (v: number) => Math.max(0, Math.min(100, v));
  const proj = projectedPct ?? 0;
  const color = proj > 100 ? 'bg-red-500' : proj >= 90 ? 'bg-amber-500' : 'bg-accent-green';
  return (
    <div className="relative h-3 rounded-full bg-surface-muted overflow-visible">
      <div className={`absolute inset-y-0 left-0 rounded-full ${color}`} style={{ width: `${clamp(ytdPct)}%` }} />
      {projectedPct !== null && (
        <div className="absolute -top-1 -bottom-1 w-0.5 bg-ink" style={{ left: `${clamp(proj)}%` }} title={`Projected ${proj.toFixed(1)}%`} />
      )}
      {elapsedPct !== undefined && (
        <div className="absolute -bottom-2.5 w-px h-1.5 bg-ink-faint" style={{ left: `${clamp(elapsedPct)}%` }} title="Year elapsed" />
      )}
    </div>
  );
}

export function useToast() {
  return (msg: string) => {
    const el = document.createElement('div');
    el.textContent = msg;
    el.className = 'fixed bottom-6 right-6 z-[300] bg-ink text-white text-sm px-4 py-3 rounded-xl shadow-xl';
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 2800);
  };
}
