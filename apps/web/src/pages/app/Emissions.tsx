import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BarChart3, Calculator, Lock } from 'lucide-react';
import { useState } from 'react';
import { useTitle } from '../../components/brand';
import { MagnitudeBars, SERIES, StackedBars } from '../../components/charts';
import { Alert, Badge, Button, Card, CardHeader, Drawer, EmptyState, Field, Input, PageHeader, Select, Spinner, Stat, Table, Td, Th } from '../../components/ui';
import { useI18n } from '../../i18n';
import type { Dict } from '../../i18n/en';
import { api, call } from '../../lib/api';
import { useCompany } from '../../lib/company';
import { errorText } from '../../lib/errors';
import { fmtDate, fmtDateTime, fmtINR, fmtMonth, fmtNumber, shortHash } from '../../lib/format';
import { DocumentLink, useLabels } from './shared';

/** Current Indian fiscal year as YYYY-MM-DD bounds. */
export function fiscalYearRange(d = new Date()) {
  const y = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1;
  return { from: `${y}-04-01`, to: `${y + 1}-03-31` };
}

export function usePeriodState() {
  const fy = fiscalYearRange();
  const [from, setFrom] = useState(fy.from);
  const [to, setTo] = useState(fy.to);
  const [siteId, setSiteId] = useState('');
  return { from, to, siteId, setFrom, setTo, setSiteId };
}

export function PeriodBar({ s }: { s: ReturnType<typeof usePeriodState> }) {
  const { t } = useI18n();
  const { company } = useCompany();
  return (
    <Card className="mb-4 p-3 sm:p-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label={t.emissions.from} htmlFor="p-from">
          <Input id="p-from" type="date" value={s.from} onChange={(e) => s.setFrom(e.target.value)} />
        </Field>
        <Field label={t.emissions.to} htmlFor="p-to">
          <Input id="p-to" type="date" value={s.to} onChange={(e) => s.setTo(e.target.value)} />
        </Field>
        {company.sites.length > 1 && (
          <Field label={t.common.site} htmlFor="p-site">
            <Select id="p-site" value={s.siteId} onChange={(e) => s.setSiteId(e.target.value)}>
              <option value="">{t.common.allSites}</option>
              {company.sites.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
      </div>
    </Card>
  );
}

type Flag = { code: string; category?: string; count?: number; detail?: string; severity: string };

export function flagText(t: Dict, L: ReturnType<typeof useLabels>, f: Flag): string {
  const F = t.emissions.flags;
  switch (f.code) {
    case 'factor_missing':
      return F.factor_missing(L.category(f.category));
    case 'factor_demo':
      return F.factor_demo(L.category(f.category));
    case 'unit_mismatch':
      return F.unit_mismatch(L.category(f.category ?? f.detail));
    case 'estimated_data':
      return F.estimated_data(f.count ?? 0);
    case 'default_value_data':
      return F.default_value_data(f.count ?? 0);
    case 'no_production':
      return F.no_production;
    case 'process_without_production':
      return F.process_without_production(f.detail ?? '');
    case 'pending_reviews':
      return F.pending_reviews(f.count ?? 0);
    default:
      return f.code;
  }
}

export function FlagList({ flags }: { flags: Flag[] }) {
  const { t } = useI18n();
  const L = useLabels();
  if (!flags.length) return null;
  // one alert per flag type; categories of the same type are listed together
  const merged: { flag: Flag; text: string }[] = [];
  for (const f of flags) {
    const existing = merged.find((m) => m.flag.code === f.code && f.category && m.flag.category);
    if (existing) existing.flag = { ...existing.flag, category: `${existing.flag.category},${f.category}` };
    else merged.push({ flag: f, text: '' });
  }
  const textFor = (f: Flag) =>
    f.category?.includes(',') ? flagText(t, { ...L, category: () => f.category!.split(',').map((c) => L.category(c)).join(', ') }, f) : flagText(t, L, f);
  return (
    <div className="mb-4 space-y-2" data-testid="quality-flags">
      {merged.map(({ flag: f }, i) => (
        <Alert key={i} kind={f.severity === 'error' ? 'error' : f.severity === 'warning' ? 'warning' : 'info'}>
          {textFor(f)}
        </Alert>
      ))}
    </div>
  );
}

export function EmissionsPage() {
  const { t, lang } = useI18n();
  useTitle(t.emissions.title);
  const { companyId, can } = useCompany();
  const L = useLabels();
  const qc = useQueryClient();
  const ps = usePeriodState();
  const [lineage, setLineage] = useState<string | null>(null);
  const query = { from: ps.from, to: ps.to, ...(ps.siteId ? { siteId: ps.siteId } : {}) };
  const q = useQuery({ queryKey: ['emissions', companyId, query], queryFn: () => call(api.c[':companyId'].emissions.$get({ param: { companyId }, query })) });

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['emissions', companyId] });
    qc.invalidateQueries({ queryKey: ['overview', companyId] });
  };
  const run = useMutation({
    mutationFn: () => call(api.c[':companyId'].calculations.$post({ param: { companyId }, json: { periodStart: ps.from, periodEnd: ps.to, ...(ps.siteId ? { siteId: ps.siteId } : {}) } })),
    onSuccess: refresh,
  });
  const review = useMutation({ mutationFn: (id: string) => call(api.c[':companyId'].calculations[':id'].review.$post({ param: { companyId, id } })), onSuccess: refresh });
  const lock = useMutation({ mutationFn: (id: string) => call(api.c[':companyId'].calculations[':id'].lock.$post({ param: { companyId, id } })), onSuccess: refresh });
  const t2 = (v: number) => fmtNumber(v, lang, 2);

  return (
    <>
      <PageHeader
        title={t.emissions.title}
        sub={t.emissions.sub}
        actions={
          can('calc.run') && (
            <Button onClick={() => run.mutate()} loading={run.isPending} data-testid="run-calculation">
              <Calculator className="size-4" /> {t.emissions.run}
            </Button>
          )
        }
      />
      <PeriodBar s={ps} />
      {run.isError && <Alert kind="error" className="mb-4">{errorText(t, run.error)}</Alert>}
      {(review.isError || lock.isError) && <Alert kind="error" className="mb-4">{errorText(t, review.error ?? lock.error)}</Alert>}
      {q.isLoading ? (
        <Spinner />
      ) : q.isError || !q.data ? (
        <Alert kind="error">{errorText(t, q.error)}</Alert>
      ) : (
        <>
          <FlagList flags={q.data.flags} />
          {q.data.lines.length === 0 && q.data.byProduct.length === 0 ? (
            <Card>
              <EmptyState icon={<BarChart3 className="size-8" />} title={t.emissions.empty} />
            </Card>
          ) : (
            <>
              <p className="mb-3 text-xs text-ink-faint">{t.emissions.live}</p>
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="emission-totals">
                <Stat label={t.emissions.direct} value={`${t2(q.data.totals.scope1)} t`} sub="tCO2e" />
                <Stat label={t.emissions.indirect} value={`${t2(q.data.totals.scope2)} t`} sub="tCO2e" />
                <Stat label={t.emissions.total} value={`${t2(q.data.totals.total)} t`} sub="tCO2e" />
                <Stat label={t.emissions.tonnes} value={fmtNumber(q.data.totals.productionTonnes, lang, 1)} sub={fmtINR(q.data.totals.energyCostInr, lang)} />
              </div>

              <div className="mt-5 grid gap-5 lg:grid-cols-3">
                <Card className="lg:col-span-2">
                  <CardHeader title={t.emissions.byMonth} sub="tCO2e" />
                  <div className="p-4">
                    <StackedBars
                      data={q.data.byMonth}
                      xKey="month"
                      labelFormat={(m) => fmtMonth(m, lang)}
                      series={[
                        { key: 'scope1', label: t.emissions.direct, color: SERIES.fuel },
                        { key: 'scope2', label: t.emissions.indirect, color: SERIES.electricity },
                      ]}
                      format={(v) => `${t2(v)} t`}
                      axisFormat={(v) => fmtNumber(v, lang, 0)}
                    />
                    <details className="mt-3 text-sm">
                      <summary className="cursor-pointer text-ink-muted">{t.emissions.showTable}</summary>
                      <Table className="mt-2">
                        <thead>
                          <tr>
                            <Th>{t.emissions.month}</Th>
                            <Th className="text-right">{t.emissions.direct}</Th>
                            <Th className="text-right">{t.emissions.indirect}</Th>
                            <Th className="text-right">kWh</Th>
                            <Th className="text-right">{t.emissions.tonnes}</Th>
                          </tr>
                        </thead>
                        <tbody>
                          {q.data.byMonth.map((m) => (
                            <tr key={m.month}>
                              <Td>{fmtMonth(m.month, lang)}</Td>
                              <Td className="text-right tabular-nums">{t2(m.scope1)}</Td>
                              <Td className="text-right tabular-nums">{t2(m.scope2)}</Td>
                              <Td className="text-right tabular-nums">{fmtNumber(m.kwh, lang)}</Td>
                              <Td className="text-right tabular-nums">{fmtNumber(m.tonnes, lang, 1)}</Td>
                            </tr>
                          ))}
                        </tbody>
                      </Table>
                    </details>
                  </div>
                </Card>
                <Card>
                  <CardHeader title={t.emissions.bySource} sub={`tCO2e · ${t.emissions.lineage}`} />
                  <div className="p-4">
                    <MagnitudeBars
                      rows={q.data.byCategory.map((c) => ({
                        label: L.category(c.category),
                        value: c.tco2e,
                        color: c.scope === 2 ? SERIES.electricity : SERIES.fuel,
                        onClick: () => setLineage(c.category),
                      }))}
                      format={(v) => `${t2(v)} t`}
                    />
                  </div>
                </Card>
              </div>

              <Card className="mt-5">
                <CardHeader title={t.emissions.byProduct} />
                <Table>
                  <thead>
                    <tr>
                      <Th>{t.emissions.product}</Th>
                      <Th>{t.emissions.cn}</Th>
                      <Th className="text-right">{t.emissions.tonnes}</Th>
                      <Th className="text-right">{t.emissions.direct}</Th>
                      <Th className="text-right">{t.emissions.indirect}</Th>
                      <Th className="text-right">{t.emissions.perTonne}</Th>
                    </tr>
                  </thead>
                  <tbody data-testid="per-tonne-rows">
                    {q.data.byProduct.map((p) => (
                      <tr key={p.productId}>
                        <Td className="font-medium text-ink">{p.name}</Td>
                        <Td className="font-mono text-xs">{p.cnCode}</Td>
                        <Td className="text-right tabular-nums">{fmtNumber(p.tonnes, lang, 1)}</Td>
                        <Td className="text-right tabular-nums">{t2(p.scope1)}</Td>
                        <Td className="text-right tabular-nums">{t2(p.scope2)}</Td>
                        <Td className="text-right font-semibold tabular-nums">{p.perTonne == null ? '—' : fmtNumber(p.perTonne, lang, 4)}</Td>
                      </tr>
                    ))}
                    {q.data.byCn.length > 0 &&
                      q.data.byCn.map((c) => (
                        <tr key={`cn-${c.cnCode}`} className="bg-surface">
                          <Td className="text-ink-muted">Σ CN {c.cnCode}</Td>
                          <Td className="font-mono text-xs">{c.cnCode}</Td>
                          <Td className="text-right tabular-nums">{fmtNumber(c.tonnes, lang, 1)}</Td>
                          <Td className="text-right tabular-nums">{t2(c.scope1)}</Td>
                          <Td className="text-right tabular-nums">{t2(c.scope2)}</Td>
                          <Td className="text-right font-semibold tabular-nums">{c.perTonne == null ? '—' : fmtNumber(c.perTonne, lang, 4)}</Td>
                        </tr>
                      ))}
                  </tbody>
                </Table>
              </Card>
            </>
          )}

          <Card className="mt-5">
            <CardHeader title={t.emissions.runs} />
            {q.data.runs.length === 0 ? (
              <p className="p-4 text-sm text-ink-muted">{t.emissions.noRuns}</p>
            ) : (
              <Table>
                <thead>
                  <tr>
                    <Th>{t.common.period}</Th>
                    <Th>{t.common.status}</Th>
                    <Th>{t.emissions.hash}</Th>
                    <Th>{t.emissions.created}</Th>
                    <Th />
                  </tr>
                </thead>
                <tbody data-testid="runs">
                  {q.data.runs.map((r) => (
                    <tr key={r.id}>
                      <Td className="whitespace-nowrap">
                        {fmtDate(r.periodStart, lang)} – {fmtDate(r.periodEnd, lang)}
                      </Td>
                      <Td>
                        <Badge tone={r.status === 'locked' ? 'dark' : r.status === 'reviewed' ? 'green' : 'neutral'}>
                          {r.status === 'locked' && <Lock className="size-3" />} {t.emissions.runStatus[r.status]}
                        </Badge>
                      </Td>
                      <Td className="font-mono text-xs" title={r.hash}>
                        {shortHash(r.hash)}
                      </Td>
                      <Td className="whitespace-nowrap text-ink-faint">{fmtDateTime(r.createdAt, lang)}</Td>
                      <Td className="text-right whitespace-nowrap">
                        {r.status === 'draft' && can('calc.review') && (
                          <Button size="sm" variant="secondary" onClick={() => review.mutate(r.id)} loading={review.isPending && review.variables === r.id}>
                            {t.emissions.markReviewed}
                          </Button>
                        )}
                        {r.status === 'reviewed' && can('calc.lock') && (
                          <Button size="sm" onClick={() => lock.mutate(r.id)} loading={lock.isPending && lock.variables === r.id}>
                            <Lock className="size-3.5" /> {t.emissions.lock}
                          </Button>
                        )}
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>

          <Drawer open={!!lineage} onClose={() => setLineage(null)} title={t.emissions.lineageTitle(L.category(lineage))}>
            <p className="mb-4 text-sm text-ink-muted">{t.emissions.lineageSub}</p>
            {(() => {
              const lines = q.data.lines.filter((l) => l.category === lineage);
              const factorIds = [...new Set(lines.map((l) => l.factorId).filter(Boolean))];
              return (
                <>
                  {factorIds.map((fid) => {
                    const f = q.data.factors.find((x) => x.id === fid);
                    if (!f) return null;
                    return (
                      <div key={fid} className="mb-4 rounded-md border border-line p-3 text-sm" data-testid="lineage-factor">
                        <p className="font-medium">
                          {t.emissions.factor}: {f.name} · {f.version}
                        </p>
                        <p className="mt-1 tabular-nums text-ink-muted">
                          {f.value} {f.unit}
                        </p>
                        <p className="mt-1 text-xs text-ink-faint">
                          {t.emissions.factorSource}: {f.sourceUrl ? <a href={f.sourceUrl} target="_blank" rel="noreferrer" className="underline">{f.sourceName}</a> : f.sourceName}
                        </p>
                        {f.isDemo && <Badge tone="amber" className="mt-2">{t.common.demo}</Badge>}
                      </div>
                    );
                  })}
                  <ul className="divide-y divide-line rounded-md border border-line">
                    {lines.map((l) => (
                      <li key={l.activityId} className="px-3 py-2 text-sm">
                        <div className="flex justify-between gap-3">
                          <span>{fmtMonth(l.month, lang)}</span>
                          <span className="font-medium tabular-nums">{l.factorId ? `${t2(l.tco2e)} tCO2e` : t.emissions.noFactor}</span>
                        </div>
                        <p className="text-xs text-ink-muted tabular-nums">
                          {fmtNumber(l.quantity, lang, 2)} {l.unit}
                          {l.factorValue != null && ` × ${l.factorValue} ${l.factorUnit}`}
                        </p>
                        {l.documentId && q.data.documents[l.documentId] && (
                          <div className="mt-1">
                            <DocumentLink documentId={l.documentId} filename={q.data.documents[l.documentId]!} />
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                </>
              );
            })()}
          </Drawer>
        </>
      )}
    </>
  );
}
