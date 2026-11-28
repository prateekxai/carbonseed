import clsx from 'clsx';
import { Languages } from 'lucide-react';
import { useEffect } from 'react';
import { Link } from 'react-router';
import { useI18n } from '../i18n';

export function Logo({ className, inverted }: { className?: string; inverted?: boolean }) {
  return (
    <Link to="/" className={clsx('inline-flex items-center gap-2 font-display text-lg font-semibold tracking-tight', inverted ? 'text-white' : 'text-ink', className)}>
      <svg viewBox="0 0 32 32" className="size-7" aria-hidden>
        <rect width="32" height="32" rx="7" fill={inverted ? '#ffffff' : '#0f0f0f'} />
        <path d="M16 7c-4.5 3.2-6.5 6.6-6.5 10.1A6.5 6.5 0 0 0 16 23.6a6.5 6.5 0 0 0 6.5-6.5C22.5 13.6 20.5 10.2 16 7Z" fill="#059669" />
        <path d="M16 12v13" stroke={inverted ? '#0f0f0f' : '#ffffff'} strokeWidth="1.8" strokeLinecap="round" />
      </svg>
      carbonseed
    </Link>
  );
}

export function LanguageToggle({ className, dark }: { className?: string; dark?: boolean }) {
  const { t, toggle } = useI18n();
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={t.meta.switchLabel}
      data-testid="lang-toggle"
      className={clsx(
        'inline-flex h-9 items-center gap-1.5 rounded-md border px-2.5 text-sm font-medium transition-colors',
        dark ? 'border-white/15 text-white/80 hover:bg-white/10 hover:text-white' : 'border-line text-ink-muted hover:bg-surface-muted hover:text-ink',
        className,
      )}
    >
      <Languages className="size-4" aria-hidden />
      <span>{t.meta.switchTo}</span>
    </button>
  );
}

/** Sets document.title on the client (prerendered pages already ship the right <title>). */
export function useTitle(title: string) {
  useEffect(() => {
    document.title = title.includes('Carbonseed') ? title : `${title} — Carbonseed`;
  }, [title]);
}
