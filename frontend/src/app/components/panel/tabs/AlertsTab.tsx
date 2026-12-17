'use client';

import { useCallback, useEffect, useState } from 'react';
import { Alert, api, Factory, withFactory } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';
import { Badge, Button, Card, Empty, Notice, Spinner, useToast } from '../ui';
import type { TabProps } from '../IndustryWorkspace';

const TYPE_LABEL: Record<string, string> = {
  daily_increase: 'Day over day', weekly_increase: 'Week over week', monthly_increase: 'Month over month',
  annual_limit: 'Annual limit', emission_spike: 'Emission spike',
};
type Filter = 'all' | 'active' | 'acknowledged' | 'resolved';

export function AlertsTab({ factoryId, onNavigate }: TabProps) {
  const [alerts, setAlerts] = useState<Alert[] | null>(null);
  const [factory, setFactory] = useState<Factory | null>(null);
  const [filter, setFilter] = useState<Filter>('active');
  const [error, setError] = useState('');
  const toast = useToast();

  const load = useCallback(() => {
    const q = filter === 'all' ? '/alerts?limit=200' : `/alerts?status=${filter}&limit=200`;
    api<Alert[]>(withFactory(q, factoryId)).then(setAlerts).catch((e) => setError(e.message));
  }, [filter, factoryId]);

  useEffect(() => { setAlerts(null); load(); }, [load]);
  useEffect(() => {
    api<Factory[]>('/factories').then((fs) => setFactory(fs.find((f) => (factoryId ? f.id === factoryId : true)) || null)).catch(() => {});
  }, [factoryId]);

  const act = async (a: Alert, action: 'acknowledge' | 'resolve') => {
    try {
      await api(`/alerts/${a.id}/${action}`, { method: 'POST' });
      toast(action === 'acknowledge' ? 'Alert acknowledged' : 'Alert resolved');
      load();
    } catch (e: any) { toast(e.message); }
  };

  return (
    <div className="space-y-6">
      {factory && (
        <Card className="p-5">
          <div className="flex flex-wrap items-center gap-x-8 gap-y-3 text-sm">
            <span className="text-xs font-medium text-ink-muted uppercase tracking-wider">Active rules</span>
            <span>Day over day &gt; <b>{factory.daily_threshold_pct ?? 15}%</b></span>
            <span>Week over week &gt; <b>{factory.weekly_threshold_pct ?? 10}%</b></span>
            <span>Month over month &gt; <b>{factory.monthly_threshold_pct ?? 10}%</b></span>
            <span>Annual limit projection ≥ <b>90%</b> / <b>100%</b></span>
            <span>Device spike &gt; <b>130%</b> of 7-day typical</span>
            <button className="ml-auto text-xs text-ink-muted hover:text-ink underline" onClick={() => onNavigate('settings')}>Change thresholds</button>
          </div>
        </Card>
      )}

      <div className="inline-flex bg-surface-elevated border border-border rounded-xl p-1">
        {(['active', 'acknowledged', 'resolved', 'all'] as Filter[]).map((f) => (
          <button key={f} onClick={() => setFilter(f)}
            className={`px-4 py-1.5 text-sm rounded-lg capitalize transition-all ${filter === f ? 'bg-ink text-white' : 'text-ink-muted hover:text-ink'}`}>{f}</button>
        ))}
      </div>

      {error && <Notice tone="red">{error}</Notice>}
      {!alerts ? <Spinner /> : !alerts.length ? (
        <Card><Empty title={filter === 'active' ? 'No active alerts' : 'Nothing here'}>Emissions are within the configured thresholds.</Empty></Card>
      ) : (
        <div className="space-y-3">
          {alerts.map((a) => (
            <Card key={a.id} className="p-5">
              <div className="flex items-start gap-4">
                <div className={`w-1 self-stretch rounded-full ${a.severity === 'critical' ? 'bg-red-500' : a.severity === 'warning' ? 'bg-amber-500' : 'bg-sky-500'}`} />
                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 mb-1">
                    <span className="font-semibold text-ink">{a.title}</span>
                    <Badge tone={a.severity === 'critical' ? 'red' : a.severity === 'warning' ? 'amber' : 'blue'}>{a.severity}</Badge>
                    <Badge>{TYPE_LABEL[a.alert_type] || a.alert_type}</Badge>
                  </div>
                  <p className="text-sm text-ink-muted">{a.message}</p>
                  <p className="text-[11px] text-ink-faint mt-2">
                    Raised {fmtDateTime(a.triggered_at)}
                    {a.acknowledged_at && ` · acknowledged ${fmtDateTime(a.acknowledged_at)}`}
                    {a.resolved_at && ` · resolved ${fmtDateTime(a.resolved_at)}`}
                  </p>
                </div>
                <div className="flex flex-col items-end gap-2 shrink-0">
                  <Badge tone={a.status === 'active' ? 'red' : a.status === 'acknowledged' ? 'amber' : 'green'}>{a.status}</Badge>
                  {a.status === 'active' && <Button size="sm" onClick={() => act(a, 'acknowledge')}>Acknowledge</Button>}
                  {a.status !== 'resolved' && <Button size="sm" variant="ghost" onClick={() => act(a, 'resolve')}>Resolve</Button>}
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
