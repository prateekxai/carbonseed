import { DOC_FIELDS, type DocType, type FieldDef } from '@carbonseed/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ClipboardCheck, ExternalLink, Info } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useTitle } from '../../components/brand';
import { Alert, Badge, Button, Card, CardHeader, EmptyState, Field, Input, LinkButton, Modal, PageHeader, Select, Spinner, Table, Tabs, Td, Textarea, Th } from '../../components/ui';
import { useI18n } from '../../i18n';
import { api, call } from '../../lib/api';
import { companyPath, useCompany } from '../../lib/company';
import { errorText } from '../../lib/errors';
import { fmtDate, fmtDateTime, fmtNumber } from '../../lib/format';
import { ConfidenceBadge, useLabels } from './shared';

type Status = 'pending' | 'approved' | 'rejected';

export function ReviewList() {
  const { t, lang } = useI18n();
  useTitle(t.review.title);
  const { companyId } = useCompany();
  const L = useLabels();
  const [status, setStatus] = useState<Status>('pending');
  const q = useQuery({
    queryKey: ['extractions', companyId, status],
    queryFn: () => call(api.c[':companyId'].extractions.$get({ param: { companyId }, query: { status } })),
  });
  return (
    <>
      <PageHeader title={t.review.title} sub={t.review.sub} />
      <Tabs
        value={status}
        onChange={setStatus}
        tabs={[
          { id: 'pending', label: t.extractionStatus.pending },
          { id: 'approved', label: t.extractionStatus.approved },
          { id: 'rejected', label: t.extractionStatus.rejected },
        ]}
      />
      <Card>
        {q.isLoading ? (
          <Spinner />
        ) : q.isError ? (
          <Alert kind="error" className="m-4">
            {errorText(t, q.error)}
          </Alert>
        ) : !q.data?.length ? (
          <EmptyState icon={<ClipboardCheck className="size-8" />} title={t.review.empty} />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>{t.upload.kind}</Th>
                <Th>{t.review.document}</Th>
                <Th>{t.common.period}</Th>
                <Th>{t.review.summary}</Th>
                <Th>{t.review.confidence}</Th>
                <Th />
              </tr>
            </thead>
            <tbody data-testid="review-rows">
              {q.data.map((x) => (
                <tr key={x.id}>
                  <Td>
                    <span className="font-medium text-ink">{L.docType(x.docType)}</span>
                    <span className="block text-xs text-ink-faint">{L.source(x.source)}</span>
                  </Td>
                  <Td className="max-w-[14rem] truncate">{x.document?.filename ?? '—'}</Td>
                  <Td className="whitespace-nowrap">{x.periodStart ? `${fmtDate(x.periodStart, lang)} – ${fmtDate(x.periodEnd, lang)}` : '—'}</Td>
                  <Td className="whitespace-nowrap tabular-nums">{x.summary}</Td>
                  <Td>
                    <ConfidenceBadge value={x.overallConfidence} t={t} />
                  </Td>
                  <Td className="text-right">
                    <LinkButton to={companyPath(companyId, `review/${x.id}`)} size="sm" variant={status === 'pending' ? 'primary' : 'secondary'}>
                      {status === 'pending' ? t.review.open : t.common.view}
                    </LinkButton>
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

function Preview({ url, mimeType, filename }: { url: string; mimeType: string; filename: string }) {
  const { t } = useI18n();
  if (mimeType.startsWith('image/') && mimeType !== 'image/heic') {
    return <img src={url} alt={filename} className="max-h-[75vh] w-full rounded border border-line object-contain" />;
  }
  if (mimeType === 'application/pdf') {
    // phone browsers rarely render PDFs inline: show a button there, the embedded viewer on large screens
    return (
      <>
        <iframe src={url} title={filename} className="hidden h-[75vh] w-full rounded border border-line lg:block" />
        <a href={url} target="_blank" rel="noreferrer" className="flex h-32 flex-col items-center justify-center gap-1 rounded border border-dashed border-line text-sm text-ink lg:hidden">
          <span className="font-medium underline">{t.review.openFile}</span>
          <span className="max-w-full truncate px-4 text-xs text-ink-faint">{filename}</span>
        </a>
      </>
    );
  }
  return (
    <div className="flex h-48 flex-col items-center justify-center rounded border border-dashed border-line text-sm text-ink-muted">
      <p>{t.review.noPreview}</p>
      <a href={url} className="mt-2 underline" target="_blank" rel="noreferrer">
        {t.review.openFile}
      </a>
    </div>
  );
}

type Edit = { value: string; reason: string };

function fieldInputType(def: FieldDef) {
  return def.type === 'number' ? 'number' : def.type === 'date' ? 'date' : 'text';
}

export function ReviewDetail() {
  const { t, lang } = useI18n();
  useTitle(t.review.title);
  const { companyId, company, can } = useCompany();
  const { extractionId = '' } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const L = useLabels();
  const [edits, setEdits] = useState<Record<string, Edit>>({});
  const [siteId, setSiteId] = useState<string>('');
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState('');

  const q = useQuery({
    queryKey: ['extraction', companyId, extractionId],
    queryFn: () => call(api.c[':companyId'].extractions[':id'].$get({ param: { companyId, id: extractionId } })),
  });
  const pending = useQuery({
    queryKey: ['extractions', companyId, 'pending'],
    queryFn: () => call(api.c[':companyId'].extractions.$get({ param: { companyId }, query: { status: 'pending' } })),
  });
  const nextId = useMemo(() => pending.data?.find((x) => x.id !== extractionId)?.id, [pending.data, extractionId]);

  const done = async () => {
    await qc.invalidateQueries({ queryKey: ['extractions', companyId] });
    await qc.invalidateQueries({ queryKey: ['extraction', companyId, extractionId] });
    qc.invalidateQueries({ queryKey: ['activity', companyId] });
    qc.invalidateQueries({ queryKey: ['overview', companyId] });
  };

  const approve = useMutation({
    mutationFn: () => {
      const defs = DOC_FIELDS[q.data!.docType as DocType];
      const list = Object.entries(edits).map(([field, e]) => {
        const def = defs.find((d) => d.key === field)!;
        const value = e.value === '' ? null : def.type === 'number' ? Number(e.value) : e.value;
        return { field, value, reason: e.reason.trim() };
      });
      return call(
        api.c[':companyId'].extractions[':id'].approve.$post({
          param: { companyId, id: extractionId },
          json: { edits: list, ...(siteId ? { siteId } : {}) },
        }),
      );
    },
    onSuccess: async () => {
      await done();
      setEdits({});
    },
  });
  const reject = useMutation({
    mutationFn: () => call(api.c[':companyId'].extractions[':id'].reject.$post({ param: { companyId, id: extractionId }, json: { reason: rejectReason } })),
    onSuccess: async () => {
      setRejectOpen(false);
      await done();
    },
  });

  if (q.isLoading) return <Spinner />;
  if (q.isError || !q.data) return <Alert kind="error">{errorText(t, q.error)}</Alert>;
  const ex = q.data;
  const defs = DOC_FIELDS[ex.docType as DocType] ?? [];
  const isPending = ex.status === 'pending';
  const canDecide = can('review.decide') && isPending;
  const missingReason = Object.values(edits).some((e) => e.reason.trim().length < 3);
  const products = company.products;

  const display = (def: FieldDef, v: string | number | null | undefined) => {
    if (v === null || v === undefined || v === '') return '—';
    if (def.key === 'productId') return products.find((p) => p.id === v)?.name ?? String(v);
    if (def.key === 'category' || def.key === 'fuelType') return L.category(String(v));
    if (def.key === 'kind') return L.kind(String(v));
    if (def.type === 'number') return fmtNumber(Number(v), lang, 3);
    if (def.type === 'date') return fmtDate(String(v), lang);
    return String(v);
  };

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <Link to={companyPath(companyId, 'review')} className="inline-flex items-center gap-1.5 text-sm text-ink-muted hover:text-ink">
          <ArrowLeft className="size-4" /> {t.review.backToList}
        </Link>
        {nextId && (
          <LinkButton to={companyPath(companyId, `review/${nextId}`)} size="sm" variant="secondary">
            {t.review.nextPending}
          </LinkButton>
        )}
      </div>
      <PageHeader
        title={L.docType(ex.docType)}
        sub={
          <span className="flex flex-wrap items-center gap-2">
            <Badge tone={ex.status === 'approved' ? 'green' : ex.status === 'rejected' ? 'red' : 'amber'}>{t.extractionStatus[ex.status]}</Badge>
            <span>
              {t.review.source}: {L.source(ex.source)} · {ex.provider}
            </span>
            {ex.reviewerName && <span>· {t.review.reviewedBy(ex.reviewerName)} · {fmtDateTime(ex.reviewedAt, lang)}</span>}
          </span>
        }
      />
      {ex.provider === 'mock' && (
        <Alert kind="warning" className="mb-4">
          {t.review.mockNotice}
        </Alert>
      )}
      {ex.status === 'rejected' && ex.rejectReason && (
        <Alert kind="error" className="mb-4">
          {t.review.rejectedBecause(ex.rejectReason)}
        </Alert>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        <Card className="overflow-hidden lg:sticky lg:top-6 lg:self-start">
          <CardHeader
            title={t.review.document}
            sub={ex.document?.filename}
            action={
              ex.fileUrl ? (
                <a href={ex.fileUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm text-ink-muted hover:text-ink">
                  {t.review.openFile} <ExternalLink className="size-3.5" />
                </a>
              ) : null
            }
          />
          <div className="p-3">{ex.fileUrl && ex.document ? <Preview url={ex.fileUrl} mimeType={ex.document.mimeType} filename={ex.document.filename} /> : <p className="p-4 text-sm text-ink-muted">—</p>}</div>
          {ex.meterImport && Array.isArray(ex.meterImport.errors) && ex.meterImport.errors.length > 0 && (
            <div className="border-t border-line p-4">
              <p className="mb-2 text-sm font-medium">{t.review.meterErrors}</p>
              <ul className="space-y-1 text-xs text-danger">
                {(ex.meterImport.errors as { row: number; message: string }[]).slice(0, 10).map((e) => (
                  <li key={e.row}>
                    #{e.row}: {e.message}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Card>

        <Card>
          <CardHeader title={t.review.extracted} />
          <form
            className="divide-y divide-line-muted"
            onSubmit={(e) => {
              e.preventDefault();
              approve.mutate();
            }}
            data-testid="review-form"
          >
            {defs.map((def) => {
              const original = ex.fields[def.key];
              const conf = ex.confidence[def.key] ?? 1;
              const edit = edits[def.key];
              const current = edit ? edit.value : original === null || original === undefined ? '' : String(original);
              return (
                <div key={def.key} className="grid gap-2 px-4 py-3 sm:grid-cols-[11rem_1fr] sm:items-start sm:px-5">
                  <div className="flex items-center justify-between gap-2 sm:block">
                    <label htmlFor={`f-${def.key}`} className="text-sm font-medium text-ink">
                      {L.field(def.key)}
                      {def.required && <span className="text-danger"> *</span>}
                    </label>
                    {ex.source !== 'manual' && (
                      <div className="sm:mt-1">
                        <ConfidenceBadge value={conf} t={t} />
                      </div>
                    )}
                  </div>
                  <div className="space-y-2">
                    {canDecide && def.key !== 'productId' ? (
                      <Input
                        id={`f-${def.key}`}
                        type={fieldInputType(def)}
                        step="any"
                        value={current}
                        aria-invalid={conf < 0.7 && !edit}
                        className={conf < 0.7 ? 'border-amber-bright' : undefined}
                        onChange={(e) => {
                          const value = e.target.value;
                          const orig = original === null || original === undefined ? '' : String(original);
                          setEdits((s) => {
                            const next = { ...s };
                            if (value === orig) delete next[def.key];
                            else next[def.key] = { value, reason: s[def.key]?.reason ?? '' };
                            return next;
                          });
                        }}
                      />
                    ) : (
                      <p className="py-2 text-sm text-ink tabular-nums">{display(def, original)}</p>
                    )}
                    {canDecide && conf < 0.7 && !edit && <p className="text-xs text-amber">{t.review.lowConfidence}</p>}
                    {edit && (
                      <div className="rounded-md border border-amber/25 bg-amber-soft p-2">
                        <p className="mb-1 text-xs text-ink-muted">
                          {t.review.original}: <span className="tabular-nums">{display(def, original)}</span>
                        </p>
                        <Input
                          placeholder={t.review.editReason}
                          aria-label={`${t.review.editReason}: ${L.field(def.key)}`}
                          value={edit.reason}
                          onChange={(e) => setEdits((s) => ({ ...s, [def.key]: { ...s[def.key]!, reason: e.target.value } }))}
                          data-testid={`reason-${def.key}`}
                        />
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
            {canDecide && company.sites.length > 0 && (
              <div className="px-4 py-3 sm:px-5">
                <Field label={t.common.site} htmlFor="r-site">
                  <Select id="r-site" value={siteId || ex.siteId || ''} onChange={(e) => setSiteId(e.target.value)}>
                    <option value="">{t.common.none}</option>
                    {company.sites.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
            )}
            {canDecide ? (
              <div className="space-y-3 px-4 py-4 sm:px-5">
                {missingReason && (
                  <p className="flex items-center gap-1.5 text-xs text-amber">
                    <Info className="size-3.5" /> {t.review.needReason}
                  </p>
                )}
                {approve.isError && <Alert kind="error">{errorText(t, approve.error)}</Alert>}
                <div className="flex flex-wrap gap-2">
                  <Button type="submit" variant="accent" loading={approve.isPending} disabled={missingReason} data-testid="approve">
                    {t.review.approve}
                  </Button>
                  <Button type="button" variant="secondary" onClick={() => setRejectOpen(true)}>
                    {t.review.reject}
                  </Button>
                </div>
              </div>
            ) : isPending ? (
              <div className="p-4">
                <Alert kind="info">{t.review.readOnly}</Alert>
              </div>
            ) : null}
          </form>

          {ex.corrections.length > 0 && (
            <div className="border-t border-line px-4 py-4 sm:px-5">
              <p className="mb-2 text-sm font-medium">{t.review.corrections}</p>
              <ul className="space-y-2 text-sm">
                {ex.corrections.map((c) => (
                  <li key={c.id} className="rounded border border-line p-2">
                    <span className="font-medium">{L.field(c.field)}</span>: <span className="text-ink-faint line-through">{String(c.oldValue ?? '—')}</span> → {String(c.newValue ?? '—')}
                    <span className="block text-xs text-ink-muted">
                      “{c.reason}” — {c.userName} · {fmtDateTime(c.createdAt, lang)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {ex.activityData.length > 0 && (
            <div className="border-t border-line px-4 py-4 sm:px-5" data-testid="activity-created">
              <p className="mb-2 text-sm font-medium">{t.review.activityCreated}</p>
              <ul className="space-y-1 text-sm text-ink-muted">
                {ex.activityData.map((a) => (
                  <li key={a.id}>
                    {L.kind(a.kind)} · {L.category(a.category)} · {fmtNumber(a.quantity, lang, 2)} {a.unit}
                  </li>
                ))}
              </ul>
              <Button variant="ghost" size="sm" className="mt-2 -ml-3" onClick={() => navigate(companyPath(companyId, 'activity'))}>
                {t.appNav.activity} →
              </Button>
            </div>
          )}
        </Card>
      </div>

      <Modal open={rejectOpen} onClose={() => setRejectOpen(false)} title={t.review.reject}>
        <div className="space-y-3">
          <Field label={t.review.rejectReason} htmlFor="reject-reason">
            <Textarea id="reject-reason" value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} rows={3} />
          </Field>
          {reject.isError && <Alert kind="error">{errorText(t, reject.error)}</Alert>}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setRejectOpen(false)}>
              {t.common.cancel}
            </Button>
            <Button variant="danger" loading={reject.isPending} disabled={rejectReason.trim().length < 3} onClick={() => reject.mutate()}>
              {t.review.reject}
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
