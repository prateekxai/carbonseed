import clsx from 'clsx';
import {
  Activity,
  BarChart3,
  ClipboardCheck,
  Eye,
  FileStack,
  FileText,
  FolderArchive,
  Gauge,
  LayoutDashboard,
  LogOut,
  Menu,
  ScrollText,
  Settings,
  ShieldCheck,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link, NavLink, Navigate, Outlet, useLocation, useNavigate, useParams } from 'react-router';
import { LanguageToggle, Logo } from '../components/brand';
import { Alert, Badge, LinkButton, Spinner } from '../components/ui';
import { useI18n } from '../i18n';
import { ApiError } from '../lib/api';
import { CompanyProvider, companyPath, useCompanyQuery } from '../lib/company';
import { errorText } from '../lib/errors';
import { fmtDate } from '../lib/format';
import { useLogout, useSession } from '../lib/session';

/** Guards a route tree behind a session; redirects to /login?next=… when signed out. */
export function RequireSession({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const session = useSession();
  const location = useLocation();
  if (session.isLoading) return <Spinner label={t.common.loading} />;
  if (!session.data?.user) {
    const next = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/login?next=${next}`} replace />;
  }
  return <>{children}</>;
}

/** /app — send the user to their first company (or explain what to do). */
export function AppIndex() {
  const { t } = useI18n();
  const session = useSession();
  if (session.isLoading) return <Spinner label={t.common.loading} />;
  if (!session.data?.user) return <Navigate to="/login?next=%2Fapp" replace />;
  const first = session.data.memberships[0];
  if (first) return <Navigate to={companyPath(first.companyId)} replace />;
  if (session.data.user.platformRole) return <Navigate to="/admin" replace />;
  return (
    <div className="flex min-h-screen items-center justify-center p-6">
      <div className="card max-w-md p-8 text-center">
        <Logo />
        <h1 className="heading-md mt-6">{t.shell.noCompanyTitle}</h1>
        <p className="mt-2 text-sm text-ink-muted">{t.shell.noCompanyBody}</p>
        <LinkButton to="/signup" className="mt-6">
          {t.auth.signupLink}
        </LinkButton>
      </div>
    </div>
  );
}

interface NavItem {
  to: string;
  label: string;
  icon: typeof LayoutDashboard;
  end?: boolean;
}

function SidebarNav({ groups, onNavigate }: { groups: { label?: string; items: NavItem[] }[]; onNavigate?: () => void }) {
  return (
    <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4" aria-label="Workspace">
      {groups.map((g, i) => (
        <div key={i}>
          {g.label && <p className="mb-1.5 px-3 text-[11px] font-medium tracking-[0.14em] text-white/40 uppercase">{g.label}</p>}
          <ul className="space-y-0.5">
            {g.items.map((item) => (
              <li key={item.to}>
                <NavLink
                  to={item.to}
                  end={item.end}
                  onClick={onNavigate}
                  className={({ isActive }) =>
                    clsx(
                      'flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors',
                      isActive ? 'bg-white/10 font-medium text-white' : 'text-white/65 hover:bg-white/5 hover:text-white',
                    )
                  }
                >
                  <item.icon className="size-4 shrink-0" aria-hidden />
                  {item.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}

export function Shell({
  sidebarTop,
  groups,
  footerExtra,
  banner,
  children,
}: {
  sidebarTop?: ReactNode;
  groups: { label?: string; items: NavItem[] }[];
  footerExtra?: ReactNode;
  banner?: ReactNode;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const session = useSession();
  const logout = useLogout();
  const [open, setOpen] = useState(false);
  const user = session.data?.user;

  const sidebar = (onNavigate?: () => void) => (
    <div className="flex h-full flex-col bg-ink text-white">
      <div className="flex h-16 items-center justify-between border-b border-white/10 px-5">
        <Logo inverted />
        {onNavigate && (
          <button type="button" onClick={onNavigate} className="rounded p-1 text-white/70 hover:text-white" aria-label={t.nav.close}>
            <X className="size-5" />
          </button>
        )}
      </div>
      {sidebarTop}
      <SidebarNav groups={groups} onNavigate={onNavigate} />
      <div className="space-y-3 border-t border-white/10 p-4">
        {footerExtra}
        {user && (
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-white">{user.name}</p>
            <p className="truncate text-xs text-white/50">{user.email}</p>
          </div>
        )}
        <div className="flex gap-2">
          <LanguageToggle dark className="flex-1 justify-center" />
          <button
            type="button"
            onClick={logout}
            data-testid="logout"
            className="inline-flex h-9 items-center gap-1.5 rounded-md border border-white/15 px-3 text-sm text-white/80 hover:bg-white/10 hover:text-white"
          >
            <LogOut className="size-4" aria-hidden /> {t.auth.logout}
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-surface-muted">
      <aside className="fixed inset-y-0 left-0 hidden w-64 lg:block">{sidebar()}</aside>
      {open && (
        <div className="fixed inset-0 z-[150] bg-ink/50 lg:hidden" onClick={() => setOpen(false)}>
          <div className="h-full w-72 max-w-[85vw]" onClick={(e) => e.stopPropagation()}>
            {sidebar(() => setOpen(false))}
          </div>
        </div>
      )}
      <div className="lg:pl-64">
        <header className="sticky top-0 z-40 flex h-14 items-center gap-3 border-b border-line bg-surface-elevated/95 px-4 backdrop-blur lg:hidden">
          <button type="button" onClick={() => setOpen(true)} className="rounded p-1.5 text-ink" aria-label={t.nav.menu} data-testid="app-menu">
            <Menu className="size-5" />
          </button>
          <Logo />
        </header>
        {banner}
        <main className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">{children}</main>
      </div>
    </div>
  );
}

export function AppLayout() {
  const { t, lang } = useI18n();
  const { companyId = '' } = useParams();
  const navigate = useNavigate();
  const session = useSession();
  const q = useCompanyQuery(companyId);

  if (session.isLoading || q.isLoading) return <Spinner label={t.common.loading} />;
  if (q.isError || !q.data) {
    const notFound = q.error instanceof ApiError && q.error.status === 404;
    return (
      <div className="flex min-h-screen items-center justify-center p-6">
        <div className="card max-w-md p-8 text-center">
          <Alert kind="error">{notFound ? t.errors.notFoundTitle : errorText(t, q.error)}</Alert>
          <LinkButton to="/app" variant="secondary" className="mt-4">
            {t.common.back}
          </LinkButton>
        </div>
      </div>
    );
  }
  const company = q.data;
  const memberships = session.data?.memberships ?? [];
  const isPlatform = !!session.data?.user?.platformRole;
  const p = (sub: string) => companyPath(companyId, sub);

  const groups = [
    { items: [{ to: p(''), label: t.appNav.overview, icon: LayoutDashboard, end: true }] },
    {
      label: t.appNav.groupData,
      items: [
        { to: p('upload'), label: t.appNav.upload, icon: Upload },
        { to: p('review'), label: t.appNav.review, icon: ClipboardCheck },
        { to: p('activity'), label: t.appNav.activity, icon: Activity },
      ],
    },
    {
      label: t.appNav.groupResults,
      items: [
        { to: p('emissions'), label: t.appNav.emissions, icon: BarChart3 },
        { to: p('insights'), label: t.appNav.insights, icon: Gauge },
        { to: p('reports'), label: t.appNav.reports, icon: FileText },
      ],
    },
    {
      label: t.appNav.groupRecords,
      items: [
        { to: p('compliance'), label: t.appNav.compliance, icon: ShieldCheck },
        { to: p('evidence'), label: t.appNav.evidence, icon: FolderArchive },
        { to: p('audit'), label: t.appNav.audit, icon: ScrollText },
      ],
    },
    {
      label: t.appNav.groupCompany,
      items: [
        { to: p('team'), label: t.appNav.team, icon: Users },
        { to: p('settings'), label: t.appNav.settings, icon: Settings },
      ],
    },
  ];

  const switcher = (
    <div className="border-b border-white/10 px-4 py-3">
      <label className="mb-1 block text-[11px] tracking-[0.14em] text-white/40 uppercase" htmlFor="company-switch">
        {t.appNav.switchCompany}
      </label>
      {memberships.length > 1 ? (
        <select
          id="company-switch"
          value={companyId}
          onChange={(e) => navigate(companyPath(e.target.value))}
          className="w-full rounded-md border border-white/15 bg-white/5 px-2 py-1.5 text-sm text-white"
        >
          {memberships.map((m) => (
            <option key={m.companyId} value={m.companyId} className="text-ink">
              {m.companyName}
            </option>
          ))}
        </select>
      ) : (
        <p className="truncate text-sm font-medium text-white" id="company-switch">
          {company.name}
        </p>
      )}
      <div className="mt-2 flex flex-wrap gap-1.5">
        {company.access.role && <Badge tone="dark" className="border-white/15 bg-white/10">{t.roles[company.access.role]}</Badge>}
        {company.isDemo && <Badge tone="amber">{t.shell.demoBadge}</Badge>}
      </div>
    </div>
  );

  const footerExtra = isPlatform ? (
    <Link to="/admin" className="flex items-center gap-2 text-sm text-white/70 hover:text-white">
      <FileStack className="size-4" aria-hidden /> {t.appNav.admin}
    </Link>
  ) : null;

  let banner: ReactNode = null;
  if (company.access.viewAs) {
    banner = (
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber/30 bg-amber-soft px-4 py-2 text-sm text-amber sm:px-6 lg:px-8" data-testid="view-as-banner">
        <span className="flex items-center gap-2">
          <Eye className="size-4 shrink-0" aria-hidden /> {t.shell.viewAsBanner(company.name)}
        </span>
        <Link to={`/admin/companies/${company.id}`} className="font-medium underline">
          {t.shell.exitViewAs}
        </Link>
      </div>
    );
  } else if (company.access.scope.periodEnd || company.access.scope.siteId) {
    const m = memberships.find((x) => x.companyId === companyId);
    banner = (
      <div className="border-b border-steel/20 bg-steel-soft px-4 py-2 text-sm text-steel sm:px-6 lg:px-8">
        {t.shell.guestBanner(fmtDate(m?.expiresAt ?? null, lang))}
      </div>
    );
  }

  if (company.status === 'pending' || company.status === 'rejected') {
    return (
      <Shell groups={[]} sidebarTop={switcher} footerExtra={footerExtra}>
        <div className="card mx-auto mt-10 max-w-lg p-8 text-center" data-testid="company-pending">
          <ShieldCheck className="mx-auto size-10 text-amber-bright" aria-hidden />
          <h1 className="heading-md mt-4">{t.shell.pendingTitle}</h1>
          <p className="mt-2 text-sm text-ink-muted">{t.shell.pendingBody}</p>
          <p className="mt-4">
            <Badge tone="amber">{t.companyStatus[company.status]}</Badge>
          </p>
        </div>
      </Shell>
    );
  }

  return (
    <CompanyProvider company={company}>
      <Shell groups={groups} sidebarTop={switcher} footerExtra={footerExtra} banner={banner}>
        <Outlet />
      </Shell>
    </CompanyProvider>
  );
}
