import { Briefcase, ClipboardCheck, Cog, FileCode2, FlaskConical, Inbox, LayoutDashboard, ScrollText, Users } from 'lucide-react';
import { Navigate, Outlet } from 'react-router';
import { Spinner } from '../components/ui';
import { useI18n } from '../i18n';
import { useSession } from '../lib/session';
import { Shell } from './AppLayout';

export function AdminLayout() {
  const { t } = useI18n();
  const session = useSession();
  if (session.isLoading) return <Spinner label={t.common.loading} />;
  if (!session.data?.user) return <Navigate to="/login?next=%2Fadmin" replace />;
  if (!session.data.user.platformRole) return <Navigate to="/app" replace />;

  const groups = [
    {
      label: t.adminNav.title,
      items: [
        { to: '/admin', label: t.adminNav.overview, icon: LayoutDashboard, end: true },
        { to: '/admin/leads', label: t.adminNav.leads, icon: Inbox },
        { to: '/admin/companies', label: t.adminNav.companies, icon: Briefcase },
        { to: '/admin/reviews', label: t.adminNav.reviews, icon: ClipboardCheck },
      ],
    },
    {
      items: [
        { to: '/admin/factors', label: t.adminNav.factors, icon: FlaskConical },
        { to: '/admin/templates', label: t.adminNav.templates, icon: FileCode2 },
        { to: '/admin/jobs', label: t.adminNav.jobs, icon: Cog },
        { to: '/admin/audit', label: t.adminNav.audit, icon: ScrollText },
        { to: '/admin/users', label: t.adminNav.users, icon: Users },
      ],
    },
  ];
  const role = session.data.user.platformRole;
  return (
    <Shell
      groups={groups}
      sidebarTop={
        <div className="border-b border-white/10 px-5 py-3">
          <p className="text-[11px] tracking-[0.14em] text-white/40 uppercase">{t.adminNav.title}</p>
          <p className="mt-0.5 text-sm font-medium text-white">{t.roles[role]}</p>
        </div>
      }
    >
      <Outlet />
    </Shell>
  );
}
