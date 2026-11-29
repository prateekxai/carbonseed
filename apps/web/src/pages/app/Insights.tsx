import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Gauge, Info } from 'lucide-react';
import { useTitle } from '../../components/brand';
import { SERIES, StackedBars, TrendLine } from '../../components/charts';
import { Alert, Card, CardHeader, EmptyState, PageHeader, Spinner, Table, Td, Th } from '../../components/ui';
import { useI18n } from '../../i18n';
import { api, call } from '../../lib/api';
import { useCompany } from '../../lib/company';
import { errorText } from '../../lib/errors';
import { fmtINR, fmtINRCompact, fmtMonth, fmtNumber } from '../../lib/format';
import { PeriodBar, usePeriodState } from './Emissions';
import { label, useLabels } from './shared';

export function InsightsPage() {
  const { t, lang } = useI18n();
  useTitle(t.insights.title);
  const { companyId } = useCompany();
  const L = useLabels();
  const ps = usePeriodState();
  const query = { from: ps.from, to: ps.to, ...(ps.siteId ? { siteId: ps.siteId } : {}) };
  const q = useQuery({ queryKey: ['insights', companyId, query], queryFn: () => call(api.c[':companyId'].insights.$get({ param: { companyId }, query })) });

  return (
    <>
      <PageHeader title={t.insights.title} sub={t.insights.sub} />
      <PeriodBar s={ps} />
      {q.isLoading ? (
        <Spinner />
      ) : q.isError || !q.data ? (
        <Alert kind="error">{errorText(t, q.error)}</Alert>
      ) : q.data.trend.length === 0 ? (
        <Card>
          <EmptyState icon={<Gauge className="size-8" />} title={t.emissions.empty} />
        </Card>
      ) : (
        <>
          <Card className="mb-5">
            <CardHeader title={t.insights.noticed} />
            {q.data.insights.length === 0 ? (
              <p className="p-4 text-sm text-ink-muted">{t.insights.nothing}</p>
            ) : (
              <ul className="divide-y divide-line-muted" data-testid="insights">
                {q.data.insights.map((ins, i) => {
                  const Icon = ins.severity === 'warning' ? AlertTriangle : Info;
                  const params = ins.code === 'fuel_price_change' ? { ...ins.params, category: L.category(String(ins.params.category)) } : ins.params;
                  return (
                    <li key={i} className="px-4 py-3 sm:px-5" data-code={ins.code}>
                      <div className="flex gap-3">
                        <Icon className={`mt-0.5 size-4 shrink-0 ${ins.severity === 'warning' ? 'text-amber-bright' : 'text-steel'}`} aria-hidden />
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-medium tracking-wide text-ink-faint uppercase">{fmtMonth(ins.month, lang)}</p>
                          <p className="mt-0.5 text-sm text-ink">{t.insights.text[ins.code](params)}</p>
                          <details className="mt-1.5 text-xs">
                            <summary className="cursor-pointer text-ink-muted">{t.insights.why}</summary>
                            <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded border border-line bg-surface p-2">
                              {ins.inputs.map((inp) => {
                                const [key, month] = inp.label.split(' ');
                                return (
                                  <div key={inp.label} className="contents">
                                    <dt className="text-ink-muted">
                                      {label(t.insights.inputs, key)}
                                      {month && ` · ${fmtMonth(month, lang)}`}
                                    </dt>
                                    <dd className="text-ink tabular-nums">{typeof inp.value === 'number' ? fmtNumber(inp.value, lang, 3) : inp.value}</dd>
                                  </div>
                                );
                              })}
                            </dl>
                          </details>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          <div className="grid gap-5 lg:grid-cols-2">
            <Card>
              <CardHeader title={t.insights.costTrend} sub="₹" />
              <div className="p-4">
                <StackedBars
                  data={q.data.trend}
                  xKey="month"
                  labelFormat={(m) => fmtMonth(m, lang)}
                  series={[
                    { key: 'electricity', label: t.insights.electricity, color: SERIES.electricity },
                    { key: 'fuel', label: t.insights.fuel, color: SERIES.fuel },
                  ]}
                  format={(v) => fmtINRCompact(v, lang)}
                  axisFormat={(v) => fmtINRCompact(v, lang).replace('₹', '')}
                />
              </div>
            </Card>
            <Card>
              <CardHeader title={t.insights.costPerTonne} sub={t.insights.perTonne} />
              <div className="p-4">
                <TrendLine
                  data={q.data.trend}
                  xKey="month"
                  labelFormat={(m) => fmtMonth(m, lang)}
                  series={{ key: 'costPerTonne', label: t.insights.perTonne, color: SERIES.electricity }}
                  format={(v) => fmtINR(v, lang)}
                />
              </div>
            </Card>
          </div>

          <Card className="mt-5">
            <Table>
              <thead>
                <tr>
                  <Th>{t.emissions.month}</Th>
                  <Th className="text-right">{t.insights.electricity}</Th>
                  <Th className="text-right">{t.insights.fuel}</Th>
                  <Th className="text-right">{t.insights.total}</Th>
                  <Th className="text-right">{t.insights.perTonne}</Th>
                  <Th className="text-right">{t.insights.kwhPerTonne}</Th>
                </tr>
              </thead>
              <tbody>
                {q.data.trend.map((m) => (
                  <tr key={m.month}>
                    <Td>{fmtMonth(m.month, lang)}</Td>
                    <Td className="text-right tabular-nums">{fmtINR(m.electricity, lang)}</Td>
                    <Td className="text-right tabular-nums">{fmtINR(m.fuel, lang)}</Td>
                    <Td className="text-right font-medium tabular-nums">{fmtINR(m.total, lang)}</Td>
                    <Td className="text-right tabular-nums">{fmtINR(m.costPerTonne, lang)}</Td>
                    <Td className="text-right tabular-nums">{fmtNumber(m.kwhPerTonne, lang, 1)}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </Card>
        </>
      )}
    </>
  );
}
