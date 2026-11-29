import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ArrowRight, CheckCircle2, ClipboardCheck, FileWarning, Lock, ShieldAlert, Upload } from 'lucide-react';
import { Link } from 'react-router';
import { useTitle } from '../../components/brand';
import { SERIES, StackedBars } from '../../components/charts';
import { Alert, Card, CardHeader, EmptyState, LinkButton, PageHeader, Spinner, Stat } from '../../components/ui';
import { useI18n } from '../../i18n';
import { api, call } from '../../lib/api';
import { companyPath, useCompany } from '../../lib/company';
import { errorText } from '../../lib/errors';
import { fmtDate, fmtINRCompact, fmtMonth, fmtNumber } from '../../lib/format';
import { useLabels } from './shared';

export function Overview() {
  const { t, lang } = useI18n();
  useTitle(t.overview.title);
  const { companyId, company } = useCompany();
  const L = useLabels();
  const q = useQuery({ queryKey: ['overview', companyId], queryFn: () => call(api.c[':companyId'].overview.$get({ param: { companyId } })) });

  if (q.isLoading) return <Spinner />;
  if (q.isError || !q.data) return <Alert kind="error">{errorText(t, q.error)}</Alert>;
  const d = q.data;
  const p = (s: string) => companyPath(companyId, s);
  const tco2 = (v: number) => fmtNumber(v, lang, 2);

  const actionView = (a: (typeof d.actions)[number]) => {
    switch (a.code) {
      case 'pending_reviews':
        return { icon: ClipboardCheck, text: t.overview.actions.pending_reviews(a.count ?? 0), to: p('review') };
      case 'consent_expiring':
        return { icon: ShieldAlert, text: t.overview.actions.consent_expiring(a.title ?? '', fmtDate(a.date, lang)), to: p('compliance') };
      case 'pilot_ending':
        return { icon: AlertTriangle, text: t.overview.actions.pilot_ending(fmtDate(a.date, lang)), to: null };
      case 'factor_missing':
        return { icon: FileWarning, text: t.overview.actions.factor_missing(L.category(a.title)), to: p('emissions') };
      case 'data_missing':
        return { icon: Upload, text: t.overview.actions.data_missing(a.count ?? 0), to: p('upload') };
      case 'lock_month':
        return { icon: Lock, text: t.overview.actions.lock_month(fmtMonth(a.month ?? '', lang)), to: p('emissions') };
      case 'failed_jobs':
        return { icon: AlertTriangle, text: t.overview.actions.failed_jobs(a.count ?? 0), to: p('upload') };
      default:
        return { icon: AlertTriangle, text: a.code, to: null };
    }
  };

  return (
    <>
      <PageHeader title={company.name} sub={d.hasData ? t.overview.latestMonth(fmtMonth(d.month, lang)) : undefined} />
      {!d.hasData ? (
        <Card>
          <EmptyState
            icon={<Upload className="size-8" />}
            title={t.overview.noData}
            body={t.overview.noDataBody}
            action={<LinkButton to={p('upload')}>{t.overview.startUpload}</LinkButton>}
          />
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5" data-testid="overview-stats">
            <Stat label={t.overview.energyCost} value={fmtINRCompact(d.totals.energyCostInr, lang)} sub={d.locked ? `🔒 ${t.overview.locked}` : undefined} />
            <Stat label={t.overview.electricity} value={`${fmtNumber(d.totals.electricityKwh, lang)} kWh`} />
            <Stat label={t.overview.scope1} value={`${tco2(d.totals.scope1)} t`} sub="tCO2e" />
            <Stat label={t.overview.scope2} value={`${tco2(d.totals.scope2)} t`} sub="tCO2e" />
            <div className="col-span-2 lg:col-span-1">
              <Stat
                label={t.overview.perTonne}
                value={d.mainProduct?.perTonne != null ? fmtNumber(d.mainProduct.perTonne, lang, 3) : '—'}
                sub={d.mainProduct ? `${t.overview.mainProduct(d.mainProduct.name)} · CN ${d.mainProduct.cnCode}` : t.overview.noProduction}
              />
            </div>
          </div>

          <div className="mt-5 grid gap-5 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <CardHeader title={t.overview.trend} sub="tCO2e" action={<Link to={p('emissions')} className="text-sm text-ink-muted hover:text-ink">{t.appNav.emissions} →</Link>} />
              <div className="p-4">
                <StackedBars
                  data={d.trend}
                  xKey="month"
                  labelFormat={(m) => fmtMonth(m, lang)}
                  series={[
                    { key: 'scope1', label: t.emissions.direct, color: SERIES.fuel },
                    { key: 'scope2', label: t.emissions.indirect, color: SERIES.electricity },
                  ]}
                  format={(v) => `${fmtNumber(v, lang, 2)} t`}
                  axisFormat={(v) => fmtNumber(v, lang, 0)}
                />
              </div>
            </Card>
            <Card>
              <CardHeader title={t.overview.fuel} />
              <div className="p-4">
                {d.fuelByType.length === 0 ? (
                  <p className="text-sm text-ink-muted">{t.overview.noFuel}</p>
                ) : (
                  <ul className="divide-y divide-line-muted">
                    {d.fuelByType.map((f) => (
                      <li key={f.category} className="flex items-center justify-between py-2 text-sm">
                        <span className="text-ink">{L.category(f.category)}</span>
                        <span className="text-right tabular-nums">
                          <span className="font-medium text-ink">
                            {fmtNumber(f.quantity, lang)} {f.unit}
                          </span>
                          <span className="block text-xs text-ink-faint">{fmtINRCompact(f.costInr, lang)}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </Card>
          </div>
        </>
      )}

      <div className="mt-5 grid gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title={t.overview.nextActions} />
          {d.actions.length === 0 ? (
            <p className="flex items-center gap-2 p-4 text-sm text-accent-strong">
              <CheckCircle2 className="size-4" /> {t.overview.noActions}
            </p>
          ) : (
            <ul className="divide-y divide-line-muted" data-testid="next-actions">
              {d.actions.map((a, i) => {
                const v = actionView(a);
                const Icon = v.icon;
                const body = (
                  <span className="flex items-center gap-3 px-4 py-3 text-sm">
                    <Icon className="size-4 shrink-0 text-amber-bright" aria-hidden />
                    <span className="flex-1 text-ink">{v.text}</span>
                    {v.to && <ArrowRight className="size-4 text-ink-faint" aria-hidden />}
                  </span>
                );
                return <li key={i}>{v.to ? <Link to={v.to} className="block hover:bg-surface">{body}</Link> : body}</li>;
              })}
            </ul>
          )}
        </Card>
        <Card>
          <CardHeader title={t.overview.completeness} sub={t.overview.completenessSub} />
          <div className="p-4">
            <p className="font-display text-3xl font-semibold">{d.completeness.percent}%</p>
            <table className="mt-3 w-full text-xs">
              <thead>
                <tr className="text-ink-faint">
                  <th className="py-1 text-left font-normal" />
                  <th className="py-1 font-normal">{t.activityKinds.electricity}</th>
                  <th className="py-1 font-normal">{t.activityKinds.fuel}</th>
                  <th className="py-1 font-normal">{t.overview.production}</th>
                </tr>
              </thead>
              <tbody>
                {d.completeness.months.map((m) => {
                  const x = d.completeness.byMonth[m]!;
                  const cell = (ok: boolean) => (
                    <td className="py-1 text-center">
                      {ok ? <CheckCircle2 className="mx-auto size-4 text-accent" aria-label={t.common.yes} /> : <span className="text-ink-faint" aria-label={t.common.no}>—</span>}
                    </td>
                  );
                  return (
                    <tr key={m} className="border-t border-line-muted">
                      <td className="py-1 text-ink-muted">{fmtMonth(m, lang)}</td>
                      {cell(x.electricity)}
                      {cell(x.fuel)}
                      {cell(x.production)}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    </>
  );
}
