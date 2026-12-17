'use client';

import { User } from '@/lib/api';
import { Icons, NavItem } from './Shell';
import { OverviewTab } from './tabs/OverviewTab';
import { AnalyticsTab } from './tabs/AnalyticsTab';
import { NodesTab } from './tabs/NodesTab';
import { ElectricityTab } from './tabs/ElectricityTab';
import { AlertsTab } from './tabs/AlertsTab';
import { ReportsTab } from './tabs/ReportsTab';
import { SettingsTab } from './tabs/SettingsTab';

export type IndustryTab = 'overview' | 'analytics' | 'nodes' | 'electricity' | 'alerts' | 'reports' | 'settings';

export const INDUSTRY_NAV: NavItem[] = [
  { id: 'overview', label: 'Overview', icon: Icons.overview },
  { id: 'analytics', label: 'Analytics', icon: Icons.analytics },
  { id: 'nodes', label: 'Nodes', icon: Icons.nodes },
  { id: 'electricity', label: 'Electricity', icon: Icons.electricity },
  { id: 'alerts', label: 'Alerts', icon: Icons.alerts },
  { id: 'reports', label: 'Reports', icon: Icons.reports },
  { id: 'settings', label: 'Settings', icon: Icons.settings },
];

export const INDUSTRY_TAB_TITLES: Record<IndustryTab, string> = {
  overview: 'Emissions overview',
  analytics: 'Analytics & comparisons',
  nodes: 'Stack nodes',
  electricity: 'Electricity · Scope 2',
  alerts: 'Alerts',
  reports: 'Reports & compliance',
  settings: 'Settings & thresholds',
};

/**
 * Everything an industry sees. Used by /dashboard (own factory, factoryId = null)
 * and by the super-admin console when drilling into one industry (factoryId set).
 */
export function IndustryWorkspace({
  tab, user, factoryId, onNavigate,
}: {
  tab: IndustryTab;
  user: User;
  factoryId: number | null;
  onNavigate: (tab: IndustryTab) => void;
}) {
  const canManage = user.role === 'admin' || user.role === 'factory_owner';
  const isAdmin = user.role === 'admin';
  const props = { factoryId, canManage, isAdmin, onNavigate };
  switch (tab) {
    case 'overview': return <OverviewTab {...props} />;
    case 'analytics': return <AnalyticsTab {...props} />;
    case 'nodes': return <NodesTab {...props} />;
    case 'electricity': return <ElectricityTab {...props} />;
    case 'alerts': return <AlertsTab {...props} />;
    case 'reports': return <ReportsTab {...props} />;
    case 'settings': return <SettingsTab {...props} />;
    default: return null;
  }
}

export interface TabProps {
  factoryId: number | null;
  canManage: boolean;
  isAdmin: boolean;
  onNavigate: (tab: IndustryTab) => void;
}
