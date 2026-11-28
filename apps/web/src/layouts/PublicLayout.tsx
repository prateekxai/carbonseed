import { Menu, X } from 'lucide-react';
import { useState } from 'react';
import { Link, Outlet, useLocation } from 'react-router';
import { LanguageToggle, Logo } from '../components/brand';
import { LinkButton } from '../components/ui';
import { SITE } from '../config/site';
import { useI18n } from '../i18n';

export function PublicLayout() {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  const onHome = pathname === '/';
  const anchor = (id: string) => (onHome ? `#${id}` : `/#${id}`);
  const links = [
    { href: anchor('product'), label: t.nav.product },
    { href: anchor('how'), label: t.nav.how },
    { href: anchor('who'), label: t.nav.who },
    { href: anchor('pricing'), label: t.nav.pricing },
  ];

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-[100] border-b border-line/70 bg-surface/85 backdrop-blur-md">
        <div className="container-wide flex h-16 items-center justify-between gap-3">
          <Logo />
          <nav className="hidden items-center gap-7 lg:flex" aria-label="Main">
            {links.map((l) => (
              <a key={l.href} href={l.href} className="text-sm text-ink-muted transition-colors hover:text-ink">
                {l.label}
              </a>
            ))}
          </nav>
          <div className="flex items-center gap-2">
            <div className="hidden items-center gap-2 sm:flex">
              <LanguageToggle />
              <Link to="/login" className="inline-flex h-9 items-center px-2 text-sm font-medium text-ink-muted hover:text-ink">
                {t.nav.login}
              </Link>
              <LinkButton to="/pilot" size="sm">
                {t.nav.bookPilot}
              </LinkButton>
            </div>
            <button
              type="button"
              className="inline-flex size-10 items-center justify-center rounded-md text-ink lg:hidden"
              aria-label={open ? t.nav.close : t.nav.menu}
              aria-expanded={open}
              onClick={() => setOpen((o) => !o)}
            >
              {open ? <X className="size-5" /> : <Menu className="size-5" />}
            </button>
          </div>
        </div>
        {open && (
          <div className="border-t border-line bg-surface-elevated lg:hidden">
            <nav className="container-wide flex flex-col py-3" aria-label="Mobile">
              {links.map((l) => (
                <a key={l.href} href={l.href} onClick={() => setOpen(false)} className="py-2.5 text-base text-ink">
                  {l.label}
                </a>
              ))}
              <Link to="/login" onClick={() => setOpen(false)} className="py-2.5 text-base text-ink">
                {t.nav.login}
              </Link>
              <div className="mt-3 flex items-center gap-2 border-t border-line pt-4">
                <LinkButton to="/pilot" onClick={() => setOpen(false)} className="flex-1">
                  {t.nav.bookPilot}
                </LinkButton>
                <LanguageToggle />
              </div>
            </nav>
          </div>
        )}
      </header>

      <main className="flex-1">
        <Outlet />
      </main>

      <footer className="border-t border-line bg-surface-elevated">
        <div className="container-wide grid gap-8 py-10 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-3 lg:col-span-2">
            <Logo />
            <p className="max-w-sm text-sm text-ink-muted">{t.footer.tagline}</p>
            <p className="text-sm text-ink-muted">{t.footer.made}</p>
          </div>
          <div className="space-y-2 text-sm">
            <p className="label-mono">{t.footer.contact}</p>
            <a href={`mailto:${SITE.contactEmail}`} className="block text-ink hover:text-accent-strong">
              {SITE.contactEmail}
            </a>
          </div>
          <div className="space-y-2 text-sm">
            <Link to="/privacy" className="flex items-center gap-2 text-ink hover:text-accent-strong">
              {t.footer.privacy} <span className="rounded border border-line px-1.5 text-xs text-ink-faint">{t.footer.draft}</span>
            </Link>
            <Link to="/terms" className="flex items-center gap-2 text-ink hover:text-accent-strong">
              {t.footer.terms} <span className="rounded border border-line px-1.5 text-xs text-ink-faint">{t.footer.draft}</span>
            </Link>
          </div>
        </div>
        <div className="border-t border-line">
          <div className="container-wide py-4 text-xs text-ink-faint">{t.footer.rights}</div>
        </div>
      </footer>
    </div>
  );
}
