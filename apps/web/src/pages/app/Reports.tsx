import { REPORT_TYPES, type ReportType } from '@carbonseed/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, FileArchive, FileSpreadsheet, FileText, Loader2 } from 'lucide-react';
import { useState } from 'react';
import { useTitle } from '../../components/brand';
import { Alert, Badge, Button, Card, CardHeader, EmptyState, Field, Input, PageHeader, Spinner, Table, Td, Th } from '../../components/ui';
import { useI18n } from '../../i18n';
import { api, call } from '../../lib/api';
import { useCompany } from '../../lib/company';
import { errorText } from '../../lib/errors';
import { fmtDate, fmtDateTime, shortHash } from '../../lib/format';
import { fiscalYearRange } from './Emissions';

const ICONS: Record<ReportType, typeof FileText> = {
  cbam_pack: FileSpreadsheet,
  monitoring_plan: FileText,
  brsr_supplier: FileSpreadsheet,
  monthly_energy: FileText,
  verification_pack: FileArchive,
};

export function ReportsPage() {
  const { t, lang } = useI18n();
  useTitle(t.reports.title);
  const { companyId, can } = useCompany();
  const qc = useQueryClient();
  const fy = fiscalYearRange();
  const [from, setFrom] = useState(fy.from);
  const [to, setTo] = useState(fy.to);
  const [notice, setNotice] = useState(false);

  const list = useQuery({
    queryKey: ['reports', companyId],
    queryFn: () => call(api.c[':companyId'].reports.$get({ param: { companyId } })),
    refetchInterval: (q) => (q.state.data?.some((r) => r.status === 'queued' || r.status === 'running') ? 2000 : false),
  });
  const gen = useMutation({
    mutationFn: (type: ReportType) => call(api.c[':companyId'].reports.$post({ param: { companyId }, json: { type, periodStart: from, periodEnd: to } })),
    onSuccess: () => {
      setNotice(true);
      qc.invalidateQueries({ queryKey: ['reports', companyId] });
    },
  });
  const download = async (id: string, i: number) => {
    const w = window.open('about:blank', '_blank');
    try {
      const r = await call(api.c[':companyId'].reports[':id'].url.$get({ param: { companyId, id }, query: { i: String(i) } }));
      if (w) w.location.href = r.url;
    } catch {
      w?.close();
    }
  };

  return (
    <>
      <PageHeader title={t.reports.title} sub={t.reports.sub} />
      {can('report.generate') ? (
        <Card className="mb-5 overflow-hidden">
          <div className="grid gap-3 border-b border-line p-4 sm:grid-cols-3 sm:p-5">
            <Field label={t.emissions.from} htmlFor="r-from">
              <Input id="r-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            </Field>
            <Field label={t.emissions.to} htmlFor="r-to">
              <Input id="r-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
            </Field>
            <p className="self-end text-xs text-ink-faint sm:pb-2">{t.reports.lockHint}</p>
          </div>
          <ul className="grid sm:grid-cols-2 lg:grid-cols-3" data-testid="report-types">
            {REPORT_TYPES.map((type) => {
              const Icon = ICONS[type];
              return (
                <li key={type} className="-mr-px -mb-px flex flex-col border-r border-b border-line p-4 sm:p-5">
                  <Icon className="size-5 text-ink-faint" aria-hidden />
                  <p className="mt-2 font-medium text-ink">{t.reports.types[type].name}</p>
                  <p className="mt-1 flex-1 text-sm text-ink-muted">{t.reports.types[type].desc}</p>
                  <Button
                    size="sm"
                    variant="secondary"
                    className="mt-3 self-start"
                    onClick={() => gen.mutate(type)}
                    loading={gen.isPending && gen.variables === type}
                    data-testid={`generate-${type}`}
                  >
                    {t.reports.generate}
                  </Button>
                </li>
              );
            })}
          </ul>
        </Card>
      ) : (
        <Alert kind="info" className="mb-5">
          {t.reports.noPermission}
        </Alert>
      )}
      {gen.isError && <Alert kind="error" className="mb-4">{errorText(t, gen.error)}</Alert>}
      {notice && !gen.isError && <Alert kind="success" className="mb-4">{t.reports.requested}</Alert>}

      <Card>
        <CardHeader title={t.reports.history} />
        {list.isLoading ? (
          <Spinner />
        ) : !list.data?.length ? (
          <EmptyState icon={<FileText className="size-8" />} title={t.reports.empty} />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>{t.common.view}</Th>
                <Th>{t.reports.period}</Th>
                <Th>{t.common.status}</Th>
                <Th>{t.common.download}</Th>
              </tr>
            </thead>
            <tbody data-testid="report-rows">
              {list.data.map((r) => (
                <tr key={r.id} data-status={r.status} data-type={r.type}>
                  <Td>
                    <span className="font-medium text-ink">{t.reports.types[r.type].name}</span>
                    <span className="block text-xs text-ink-faint">{fmtDateTime(r.createdAt, lang)}</span>
                  </Td>
                  <Td className="whitespace-nowrap">
                    {fmtDate(r.periodStart, lang)} – {fmtDate(r.periodEnd, lang)}
                  </Td>
                  <Td>
                    <Badge tone={r.status === 'ready' ? 'green' : r.status === 'failed' ? 'red' : 'neutral'}>
                      {(r.status === 'queued' || r.status === 'running') && <Loader2 className="size-3 animate-spin" />}
                      {t.reports.status[r.status]}
                    </Badge>
                    {r.error && <span className="mt-1 block text-xs text-danger">{r.error}</span>}
                  </Td>
                  <Td>
                    <ul className="space-y-1">
                      {r.files.map((f, i) => (
                        <li key={f.name}>
                          <button type="button" onClick={() => download(r.id, i)} className="inline-flex items-center gap-1.5 text-sm text-ink underline decoration-line underline-offset-2 hover:decoration-ink">
                            <Download className="size-3.5" /> {f.name}
                          </button>
                          <span className="ml-2 font-mono text-[11px] text-ink-faint" title={f.sha256}>
                            {shortHash(f.sha256)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
