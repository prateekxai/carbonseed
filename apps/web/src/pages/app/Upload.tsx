import { zodResolver } from '@hookform/resolvers/zod';
import { ACTIVITY_KINDS, DATA_QUALITY, ENERGY_CATEGORY_KEYS, manualEntrySchema } from '@carbonseed/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Camera, CheckCircle2, Download, FileUp, Loader2, XCircle } from 'lucide-react';
import { useRef, useState, type DragEvent } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { useTitle } from '../../components/brand';
import { Alert, Badge, Button, Card, CardHeader, Field, Input, LinkButton, PageHeader, Select, Table, Tabs, Td, Th, Textarea, buttonClass } from '../../components/ui';
import { useI18n } from '../../i18n';
import { ApiError, api, call, postForm } from '../../lib/api';
import { companyPath, useCompany } from '../../lib/company';
import { errorText, fieldError } from '../../lib/errors';
import { fmtDateTime } from '../../lib/format';
import { DocumentLink, useLabels } from './shared';

type Tab = 'documents' | 'tally' | 'meter' | 'manual';
type Kind = 'electricity_bill' | 'fuel_invoice' | 'tally_export' | 'meter_csv' | 'evidence';

interface Item {
  key: string;
  name: string;
  state: 'uploading' | 'queued' | 'done' | 'stored' | 'error';
  message?: string;
}

interface UploadResult {
  id: string;
  filename: string;
  jobId: string | null;
}

function useUploader(kind: Kind, extra: () => Record<string, string>) {
  const { companyId } = useCompany();
  const { t } = useI18n();
  const qc = useQueryClient();
  const [items, setItems] = useState<Item[]>([]);

  const patch = (key: string, p: Partial<Item>) => setItems((xs) => xs.map((x) => (x.key === key ? { ...x, ...p } : x)));

  const pollJob = async (key: string, jobId: string) => {
    for (let i = 0; i < 40; i++) {
      await new Promise((r) => setTimeout(r, 1500));
      try {
        const job = await call(api.c[':companyId'].jobs[':id'].$get({ param: { companyId, id: jobId } }));
        if (job.status === 'succeeded') return patch(key, { state: 'done' });
        if (job.status === 'failed') return patch(key, { state: 'error', message: job.lastError ?? t.upload.failed });
      } catch {
        /* keep polling */
      }
    }
  };

  const upload = async (files: FileList | File[]) => {
    for (const file of Array.from(files)) {
      const key = `${file.name}-${file.size}-${Math.random()}`;
      setItems((xs) => [{ key, name: file.name, state: 'uploading' }, ...xs]);
      const form = new FormData();
      form.set('file', file);
      form.set('kind', kind);
      for (const [k, v] of Object.entries(extra())) if (v) form.set(k, v);
      try {
        const r = await postForm<UploadResult>(`/api/c/${companyId}/documents`, form);
        patch(key, { state: r.jobId ? 'queued' : 'stored' });
        qc.invalidateQueries({ queryKey: ['documents', companyId] });
        if (r.jobId) {
          await pollJob(key, r.jobId);
          qc.invalidateQueries({ queryKey: ['extractions', companyId] });
        }
      } catch (err) {
        patch(key, { state: 'error', message: err instanceof ApiError ? err.message : errorText(t, err) });
      }
    }
  };
  return { items, upload };
}

function ItemList({ items }: { items: Item[] }) {
  const { t } = useI18n();
  if (!items.length) return null;
  return (
    <ul className="mt-4 divide-y divide-line rounded-md border border-line" data-testid="upload-items">
      {items.map((it) => (
        <li key={it.key} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
          <span className="min-w-0 truncate">{it.name}</span>
          <span className="flex shrink-0 items-center gap-1.5 text-xs" data-state={it.state}>
            {it.state === 'uploading' && (
              <>
                <Loader2 className="size-3.5 animate-spin" /> {t.upload.uploading}
              </>
            )}
            {it.state === 'queued' && (
              <>
                <Loader2 className="size-3.5 animate-spin text-steel" /> {t.upload.queued}
              </>
            )}
            {it.state === 'done' && (
              <span className="flex items-center gap-1 text-accent-strong">
                <CheckCircle2 className="size-3.5" /> {t.upload.done}
              </span>
            )}
            {it.state === 'stored' && (
              <span className="flex items-center gap-1 text-accent-strong">
                <CheckCircle2 className="size-3.5" /> {t.upload.stored}
              </span>
            )}
            {it.state === 'error' && (
              <span className="flex items-center gap-1 text-danger" title={it.message}>
                <XCircle className="size-3.5" /> {it.message ?? t.upload.failed}
              </span>
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}

function DropZone({ accept, onFiles, camera, hint }: { accept: string; onFiles: (f: FileList) => void; camera?: boolean; hint: string }) {
  const { t } = useI18n();
  const input = useRef<HTMLInputElement>(null);
  const cam = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    if (e.dataTransfer.files.length) onFiles(e.dataTransfer.files);
  };
  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={onDrop}
      className={`flex flex-col items-center rounded-lg border-2 border-dashed px-4 py-8 text-center transition-colors ${over ? 'border-accent bg-accent-soft' : 'border-line bg-surface'}`}
    >
      <FileUp className="size-8 text-ink-faint" aria-hidden />
      <p className="mt-3 text-sm text-ink-muted">
        {t.upload.drop}{' '}
        <button type="button" className="font-medium text-ink underline" onClick={() => input.current?.click()}>
          {t.upload.browse}
        </button>
      </p>
      <p className="mt-1 text-xs text-ink-faint">{hint}</p>
      <input
        ref={input}
        type="file"
        accept={accept}
        multiple
        className="sr-only"
        data-testid="file-input"
        onChange={(e) => {
          if (e.target.files?.length) onFiles(e.target.files);
          e.target.value = '';
        }}
      />
      {camera && (
        <>
          <button type="button" className={buttonClass('secondary', 'sm', 'mt-4 sm:hidden')} onClick={() => cam.current?.click()}>
            <Camera className="size-4" /> {t.upload.camera}
          </button>
          <input
            ref={cam}
            type="file"
            accept="image/*"
            capture="environment"
            className="sr-only"
            onChange={(e) => {
              if (e.target.files?.length) onFiles(e.target.files);
              e.target.value = '';
            }}
          />
        </>
      )}
    </div>
  );
}

function SiteAndPeriod({ siteId, setSiteId, ps, setPs, pe, setPe, showPeriod }: { siteId: string; setSiteId: (v: string) => void; ps: string; setPs: (v: string) => void; pe: string; setPe: (v: string) => void; showPeriod: boolean }) {
  const { t } = useI18n();
  const { company } = useCompany();
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <Field label={t.upload.site} htmlFor="u-site">
        <Select id="u-site" value={siteId} onChange={(e) => setSiteId(e.target.value)}>
          <option value="">{t.common.none}</option>
          {company.sites.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </Select>
      </Field>
      {showPeriod && (
        <>
          <Field label={t.upload.periodStart} htmlFor="u-ps" optional={t.common.optional}>
            <Input id="u-ps" type="date" value={ps} onChange={(e) => setPs(e.target.value)} />
          </Field>
          <Field label={t.upload.periodEnd} htmlFor="u-pe" optional={t.common.optional}>
            <Input id="u-pe" type="date" value={pe} onChange={(e) => setPe(e.target.value)} />
          </Field>
        </>
      )}
    </div>
  );
}

function DocumentsTab({ mode }: { mode: 'documents' | 'tally' | 'meter' }) {
  const { t } = useI18n();
  const { companyId, company } = useCompany();
  const [kind, setKind] = useState<Kind>(mode === 'tally' ? 'tally_export' : mode === 'meter' ? 'meter_csv' : 'electricity_bill');
  const [siteId, setSiteId] = useState(company.sites[0]?.id ?? '');
  const [ps, setPs] = useState('');
  const [pe, setPe] = useState('');
  const { items, upload } = useUploader(kind, () => ({ siteId, periodStart: ps, periodEnd: pe }));
  const accept = mode === 'tally' ? '.xml,.xlsx,.xls' : mode === 'meter' ? '.csv' : 'application/pdf,image/jpeg,image/png,image/webp,image/heic,.heic';
  const hint = mode === 'tally' ? t.upload.tallyHint : mode === 'meter' ? t.upload.meterHint : t.upload.hint;
  return (
    <div className="space-y-4">
      {mode === 'documents' && (
        <Field label={t.upload.kind} htmlFor="u-kind">
          <Select id="u-kind" value={kind} onChange={(e) => setKind(e.target.value as Kind)} className="sm:max-w-xs">
            <option value="electricity_bill">{t.docKinds.electricity_bill}</option>
            <option value="fuel_invoice">{t.docKinds.fuel_invoice}</option>
          </Select>
        </Field>
      )}
      <SiteAndPeriod siteId={siteId} setSiteId={setSiteId} ps={ps} setPs={setPs} pe={pe} setPe={setPe} showPeriod={mode === 'documents'} />
      {mode === 'meter' && (
        <a href={`/api/c/${companyId}/meter-template.csv`} className={buttonClass('secondary', 'sm')} download>
          <Download className="size-4" /> {t.upload.downloadTemplate}
        </a>
      )}
      <DropZone accept={accept} onFiles={upload} camera={mode === 'documents'} hint={hint} />
      <ItemList items={items} />
      {items.some((i) => i.state === 'done') && (
        <LinkButton to={companyPath(companyId, 'review')} variant="accent" size="sm">
          {t.upload.goReview}
        </LinkButton>
      )}
    </div>
  );
}

function ManualTab() {
  const { t } = useI18n();
  const { companyId, company } = useCompany();
  const qc = useQueryClient();
  const [evidence, setEvidence] = useState<{ id: string; name: string } | null>(null);
  const [evidenceError, setEvidenceError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const form = useForm<z.input<typeof manualEntrySchema>>({
    resolver: zodResolver(manualEntrySchema),
    defaultValues: { kind: 'production', category: 'production', unit: 't', dataQuality: 'actual', siteId: company.sites[0]?.id, evidenceDocumentId: '' },
  });
  const kind = form.watch('kind');
  const errors = form.formState.errors;

  const uploadEvidence = async (files: FileList) => {
    const file = files[0];
    if (!file) return;
    setEvidenceError(null);
    const fd = new FormData();
    fd.set('file', file);
    fd.set('kind', 'evidence');
    const site = form.getValues('siteId');
    if (site) fd.set('siteId', site);
    try {
      const r = await postForm<UploadResult>(`/api/c/${companyId}/documents`, fd);
      setEvidence({ id: r.id, name: r.filename });
      form.setValue('evidenceDocumentId', r.id, { shouldValidate: true });
    } catch (err) {
      setEvidenceError(err instanceof ApiError ? err.message : errorText(t, err));
    }
  };

  const submit = useMutation({
    mutationFn: (v: z.input<typeof manualEntrySchema>) => call(api.c[':companyId'].manual.$post({ param: { companyId }, json: manualEntrySchema.parse(v) })),
    onSuccess: () => {
      setDone(true);
      setEvidence(null);
      form.reset({ ...form.getValues(), quantity: undefined, costInr: undefined, note: '', evidenceDocumentId: '' });
      qc.invalidateQueries({ queryKey: ['extractions', companyId] });
    },
  });

  return (
    <form onSubmit={form.handleSubmit((v) => submit.mutate(v))} noValidate className="space-y-4" data-testid="manual-form">
      <p className="text-sm text-ink-muted">{t.upload.manualSub}</p>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label={t.fields.kind} htmlFor="m-kind">
          <Select
            id="m-kind"
            {...form.register('kind', {
              onChange: (e) => {
                const k = e.target.value;
                form.setValue('category', k === 'production' ? 'production' : k === 'electricity' ? 'grid_electricity' : 'diesel');
                form.setValue('unit', k === 'production' ? 't' : k === 'electricity' ? 'kWh' : 'litre');
              },
            })}
          >
            {ACTIVITY_KINDS.map((k) => (
              <option key={k} value={k}>
                {t.activityKinds[k]}
              </option>
            ))}
          </Select>
        </Field>
        {kind === 'production' ? (
          <Field label={t.upload.product} htmlFor="m-product" error={errors.productId ? t.errors.required : undefined}>
            <Select id="m-product" defaultValue="" {...form.register('productId')}>
              <option value="" disabled>
                {t.pilot.selectPlaceholder}
              </option>
              {company.products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.cnCode})
                </option>
              ))}
            </Select>
          </Field>
        ) : (
          <Field label={t.fields.category} htmlFor="m-cat">
            <Select id="m-cat" {...form.register('category')}>
              {ENERGY_CATEGORY_KEYS.map((k) => (
                <option key={k} value={k}>
                  {t.categories[k]}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field label={t.upload.site} htmlFor="m-site">
          <Select id="m-site" {...form.register('siteId')}>
            {company.sites.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t.fields.quantity} htmlFor="m-qty" error={fieldError(t, errors.quantity?.message ? 'required' : undefined)}>
          <Input id="m-qty" type="number" step="any" inputMode="decimal" {...form.register('quantity', { valueAsNumber: true })} />
        </Field>
        <Field label={t.fields.unit} htmlFor="m-unit">
          <Input id="m-unit" {...form.register('unit')} />
        </Field>
        <Field label={t.fields.costInr} htmlFor="m-cost" optional={t.common.optional}>
          <Input id="m-cost" type="number" step="any" inputMode="decimal" {...form.register('costInr', { setValueAs: (v) => (v === '' || v === null ? undefined : Number(v)) })} />
        </Field>
        <Field label={t.fields.periodStart} htmlFor="m-ps" error={errors.periodStart ? t.errors.required : undefined}>
          <Input id="m-ps" type="date" {...form.register('periodStart')} />
        </Field>
        <Field label={t.fields.periodEnd} htmlFor="m-pe" error={fieldError(t, errors.periodEnd?.message ? (errors.periodEnd.message === 'period_order' ? 'period_order' : 'required') : undefined)}>
          <Input id="m-pe" type="date" {...form.register('periodEnd')} />
        </Field>
        <Field label={t.fields.dataQuality} htmlFor="m-dq">
          <Select id="m-dq" {...form.register('dataQuality')}>
            {DATA_QUALITY.map((q) => (
              <option key={q} value={q}>
                {t.dataQuality[q]}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Field label={t.fields.note} htmlFor="m-note" optional={t.common.optional}>
        <Textarea id="m-note" rows={2} {...form.register('note')} />
      </Field>
      <Field label={t.upload.evidence} hint={t.upload.evidenceHint} error={errors.evidenceDocumentId ? t.errors.required : (evidenceError ?? undefined)}>
        {evidence ? (
          <p className="flex items-center gap-2 text-sm text-accent-strong">
            <CheckCircle2 className="size-4" /> {evidence.name}
          </p>
        ) : (
          <input
            type="file"
            accept="application/pdf,image/*"
            data-testid="evidence-input"
            onChange={(e) => e.target.files && uploadEvidence(e.target.files)}
            className="block w-full text-sm file:mr-3 file:rounded-md file:border file:border-line file:bg-surface-elevated file:px-3 file:py-1.5 file:text-sm"
          />
        )}
      </Field>
      {submit.isError && <Alert kind="error">{errorText(t, submit.error)}</Alert>}
      {done && <Alert kind="success">{t.upload.manualDone}</Alert>}
      <Button type="submit" loading={submit.isPending}>
        {t.upload.submitManual}
      </Button>
    </form>
  );
}

function RecentUploads() {
  const { t, lang } = useI18n();
  const { companyId } = useCompany();
  const L = useLabels();
  const q = useQuery({
    queryKey: ['documents', companyId, 'recent'],
    queryFn: () => call(api.c[':companyId'].documents.$get({ param: { companyId }, query: { take: '15' } })),
  });
  if (!q.data?.length) return null;
  return (
    <Card className="mt-6">
      <CardHeader title={t.upload.recent} />
      <Table>
        <thead>
          <tr>
            <Th>{t.review.document}</Th>
            <Th>{t.upload.kind}</Th>
            <Th>{t.common.status}</Th>
            <Th>{t.common.date}</Th>
          </tr>
        </thead>
        <tbody>
          {q.data.map((d) => (
            <tr key={d.id}>
              <Td>
                <DocumentLink documentId={d.id} filename={d.filename} />
              </Td>
              <Td>{L.docKind(d.kind)}</Td>
              <Td>
                <Badge tone={d.status === 'failed' ? 'red' : d.status === 'extracted' ? 'green' : 'neutral'}>{label(t.docStatus, d.status)}</Badge>
                {d.pending > 0 && <span className="ml-2 text-xs text-amber">{d.pending} {t.extractionStatus.pending.toLowerCase()}</span>}
              </Td>
              <Td className="whitespace-nowrap text-ink-faint">{fmtDateTime(d.createdAt, lang)}</Td>
            </tr>
          ))}
        </tbody>
      </Table>
    </Card>
  );
}

function label(map: Record<string, string>, k: string) {
  return map[k] ?? k;
}

export function UploadPage() {
  const { t } = useI18n();
  useTitle(t.upload.title);
  const { can } = useCompany();
  const [tab, setTab] = useState<Tab>('documents');
  return (
    <>
      <PageHeader title={t.upload.title} sub={t.upload.sub} />
      {!can('document.upload') ? (
        <Alert kind="info">{t.upload.noPermission}</Alert>
      ) : (
        <Card className="p-4 sm:p-5">
          <Tabs
            value={tab}
            onChange={setTab}
            tabs={[
              { id: 'documents', label: t.upload.tabs.documents },
              { id: 'tally', label: t.upload.tabs.tally },
              { id: 'meter', label: t.upload.tabs.meter },
              { id: 'manual', label: t.upload.tabs.manual },
            ]}
          />
          {tab === 'manual' ? <ManualTab /> : <DocumentsTab key={tab} mode={tab} />}
        </Card>
      )}
      <RecentUploads />
    </>
  );
}
