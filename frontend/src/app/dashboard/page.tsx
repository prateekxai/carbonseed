'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api, Factory, getToken, Overview, User } from '@/lib/api';
import { timeAgo } from '@/lib/format';
import { Shell } from '../components/panel/Shell';
import { Empty, Card, Spinner } from '../components/panel/ui';
import { INDUSTRY_NAV, INDUSTRY_TAB_TITLES, IndustryTab, IndustryWorkspace } from '../components/panel/IndustryWorkspace';

/** Industry admin panel: analytics, nodes, electricity, alerts and reports of the user's own factory. */
export default function DashboardPage() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [factory, setFactory] = useState<Factory | null>(null);
  const [tab, setTab] = useState<IndustryTab>('overview');
  const [alertCount, setAlertCount] = useState(0);
  const [lastData, setLastData] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!getToken()) { router.push('/login'); return; }
    api<User>('/auth/me').then(async (u) => {
      if (u.role === 'admin') { router.push('/admin'); return; }
      setUser(u);
      if (u.factory_id) {
        const fs = await api<Factory[]>('/factories').catch(() => []);
        setFactory(fs[0] || null);
      }
      setLoading(false);
    }).catch(() => router.push('/login'));
  }, [router]);

  // header status: active alerts + freshest node data
  useEffect(() => {
    if (!factory) return;
    const load = () => api<Overview>('/emissions/overview').then((o) => {
      setAlertCount(o.active_alerts);
      const seen = o.nodes.map((n) => n.last_seen).filter(Boolean).sort().pop() || null;
      setLastData(seen);
    }).catch(() => {});
    load();
    const t = setInterval(load, 30000);
    return () => clearInterval(t);
  }, [factory]);

  if (loading || !user) return <div className="min-h-screen bg-surface flex items-center justify-center"><Spinner label="Loading dashboard…" /></div>;

  const nav = INDUSTRY_NAV.map((n) => (n.id === 'alerts' ? { ...n, badge: alertCount } : n));

  return (
    <Shell
      user={user}
      nav={nav}
      active={tab}
      onNavigate={(id) => setTab(id as IndustryTab)}
      title={INDUSTRY_TAB_TITLES[tab]}
      subtitle={factory ? <>{factory.name} · {factory.location} · last data {timeAgo(lastData)}</> : 'No industry linked'}
      contextLabel={factory ? (
        <div>
          <div className="text-white/40 text-[11px] uppercase tracking-wider mb-1">Industry</div>
          <div className="font-medium">{factory.name}</div>
          <div className="text-white/50 text-xs capitalize">{factory.industry}</div>
        </div>
      ) : undefined}
    >
      {factory ? (
        <IndustryWorkspace tab={tab} user={user} factoryId={null} onNavigate={setTab} />
      ) : (
        <Card>
          <Empty title="Your account is not linked to an industry yet">
            Ask the Carbonseed admin to onboard your industry and link your login. Signed in as {user.email}.
          </Empty>
        </Card>
      )}
    </Shell>
  );
}
