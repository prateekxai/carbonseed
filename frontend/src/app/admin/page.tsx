'use client';

import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import {
  Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { api, Device, Factory, User } from '@/lib/api';
import {
  fmtCO2, fmtDateTime, fmtNum, fmtPct, fmtT, SCOPE1_COLOR, SCOPE2_COLOR, timeAgo,
} from '@/lib/format';
import {
  Badge, Button, Card, CardHeader, ChangePill, Empty, Field, inputCls, LimitBar, Modal, Notice, Spinner, Stat, Toggle,
  useToast,
} from '@/app/components/panel/ui';
import { Icons, NavItem, Shell } from '@/app/components/panel/Shell';
import {
  INDUSTRY_NAV, INDUSTRY_TAB_TITLES, IndustryTab, IndustryWorkspace,
} from '@/app/components/panel/IndustryWorkspace';

// ---------------------------------------------------------------------------
// Types (mirror the super-admin FastAPI responses)
// ---------------------------------------------------------------------------
type Section = 'overview' | 'industries' | 'simulation' | 'settings' | 'users';
type Role = User['role'];

interface PlatformConfig {
  grid_emission_factor: number;
  emission_factor_source: string | null;
  simulation_enabled: boolean;
  simulation_interval_sec: number;
}

interface LoopStats {
  running: boolean;
  last_tick: string | null;
  ticks: number;
  readings: number;
  backfilled: number;
  last_error: string | null;
}

interface IndustryRow {
  id: number;
  name: string;
  industry: string | null;
  location: string | null;
  owner: string | null;
  nodes_total: number;
  nodes_online: number;
  nodes_on: number;
  today_kg: number;
  today_change_pct: number | null;
  week_kg: number;
  week_change_pct: number | null;
  week_status: 'above_threshold' | 'increase' | 'decrease' | 'no_baseline';
  month_kg: number;
  month_change_pct: number | null;
  fytd_scope1_t: number;
  fytd_scope2_t: number;
  fytd_total_t: number;
  annual_limit_t: number | null;
  projected_total_t: number;
  projected_utilisation_pct: number | null;
  active_alerts: number;
  simulation_enabled: boolean;
  last_data: string | null;
}

interface AdminOverview {
  generated_at: string;
  fy_label: string;
  totals: {
    today_t: number; mtd_t: number; fytd_scope1_t: number; fytd_scope2_t: number; fytd_total_t: number;
    nodes: number; nodes_online: number; active_alerts: number; industries: number;
  };
  industries: IndustryRow[];
  config: PlatformConfig;
  simulation: LoopStats;
}

interface SimStatus {
  enabled: boolean;
  interval_sec: number;
  loop: LoopStats;
  industries: { id: number; name: string; simulation_enabled: boolean; nodes_on: number }[];
}

interface SyntheticPayload {
  device_id: string;
  timestamp: string;
  co2_pct: number;
  flue_temp_c: number;
  velocity_ms: number;
  pressure: number;
  temperature: number;
  humidity: number;
  firmware_version: string;
  _derived: { flow_nm3h: number; co2_kg_h: number };
}

interface SyntheticResponse {
  device_id: string;
  interval_sec: number;
  count: number;
  payloads: SyntheticPayload[];
}

interface Selected { id: number; name: string }

const SECTION_NAV: NavItem[] = [
  { id: 'overview', label: 'Overview', icon: Icons.overview },
  { id: 'industries', label: 'Industries', icon: Icons.industries },
  { id: 'simulation', label: 'Simulation', icon: Icons.simulation },
  { id: 'settings', label: 'Settings', icon: Icons.settings },
  { id: 'users', label: 'Users', icon: Icons.users },
];

const SECTION_TITLES: Record<Section, [string, string]> = {
  overview: ['Platform overview', 'All industries, Scope 1 + Scope 2, live'],
  industries: ['Industries', 'Onboard and open any industry'],
  simulation: ['Data simulation', 'Synthetic ESP32 streams until hardware is installed'],
  settings: ['Platform settings', 'Grid emission factor and methodology'],
  users: ['Users', 'Accounts and roles across all industries'],
};

const INDUSTRY_TYPES = ['cement', 'steel', 'chemicals', 'power', 'textiles', 'paper', 'glass', 'food'];
const ROLES: Role[] = ['admin', 'factory_owner', 'operator', 'viewer'];
const ROLE_LABEL: Record<Role, string> = {
  admin: 'Super admin', factory_owner: 'Industry admin', operator: 'Operator', viewer: 'Viewer',
};
const REFRESH_MS = 15_000;

const errMsg = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong');
const cap = (s: string | null | undefined) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : '—');

function complianceStatus(projectedPct: number | null): { tone: 'red' | 'amber' | 'green' | 'slate'; label: string } {
  if (projectedPct === null) return { tone: 'slate', label: 'No limit set' };
  if (projectedPct > 100) return { tone: 'red', label: 'Projected to exceed' };
  if (projectedPct >= 90) return { tone: 'amber', label: 'Approaching limit' };
  return { tone: 'green', label: 'On track' };
}

function PulseDot({ on }: { on: boolean }) {
  return (
    <span className="relative flex h-2.5 w-2.5">
      {on && <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-accent-green opacity-60" />}
      <span className={`relative inline-flex rounded-full h-2.5 w-2.5 ${on ? 'bg-accent-green' : 'bg-ink-faint'}`} />
    </span>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------
export default function AdminPage() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [section, setSection] = useState<Section>('overview');
  const [selected, setSelected] = useState<Selected | null>(null);
  const [industryTab, setIndustryTab] = useState<IndustryTab>('overview');

  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [tick, setTick] = useState(0); // bumps every auto-refresh so sections can reload

  useEffect(() => {
    if (!localStorage.getItem('token')) {
      router.push('/login');
      return;
    }
    api<User>('/auth/me')
      .then((u) => {
        if (u.role !== 'admin') router.push('/dashboard');
        else setUser(u);
      })
      .catch((e) => setAuthError(errMsg(e)));
  }, [router]);

  const loadOverview = useCallback(async () => {
    setRefreshing(true);
    try {
      setOverview(await api<AdminOverview>('/admin/overview'));
      setOverviewError(null);
    } catch (e) {
      setOverviewError(errMsg(e));
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (user) loadOverview();
  }, [user, loadOverview]);

  // Auto-refresh while on overview / simulation (not while drilled into an industry)
  useEffect(() => {
    if (!user || selected || (section !== 'overview' && section !== 'simulation')) return;
    const id = setInterval(() => {
      loadOverview();
      setTick((t) => t + 1);
    }, REFRESH_MS);
    return () => clearInterval(id);
  }, [user, selected, section, loadOverview]);

  const openIndustry = useCallback((row: Selected) => {
    setSelected({ id: row.id, name: row.name });
    setIndustryTab('overview');
    window.scrollTo({ top: 0 });
  }, []);

  if (authError) {
    return <div className="min-h-screen flex items-center justify-center p-6"><Notice tone="red">{authError}</Notice></div>;
  }
  if (!user) return <div className="min-h-screen flex items-center justify-center"><Spinner label="Loading console…" /></div>;

  // ---- Drill-down into one industry ----
  if (selected) {
    const nav: NavItem[] = [{ id: '__back', label: 'All industries', icon: Icons.back }, ...INDUSTRY_NAV];
    return (
      <Shell
        user={user}
        nav={nav}
        active={industryTab}
        onNavigate={(id) => {
          if (id === '__back') {
            setSelected(null);
            loadOverview();
          } else setIndustryTab(id as IndustryTab);
        }}
        title={`${selected.name} · ${INDUSTRY_TAB_TITLES[industryTab]}`}
        subtitle="Super admin view — full access to this industry"
        contextLabel={
          <div>
            <div className="text-[11px] text-white/40 uppercase tracking-wider font-mono">Viewing industry</div>
            <div className="font-medium mt-0.5 truncate">{selected.name}</div>
          </div>
        }
        actions={<Button size="sm" onClick={() => { setSelected(null); loadOverview(); }}>{Icons.back}<span className="hidden sm:inline">All industries</span></Button>}
      >
        <IndustryWorkspace tab={industryTab} user={user} factoryId={selected.id} onNavigate={setIndustryTab} />
      </Shell>
    );
  }

  // ---- Platform sections ----
  const [title, subtitle] = SECTION_TITLES[section];
  const nav = SECTION_NAV.map((n) =>
    n.id === 'overview' && overview?.totals.active_alerts ? { ...n, badge: overview.totals.active_alerts } : n);

  return (
    <Shell
      user={user}
      nav={nav}
      active={section}
      onNavigate={(id) => setSection(id as Section)}
      title={title}
      subtitle={section === 'overview' && overview ? `${subtitle} · ${overview.fy_label} · updated ${fmtDateTime(overview.generated_at)}` : subtitle}
      actions={section === 'overview' ? (
        <Button size="sm" onClick={loadOverview} disabled={refreshing}>{refreshing ? 'Refreshing…' : 'Refresh'}</Button>
      ) : undefined}
    >
      <motion.div key={section} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2 }}>
        {section === 'overview' && (
          <OverviewSection data={overview} error={overviewError} onOpen={openIndustry} onGoSimulation={() => setSection('simulation')} />
        )}
        {section === 'industries' && <IndustriesSection rows={overview?.industries ?? []} onOpen={openIndustry} onChanged={loadOverview} />}
        {section === 'simulation' && <SimulationSection tick={tick} onChanged={loadOverview} />}
        {section === 'settings' && <SettingsSection />}
        {section === 'users' && <UsersSection currentUserId={user.id} />}
      </motion.div>
    </Shell>
  );
}

// ---------------------------------------------------------------------------
// Overview
// ---------------------------------------------------------------------------
function SimulationStrip({ config, loop, onGo }: { config: PlatformConfig; loop: LoopStats; onGo: () => void }) {
  if (config.simulation_enabled) {
    return (
      <div className="flex flex-wrap items-center gap-3 px-4 py-2.5 rounded-xl border border-emerald-200 bg-emerald-50 text-sm text-emerald-800">
        <PulseDot on />
        <span className="font-medium">Live simulation running</span>
        <span className="text-emerald-700/80">· last tick {timeAgo(loop.last_tick)} · every {config.simulation_interval_sec}s</span>
        {loop.last_error && <span className="text-red-600">· last error: {loop.last_error}</span>}
        <button onClick={onGo} className="ml-auto text-xs font-medium underline underline-offset-2">Manage</button>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-3 px-4 py-2.5 rounded-xl border border-border bg-surface-elevated text-sm text-ink-muted">
      <PulseDot on={false} />
      <span>Simulation off — no synthetic data is being generated.</span>
      <button onClick={onGo} className="ml-auto text-xs font-medium text-ink underline underline-offset-2">Go to Simulation</button>
    </div>
  );
}

function OverviewSection({
  data, error, onOpen, onGoSimulation,
}: { data: AdminOverview | null; error: string | null; onOpen: (r: Selected) => void; onGoSimulation: () => void }) {
  const chartData = useMemo(
    () => (data?.industries ?? [])
      .map((r) => ({ name: r.name, scope1: r.fytd_scope1_t, scope2: r.fytd_scope2_t, total: r.fytd_total_t }))
      .sort((a, b) => b.total - a.total),
    [data],
  );

  if (!data) return error ? <Notice tone="red">{error}</Notice> : <Spinner label="Loading platform overview…" />;
  const t = data.totals;

  return (
    <div className="space-y-6">
      {error && <Notice tone="red">Refresh failed: {error}</Notice>}
      <SimulationStrip config={data.config} loop={data.simulation} onGo={onGoSimulation} />

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <Stat label="Industries" value={fmtNum(t.industries)} icon={Icons.industries} sub="onboarded" />
        <Stat label="Nodes online" value={<>{fmtNum(t.nodes_online)}<span className="text-ink-faint text-lg"> / {fmtNum(t.nodes)}</span></>}
          accent={t.nodes && t.nodes_online < t.nodes ? 'amber' : 'green'} icon={Icons.nodes} sub="stack nodes reporting" />
        <Stat label="CO2 today" value={fmtT(t.today_t, 2)} live={data.config.simulation_enabled} sub={`MTD ${fmtT(t.mtd_t)}`} />
        <Stat label={`FYTD total · ${data.fy_label}`} value={fmtT(t.fytd_total_t)} accent="green" icon={Icons.analytics}
          sub={<><span style={{ color: SCOPE1_COLOR }}>S1 {fmtT(t.fytd_scope1_t)}</span> · <span style={{ color: SCOPE2_COLOR }}>S2 {fmtT(t.fytd_scope2_t)}</span></>} />
        <Stat label="Active alerts" value={fmtNum(t.active_alerts)} accent={t.active_alerts ? 'red' : 'slate'} icon={Icons.alerts}
          sub={t.active_alerts ? 'across all industries' : 'all clear'} />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-5 gap-6">
        <Card className="p-5 xl:col-span-3">
          <CardHeader title="FYTD emissions by industry" subtitle={`${data.fy_label} · tonnes CO2 · Scope 1 (stack) + Scope 2 (electricity)`} />
          {chartData.length === 0 ? <Empty title="No industries yet" /> : (
            <div style={{ height: Math.max(220, chartData.length * 44 + 60) }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} layout="vertical" margin={{ left: 8, right: 16, top: 4, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#e5e5e5" />
                  <XAxis type="number" tick={{ fontSize: 11, fill: '#737373' }} tickFormatter={(v: number) => fmtNum(v)} />
                  <YAxis type="category" dataKey="name" width={130} tick={{ fontSize: 11, fill: '#525252' }} />
                  <Tooltip
                    cursor={{ fill: 'rgba(0,0,0,0.03)' }}
                    formatter={(v, name) => [fmtT(Number(v), 2), name === 'scope1' ? 'Scope 1 (direct)' : 'Scope 2 (electricity)']}
                    contentStyle={{ borderRadius: 12, border: '1px solid #e5e5e5', fontSize: 12 }}
                  />
                  <Legend formatter={(v) => (v === 'scope1' ? 'Scope 1' : 'Scope 2')} wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="scope1" stackId="a" fill={SCOPE1_COLOR} />
                  <Bar dataKey="scope2" stackId="a" fill={SCOPE2_COLOR} radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>

        <Card className="p-5 xl:col-span-2">
          <CardHeader title="Compliance outlook" subtitle="Bar = FYTD use of annual limit · tick = projected year-end" />
          {data.industries.length === 0 ? <Empty title="No industries yet" /> : (
            <ul className="space-y-4">
              {data.industries.map((r) => {
                const ytdPct = r.annual_limit_t ? (r.fytd_total_t / r.annual_limit_t) * 100 : null;
                const st = complianceStatus(r.annual_limit_t ? r.projected_utilisation_pct : null);
                return (
                  <li key={r.id}>
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <button onClick={() => onOpen(r)} className="text-sm font-medium text-ink hover:underline truncate text-left">{r.name}</button>
                      <Badge tone={st.tone}>{st.label}</Badge>
                    </div>
                    {ytdPct !== null ? (
                      <>
                        <LimitBar ytdPct={ytdPct} projectedPct={r.projected_utilisation_pct} />
                        <div className="flex justify-between text-[11px] text-ink-muted mt-1.5">
                          <span>{fmtT(r.fytd_total_t)} of {fmtT(r.annual_limit_t)} ({ytdPct.toFixed(1)}%)</span>
                          <span>Projected {fmtT(r.projected_total_t)} · {fmtPct(r.projected_utilisation_pct, 0, false)}</span>
                        </div>
                      </>
                    ) : (
                      <p className="text-[11px] text-ink-faint">No annual CO2 limit configured · projected {fmtT(r.projected_total_t)}</p>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>

      <Card className="overflow-hidden">
        <div className="p-5 pb-0"><CardHeader title="Industries" subtitle="Like-for-like comparisons vs the same elapsed period last day / week / month" /></div>
        {data.industries.length === 0 ? <Empty title="No industries onboarded">Add one from the Industries section.</Empty> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-wider text-ink-muted border-y border-border bg-surface-muted/60">
                  <th className="px-5 py-2.5 font-medium">Industry</th>
                  <th className="px-3 py-2.5 font-medium">Nodes</th>
                  <th className="px-3 py-2.5 font-medium">Today</th>
                  <th className="px-3 py-2.5 font-medium">Week to date</th>
                  <th className="px-3 py-2.5 font-medium">MTD</th>
                  <th className="px-3 py-2.5 font-medium">FYTD</th>
                  <th className="px-3 py-2.5 font-medium">Projected</th>
                  <th className="px-3 py-2.5 font-medium">Alerts</th>
                  <th className="px-3 py-2.5 font-medium">Sim</th>
                  <th className="px-5 py-2.5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.industries.map((r) => {
                  const projTone = r.projected_utilisation_pct === null ? 'text-ink-faint'
                    : r.projected_utilisation_pct > 100 ? 'text-red-600' : r.projected_utilisation_pct >= 90 ? 'text-amber-600' : 'text-ink';
                  return (
                    <tr key={r.id} className="hover:bg-surface-muted/50">
                      <td className="px-5 py-3">
                        <div className="font-medium text-ink">{r.name}</div>
                        <div className="text-[11px] text-ink-faint">{cap(r.industry)}{r.location ? ` · ${r.location}` : ''}</div>
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <span className={r.nodes_total && r.nodes_online < r.nodes_on ? 'text-amber-600' : 'text-ink'}>{r.nodes_online}</span>
                        <span className="text-ink-faint"> / {r.nodes_total}</span>
                        <div className="text-[11px] text-ink-faint">last {timeAgo(r.last_data)}</div>
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <div className="text-ink">{fmtCO2(r.today_kg)}</div>
                        <ChangePill size="xs" value={r.today_change_pct} />
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <div className="text-ink">{fmtCO2(r.week_kg)}</div>
                        <ChangePill size="xs" value={r.week_change_pct}
                          threshold={r.week_status === 'above_threshold' ? -Infinity : Infinity} />
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <div className="text-ink">{fmtCO2(r.month_kg)}</div>
                        <ChangePill size="xs" value={r.month_change_pct} />
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap text-ink">{fmtT(r.fytd_total_t)}</td>
                      <td className={`px-3 py-3 whitespace-nowrap ${projTone}`}>
                        {r.projected_utilisation_pct === null ? '—' : fmtPct(r.projected_utilisation_pct, 0, false)}
                      </td>
                      <td className="px-3 py-3"><Badge tone={r.active_alerts ? 'red' : 'slate'}>{r.active_alerts}</Badge></td>
                      <td className="px-3 py-3"><span title={r.simulation_enabled ? 'Simulation on' : 'Simulation off'}><PulseDot on={r.simulation_enabled} /></span></td>
                      <td className="px-5 py-3 text-right"><Button size="sm" onClick={() => onOpen(r)}>Open</Button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Industries
// ---------------------------------------------------------------------------
interface IndustryForm {
  name: string; industry: string; location: string; contact_email: string; contact_phone: string;
  cto_number: string; pcb_category: string; annual_co2_limit_t: string;
  daily_threshold_pct: string; weekly_threshold_pct: string; monthly_threshold_pct: string;
  owner_name: string; owner_email: string; owner_password: string; simulation_enabled: boolean;
}

const EMPTY_FORM: IndustryForm = {
  name: '', industry: 'cement', location: '', contact_email: '', contact_phone: '', cto_number: '',
  pcb_category: 'red', annual_co2_limit_t: '', daily_threshold_pct: '15', weekly_threshold_pct: '10',
  monthly_threshold_pct: '10', owner_name: '', owner_email: '', owner_password: '', simulation_enabled: true,
};

function IndustriesSection({ rows, onOpen, onChanged }: { rows: IndustryRow[]; onOpen: (r: Selected) => void; onChanged: () => void }) {
  const toast = useToast();
  const [factories, setFactories] = useState<Factory[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);

  const load = useCallback(() => {
    api<Factory[]>('/factories').then((f) => { setFactories(f); setError(null); }).catch((e) => setError(errMsg(e)));
  }, []);
  useEffect(load, [load]);

  const rowById = useMemo(() => new Map(rows.map((r) => [r.id, r])), [rows]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-ink-muted">{factories ? `${factories.length} industries on the platform` : ' '}</p>
        <Button variant="primary" onClick={() => setOpen(true)}>+ Add industry</Button>
      </div>
      {error && <Notice tone="red">{error}</Notice>}

      <Card className="overflow-hidden">
        {!factories ? (!error && <Spinner />) : factories.length === 0 ? (
          <Empty title="No industries yet">Use “Add industry” to onboard the first one.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-wider text-ink-muted border-b border-border bg-surface-muted/60">
                  <th className="px-5 py-2.5 font-medium">Industry</th>
                  <th className="px-3 py-2.5 font-medium">Owner</th>
                  <th className="px-3 py-2.5 font-medium">PCB / CTO</th>
                  <th className="px-3 py-2.5 font-medium">Annual limit</th>
                  <th className="px-3 py-2.5 font-medium">Nodes</th>
                  <th className="px-3 py-2.5 font-medium">Users</th>
                  <th className="px-3 py-2.5 font-medium">Alerts</th>
                  <th className="px-3 py-2.5 font-medium">Simulation</th>
                  <th className="px-5 py-2.5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {factories.map((f) => {
                  const r = rowById.get(f.id);
                  const pcbTone = f.pcb_category === 'red' ? 'red' : f.pcb_category === 'orange' ? 'amber' : f.pcb_category === 'green' ? 'green' : 'slate';
                  const sim = r?.simulation_enabled ?? f.simulation_enabled ?? false;
                  return (
                    <tr key={f.id} className="hover:bg-surface-muted/50">
                      <td className="px-5 py-3">
                        <div className="font-medium text-ink">{f.name}</div>
                        <div className="text-[11px] text-ink-faint">{cap(f.industry)}{f.location ? ` · ${f.location}` : ''}</div>
                      </td>
                      <td className="px-3 py-3 text-ink-muted text-xs">{r?.owner ?? f.contact_email ?? '—'}</td>
                      <td className="px-3 py-3">
                        {f.pcb_category ? <Badge tone={pcbTone}>{cap(f.pcb_category)}</Badge> : <span className="text-ink-faint">—</span>}
                        {f.cto_number && <div className="text-[11px] text-ink-faint mt-0.5">{f.cto_number}</div>}
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap text-ink">{fmtT(f.annual_co2_limit_t)}</td>
                      <td className="px-3 py-3 whitespace-nowrap text-ink">
                        {r ? <>{r.nodes_online}<span className="text-ink-faint"> / {r.nodes_total}</span></> : fmtNum(f.device_count ?? 0)}
                      </td>
                      <td className="px-3 py-3 text-ink">{fmtNum(f.user_count ?? 0)}</td>
                      <td className="px-3 py-3"><Badge tone={(f.active_alerts ?? 0) > 0 ? 'red' : 'slate'}>{f.active_alerts ?? 0}</Badge></td>
                      <td className="px-3 py-3"><Badge tone={sim ? 'green' : 'slate'}>{sim ? 'On' : 'Off'}</Badge></td>
                      <td className="px-5 py-3 text-right"><Button size="sm" onClick={() => onOpen(f)}>Open</Button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <AddIndustryModal
        open={open}
        onClose={() => setOpen(false)}
        onCreated={(f) => { setOpen(false); toast(`${f.name} onboarded`); load(); onChanged(); }}
      />
    </div>
  );
}

function AddIndustryModal({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (f: Factory) => void }) {
  const [form, setForm] = useState<IndustryForm>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { if (open) { setForm(EMPTY_FORM); setError(null); } }, [open]);

  const set = <K extends keyof IndustryForm>(k: K, v: IndustryForm[K]) => setForm((f) => ({ ...f, [k]: v }));
  const str = (v: string) => (v.trim() ? v.trim() : null);
  const num = (v: string) => (v.trim() === '' ? null : Number(v));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (form.owner_password.length < 6) { setError('Owner password must be at least 6 characters'); return; }
    setSaving(true);
    setError(null);
    try {
      const created = await api<Factory>('/admin/industries', {
        method: 'POST',
        body: JSON.stringify({
          name: form.name.trim(),
          industry: form.industry,
          location: str(form.location),
          contact_email: str(form.contact_email),
          contact_phone: str(form.contact_phone),
          cto_number: str(form.cto_number),
          pcb_category: form.pcb_category,
          annual_co2_limit_t: num(form.annual_co2_limit_t),
          daily_threshold_pct: num(form.daily_threshold_pct) ?? 15,
          weekly_threshold_pct: num(form.weekly_threshold_pct) ?? 10,
          monthly_threshold_pct: num(form.monthly_threshold_pct) ?? 10,
          owner_name: form.owner_name.trim(),
          owner_email: form.owner_email.trim(),
          owner_password: form.owner_password,
          simulation_enabled: form.simulation_enabled,
        }),
      });
      onCreated(created);
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Add industry" wide>
      <form onSubmit={submit} className="space-y-6">
        <div>
          <h4 className="text-xs font-semibold text-ink uppercase tracking-wider mb-3">Industry</h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Name *"><input required className={inputCls} value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="e.g. Kaveri Cement Works – Unit 2" /></Field>
            <Field label="Sector">
              <select className={inputCls} value={form.industry} onChange={(e) => set('industry', e.target.value)}>
                {INDUSTRY_TYPES.map((t) => <option key={t} value={t}>{cap(t)}</option>)}
              </select>
            </Field>
            <Field label="Location"><input className={inputCls} value={form.location} onChange={(e) => set('location', e.target.value)} placeholder="City, State" /></Field>
            <Field label="PCB category">
              <select className={inputCls} value={form.pcb_category} onChange={(e) => set('pcb_category', e.target.value)}>
                <option value="red">Red</option><option value="orange">Orange</option><option value="green">Green</option>
              </select>
            </Field>
            <Field label="Contact email"><input type="email" className={inputCls} value={form.contact_email} onChange={(e) => set('contact_email', e.target.value)} /></Field>
            <Field label="Contact phone"><input className={inputCls} value={form.contact_phone} onChange={(e) => set('contact_phone', e.target.value)} /></Field>
            <Field label="CTO number" hint="Consent to Operate from the State PCB"><input className={inputCls} value={form.cto_number} onChange={(e) => set('cto_number', e.target.value)} /></Field>
            <Field label="Annual CO2 limit (t)" hint="Leave blank if no cap applies">
              <input type="number" min={0} step="any" className={inputCls} value={form.annual_co2_limit_t} onChange={(e) => set('annual_co2_limit_t', e.target.value)} />
            </Field>
          </div>
        </div>

        <div>
          <h4 className="text-xs font-semibold text-ink uppercase tracking-wider mb-3">Alert thresholds (% increase vs previous period)</h4>
          <div className="grid grid-cols-3 gap-4">
            <Field label="Daily %"><input type="number" min={0} step="any" className={inputCls} value={form.daily_threshold_pct} onChange={(e) => set('daily_threshold_pct', e.target.value)} /></Field>
            <Field label="Weekly %"><input type="number" min={0} step="any" className={inputCls} value={form.weekly_threshold_pct} onChange={(e) => set('weekly_threshold_pct', e.target.value)} /></Field>
            <Field label="Monthly %"><input type="number" min={0} step="any" className={inputCls} value={form.monthly_threshold_pct} onChange={(e) => set('monthly_threshold_pct', e.target.value)} /></Field>
          </div>
        </div>

        <div>
          <h4 className="text-xs font-semibold text-ink uppercase tracking-wider mb-3">Owner login</h4>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Field label="Full name *"><input required className={inputCls} value={form.owner_name} onChange={(e) => set('owner_name', e.target.value)} /></Field>
            <Field label="Email *"><input required type="email" className={inputCls} value={form.owner_email} onChange={(e) => set('owner_email', e.target.value)} /></Field>
            <Field label="Password *" hint="Min 6 characters"><input required type="password" minLength={6} className={inputCls} value={form.owner_password} onChange={(e) => set('owner_password', e.target.value)} /></Field>
          </div>
          <p className="text-[11px] text-ink-faint mt-2">The owner logs in at /login and adds stack nodes from their dashboard.</p>
        </div>

        <div className="flex items-center justify-between gap-4 rounded-xl border border-border px-4 py-3">
          <div>
            <div className="text-sm font-medium text-ink">Synthetic data stream</div>
            <div className="text-[11px] text-ink-faint">Generate simulated readings for this industry&apos;s switched-on nodes</div>
          </div>
          <Toggle checked={form.simulation_enabled} onChange={(v) => set('simulation_enabled', v)} label="Simulation" />
        </div>

        {error && <Notice tone="red">{error}</Notice>}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={saving}>{saving ? 'Creating…' : 'Create industry'}</Button>
        </div>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Simulation
// ---------------------------------------------------------------------------
function SimulationSection({ tick, onChanged }: { tick: number; onChanged: () => void }) {
  const toast = useToast();
  const [status, setStatus] = useState<SimStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [interval, setIntervalSec] = useState('');

  const load = useCallback(async () => {
    try {
      const s = await api<SimStatus>('/simulator/status');
      setStatus(s);
      setError(null);
      return s;
    } catch (e) {
      setError(errMsg(e));
      return null;
    }
  }, []);

  useEffect(() => { load().then((s) => s && setIntervalSec(String(s.interval_sec))); }, [load]);
  useEffect(() => { if (tick) load(); }, [tick, load]);

  const run = async (key: string, fn: () => Promise<unknown>, okMsg?: string) => {
    setBusy(key);
    try {
      await fn();
      if (okMsg) toast(okMsg);
      await load();
      onChanged();
    } catch (e) {
      toast(errMsg(e));
      setError(errMsg(e));
    } finally {
      setBusy(null);
    }
  };

  const putConfig = (body: Partial<PlatformConfig>) => api<PlatformConfig>('/admin/config', { method: 'PUT', body: JSON.stringify(body) });
  const setIndustry = (id: number, enabled: boolean) => api<Factory>(`/admin/industries/${id}/simulation?enabled=${enabled}`, { method: 'POST' });

  const saveInterval = () => {
    const n = Math.round(Number(interval));
    if (!Number.isFinite(n) || n < 5 || n > 300) { toast('Interval must be between 5 and 300 seconds'); return; }
    run('interval', () => putConfig({ simulation_interval_sec: n }), `Interval set to ${n}s`);
  };

  const setAll = (enabled: boolean) => {
    if (!status) return;
    const targets = status.industries.filter((i) => i.simulation_enabled !== enabled);
    run(enabled ? 'all-on' : 'all-off', () => Promise.all(targets.map((i) => setIndustry(i.id, enabled))),
      `Simulation ${enabled ? 'enabled' : 'disabled'} for ${targets.length} ${targets.length === 1 ? 'industry' : 'industries'}`);
  };

  const pushTick = async () => {
    setBusy('tick');
    try {
      const r = await api<{ readings: number; backfilled: number }>('/simulator/tick', { method: 'POST' });
      toast(`${r.readings} readings, ${r.backfilled} back-filled`);
      await load();
      onChanged();
    } catch (e) {
      toast(errMsg(e));
    } finally {
      setBusy(null);
    }
  };

  if (!status) return error ? <Notice tone="red">{error}</Notice> : <Spinner label="Loading simulator…" />;
  const loop = status.loop;
  const activeIndustries = status.industries.filter((i) => i.simulation_enabled).length;

  return (
    <div className="space-y-6">
      <Notice tone="slate">
        ESP32 nodes are not installed yet. When simulation is ON, every N seconds each switched-ON node of a selected industry
        receives a synthetic reading in exactly the ESP32 payload format; it goes through the same ingestion pipeline, roll-ups,
        comparisons and alerts as real data. Gaps (e.g. server asleep) are back-filled at the node&apos;s sampling interval, like an
        ESP32 replaying its offline buffer.
      </Notice>
      {error && <Notice tone="red">{error}</Notice>}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="p-5 lg:col-span-1">
          <CardHeader title="Master switch" subtitle="Global on/off for all synthetic streams" />
          <div className="flex items-center justify-between gap-4 rounded-xl border border-border px-4 py-3">
            <div className="flex items-center gap-3">
              <PulseDot on={status.enabled} />
              <span className="text-sm font-medium text-ink">{status.enabled ? 'Simulation running' : 'Simulation off'}</span>
            </div>
            <Toggle checked={status.enabled} disabled={busy === 'master'} label="Master simulation switch"
              onChange={(v) => run('master', () => putConfig({ simulation_enabled: v }), v ? 'Simulation switched ON' : 'Simulation switched OFF')} />
          </div>
          <div className="mt-5">
            <Field label="Tick interval (seconds)" hint="5–300 s. Each tick sends one reading per switched-on node.">
              <div className="flex gap-2">
                <input type="number" min={5} max={300} className={inputCls} value={interval} onChange={(e) => setIntervalSec(e.target.value)} />
                <Button onClick={saveInterval} disabled={busy === 'interval' || Number(interval) === status.interval_sec}>Save</Button>
              </div>
            </Field>
          </div>
          {!status.enabled && activeIndustries > 0 && (
            <p className="text-[11px] text-amber-700 mt-4">{activeIndustries} industries are selected but the master switch is off — no data is generated.</p>
          )}
        </Card>

        <Card className="p-5 lg:col-span-2">
          <CardHeader title="Simulation loop" subtitle="Background generator on the API server"
            right={<Button size="sm" variant="primary" onClick={pushTick} disabled={busy === 'tick'}>{busy === 'tick' ? 'Running…' : 'Push one tick now'}</Button>} />
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
            {[
              ['Loop', loop.running ? <span key="r" className="text-accent-green">Running</span> : <span key="s" className="text-ink-faint">Stopped</span>],
              ['Last tick', timeAgo(loop.last_tick)],
              ['Ticks', fmtNum(loop.ticks)],
              ['Readings', fmtNum(loop.readings)],
              ['Back-filled', fmtNum(loop.backfilled)],
            ].map(([label, value]) => (
              <div key={String(label)} className="rounded-xl bg-surface-muted px-3 py-3">
                <div className="text-[11px] uppercase tracking-wider text-ink-muted">{label}</div>
                <div className="text-lg font-semibold text-ink mt-1">{value}</div>
              </div>
            ))}
          </div>
          {loop.last_error ? (
            <p className="mt-4 text-xs text-red-600 font-mono break-all">Last error: {loop.last_error}</p>
          ) : (
            <p className="mt-4 text-xs text-ink-faint">Counters are since the API server last started · auto-refresh every 15 s.</p>
          )}
        </Card>
      </div>

      <Card className="p-5">
        <CardHeader title="Per-industry streams" subtitle={`${activeIndustries} of ${status.industries.length} industries selected`}
          right={
            <div className="flex gap-2">
              <Button size="sm" onClick={() => setAll(true)} disabled={!!busy}>Enable all</Button>
              <Button size="sm" onClick={() => setAll(false)} disabled={!!busy}>Disable all</Button>
            </div>
          } />
        {status.industries.length === 0 ? <Empty title="No industries yet" /> : (
          <ul className="divide-y divide-border">
            {status.industries.map((i) => (
              <li key={i.id} className="flex items-center justify-between gap-4 py-3">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-ink truncate">{i.name}</div>
                  <div className="text-[11px] text-ink-faint">
                    {i.nodes_on} switched-on {i.nodes_on === 1 ? 'node' : 'nodes'}
                    {i.simulation_enabled && i.nodes_on === 0 && <span className="text-amber-600"> · add / switch on a node to receive data</span>}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <Badge tone={i.simulation_enabled ? (status.enabled ? 'green' : 'amber') : 'slate'}>
                    {i.simulation_enabled ? (status.enabled ? 'Streaming' : 'Paused (master off)') : 'Off'}
                  </Badge>
                  <Toggle checked={i.simulation_enabled} disabled={busy === `ind-${i.id}`} label={`Simulation for ${i.name}`}
                    onChange={(v) => run(`ind-${i.id}`, () => setIndustry(i.id, v), `${i.name}: simulation ${v ? 'ON' : 'OFF'}`)} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <SyntheticPreview />
    </div>
  );
}

function SyntheticPreview() {
  const [devices, setDevices] = useState<Device[] | null>(null);
  const [factories, setFactories] = useState<Map<number, string>>(new Map());
  const [deviceId, setDeviceId] = useState('');
  const [minutes, setMinutes] = useState(60);
  const [data, setData] = useState<SyntheticResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([api<Device[]>('/devices'), api<Factory[]>('/factories')])
      .then(([d, f]) => {
        setDevices(d);
        setFactories(new Map(f.map((x) => [x.id, x.name])));
        if (d.length) setDeviceId(d[0].device_id);
      })
      .catch((e) => setError(errMsg(e)));
  }, []);

  useEffect(() => {
    if (!deviceId) return;
    let cancelled = false;
    setLoading(true);
    api<SyntheticResponse>(`/simulator/synthetic?device_id=${encodeURIComponent(deviceId)}&minutes=${minutes}`)
      .then((r) => { if (!cancelled) { setData(r); setError(null); } })
      .catch((e) => { if (!cancelled) setError(errMsg(e)); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [deviceId, minutes]);

  const series = useMemo(() => (data?.payloads ?? []).map((p) => ({
    t: new Date(p.timestamp).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false }),
    rate: p._derived.co2_kg_h,
    co2: p.co2_pct,
  })), [data]);

  const last = data?.payloads[data.payloads.length - 1];
  const lastPayload = useMemo(() => {
    if (!last) return null;
    const { _derived: _omit, ...rest } = last;
    void _omit;
    return rest;
  }, [last]);

  return (
    <Card className="p-5">
      <CardHeader title="Synthetic payload preview" subtitle="Generated on the fly, not stored — what a node would send over the selected window"
        right={
          <div className="flex flex-wrap gap-2">
            <select className={`${inputCls} !w-auto`} value={deviceId} onChange={(e) => setDeviceId(e.target.value)} disabled={!devices?.length}>
              {(devices ?? []).map((d) => (
                <option key={d.id} value={d.device_id}>{d.device_name} · {factories.get(d.factory_id) ?? `#${d.factory_id}`}</option>
              ))}
            </select>
            <select className={`${inputCls} !w-auto`} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>
              <option value={15}>15 min</option><option value={60}>1 hour</option><option value={360}>6 hours</option>
            </select>
          </div>
        } />
      {error && <div className="mb-4"><Notice tone="red">{error}</Notice></div>}
      {devices && devices.length === 0 ? (
        <Empty title="No stack nodes registered">Industry owners add nodes from their dashboard (or open an industry → Nodes).</Empty>
      ) : !data ? (loading || !devices ? <Spinner /> : null) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
          <div>
            <div className="flex items-baseline justify-between mb-2">
              <span className="text-xs font-medium text-ink-muted">CO2 mass rate (kg/h) · derived by the backend</span>
              <span className="text-[11px] text-ink-faint">{data.count} samples · every {data.interval_sec}s{loading ? ' · updating…' : ''}</span>
            </div>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={series} margin={{ left: 0, right: 8, top: 8, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e5e5e5" />
                  <XAxis dataKey="t" tick={{ fontSize: 11, fill: '#737373' }} minTickGap={32} />
                  <YAxis tick={{ fontSize: 11, fill: '#737373' }} width={48} domain={['auto', 'auto']} />
                  <Tooltip
                    formatter={(v, name) => (name === 'rate' ? [`${fmtNum(Number(v), 1)} kg/h`, 'CO2 rate'] : [`${v}%`, 'CO2'])}
                    contentStyle={{ borderRadius: 12, border: '1px solid #e5e5e5', fontSize: 12 }}
                  />
                  <Line type="monotone" dataKey="rate" stroke={SCOPE1_COLOR} strokeWidth={2} dot={false} isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
            {last && (
              <p className="text-[11px] text-ink-faint mt-2">
                Last sample: flow {fmtNum(last._derived.flow_nm3h)} Nm³/h × {last.co2_pct}% CO2 × 1.977 kg/Nm³ = {fmtNum(last._derived.co2_kg_h, 1)} kg/h
              </p>
            )}
          </div>
          <div>
            <div className="text-xs font-medium text-ink-muted mb-2">This is exactly what POST /ingest receives from an ESP32</div>
            <pre className="text-[12px] leading-relaxed font-mono bg-ink text-emerald-200 rounded-xl p-4 overflow-x-auto">
              {lastPayload ? JSON.stringify(lastPayload, null, 2) : '—'}
            </pre>
          </div>
        </div>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------
function SettingsSection() {
  const toast = useToast();
  const [cfg, setCfg] = useState<PlatformConfig | null>(null);
  const [factor, setFactor] = useState('');
  const [source, setSource] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<PlatformConfig>('/admin/config')
      .then((c) => { setCfg(c); setFactor(String(c.grid_emission_factor)); setSource(c.emission_factor_source ?? ''); })
      .catch((e) => setError(errMsg(e)));
  }, []);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const f = Number(factor);
    if (!Number.isFinite(f) || f <= 0 || f >= 5) { setError('Emission factor must be between 0 and 5 kg CO2/kWh'); return; }
    setSaving(true);
    setError(null);
    try {
      const c = await api<PlatformConfig>('/admin/config', {
        method: 'PUT',
        body: JSON.stringify({ grid_emission_factor: f, emission_factor_source: source.trim() || null }),
      });
      setCfg(c);
      toast('Grid emission factor saved');
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setSaving(false);
    }
  };

  if (!cfg) return error ? <Notice tone="red">{error}</Notice> : <Spinner />;

  return (
    <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
      <Card className="p-5">
        <CardHeader title="Grid emission factor" subtitle="Used to convert monthly electricity (kWh) into Scope 2 CO2" />
        <form onSubmit={save} className="space-y-4">
          <Field label="Emission factor (kg CO2 / kWh)"
            hint="Default 0.727 kg CO2/kWh — CEA CO2 Baseline Database v20.0 (FY 2023-24). Applied to new/updated electricity entries; past entries keep the factor they were computed with.">
            <input type="number" step="0.001" min={0} max={5} className={inputCls} value={factor} onChange={(e) => setFactor(e.target.value)} />
          </Field>
          <Field label="Source / reference">
            <input className={inputCls} value={source} onChange={(e) => setSource(e.target.value)} placeholder="CEA CO2 Baseline Database v20.0" />
          </Field>
          {error && <Notice tone="red">{error}</Notice>}
          <div className="flex items-center justify-between gap-3">
            <span className="text-[11px] text-ink-faint">Current: {cfg.grid_emission_factor} kg/kWh{cfg.emission_factor_source ? ` · ${cfg.emission_factor_source}` : ''}</span>
            <Button type="submit" variant="primary" disabled={saving}>{saving ? 'Saving…' : 'Save'}</Button>
          </div>
        </form>
      </Card>

      <Card className="p-5">
        <CardHeader title="CO2 methodology" subtitle="How carbonseed computes emissions (GHG Protocol scopes)" />
        <div className="space-y-5 text-sm">
          <div>
            <div className="flex items-center gap-2 mb-1.5">
              <span className="w-2.5 h-2.5 rounded-sm" style={{ background: SCOPE1_COLOR }} />
              <span className="font-medium text-ink">Scope 1 — direct (stack nodes)</span>
            </div>
            <code className="block text-xs bg-surface-muted rounded-lg px-3 py-2 font-mono text-ink">
              CO2 kg/h = CO2 % / 100 × flow Nm³/h × 1.977
            </code>
            <p className="text-xs text-ink-muted mt-1.5">
              Flow is normalised to 0 °C / 1 atm from stack velocity, diameter, flue temperature and pressure.
              1.977 kg/Nm³ is the density of CO2 at normal conditions. Hourly rates are integrated over each sampling interval
              and rolled up to day, week, month and financial year.
            </p>
          </div>
          <div>
            <div className="flex items-center gap-2 mb-1.5">
              <span className="w-2.5 h-2.5 rounded-sm" style={{ background: SCOPE2_COLOR }} />
              <span className="font-medium text-ink">Scope 2 — indirect (purchased electricity)</span>
            </div>
            <code className="block text-xs bg-surface-muted rounded-lg px-3 py-2 font-mono text-ink">
              CO2 kg = kWh × {cfg.grid_emission_factor} kg CO2/kWh
            </code>
            <p className="text-xs text-ink-muted mt-1.5">Entered monthly by each industry from its electricity bill.</p>
          </div>
          <div>
            <div className="font-medium text-ink mb-1.5">Total</div>
            <code className="block text-xs bg-surface-muted rounded-lg px-3 py-2 font-mono text-ink">Total = Scope 1 + Scope 2</code>
            <p className="text-xs text-ink-muted mt-1.5">
              Compliance is tracked per Indian financial year (April–March) against each industry&apos;s annual CO2 limit,
              with a year-end projection from the run-rate so far.
            </p>
          </div>
        </div>
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Users
// ---------------------------------------------------------------------------
function UsersSection({ currentUserId }: { currentUserId: number }) {
  const toast = useToast();
  const [users, setUsers] = useState<User[] | null>(null);
  const [factoryNames, setFactoryNames] = useState<Map<number, string>>(new Map());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [query, setQuery] = useState('');

  useEffect(() => {
    Promise.all([api<User[]>('/auth/users'), api<Factory[]>('/factories')])
      .then(([u, f]) => { setUsers(u); setFactoryNames(new Map(f.map((x) => [x.id, x.name]))); })
      .catch((e) => setError(errMsg(e)));
  }, []);

  const changeRole = async (u: User, role: Role) => {
    setBusy(u.id);
    try {
      const updated = await api<User>(`/auth/users/${u.id}/role?role=${role}`, { method: 'PUT' });
      setUsers((list) => (list ?? []).map((x) => (x.id === u.id ? updated : x)));
      toast(`${u.full_name} is now ${ROLE_LABEL[role]}`);
    } catch (e) {
      toast(errMsg(e));
      setError(errMsg(e));
    } finally {
      setBusy(null);
    }
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!users || !q) return users ?? [];
    return users.filter((u) => u.full_name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q)
      || (u.factory_id !== null && (factoryNames.get(u.factory_id) ?? '').toLowerCase().includes(q)));
  }, [users, query, factoryNames]);

  if (!users) return error ? <Notice tone="red">{error}</Notice> : <Spinner />;

  return (
    <div className="space-y-4">
      {error && <Notice tone="red">{error}</Notice>}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-ink-muted">{users.length} users</p>
        <input className={`${inputCls} sm:!w-72`} placeholder="Search name, email or industry" value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>
      <Card className="overflow-hidden">
        {filtered.length === 0 ? <Empty title="No users match" /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-wider text-ink-muted border-b border-border bg-surface-muted/60">
                  <th className="px-5 py-2.5 font-medium">Name</th>
                  <th className="px-3 py-2.5 font-medium">Email</th>
                  <th className="px-3 py-2.5 font-medium">Industry</th>
                  <th className="px-3 py-2.5 font-medium">Status</th>
                  <th className="px-3 py-2.5 font-medium">Joined</th>
                  <th className="px-5 py-2.5 font-medium">Role</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filtered.map((u) => (
                  <tr key={u.id} className="hover:bg-surface-muted/50">
                    <td className="px-5 py-3 font-medium text-ink">{u.full_name}{u.id === currentUserId && <span className="ml-2"><Badge tone="blue">You</Badge></span>}</td>
                    <td className="px-3 py-3 text-ink-muted">{u.email}</td>
                    <td className="px-3 py-3 text-ink">
                      {u.factory_id === null ? <span className="text-ink-faint">Platform</span> : factoryNames.get(u.factory_id) ?? `#${u.factory_id}`}
                    </td>
                    <td className="px-3 py-3"><Badge tone={u.is_active ? 'green' : 'slate'}>{u.is_active ? 'Active' : 'Inactive'}</Badge></td>
                    <td className="px-3 py-3 text-ink-muted whitespace-nowrap">{fmtDateTime(u.created_at)}</td>
                    <td className="px-5 py-3">
                      <select className={`${inputCls} !w-auto !py-1.5`} value={u.role}
                        disabled={busy === u.id || u.id === currentUserId}
                        title={u.id === currentUserId ? 'You cannot change your own role' : undefined}
                        onChange={(e) => changeRole(u, e.target.value as Role)}>
                        {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
