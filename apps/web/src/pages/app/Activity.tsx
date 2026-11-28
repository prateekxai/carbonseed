import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Activity as ActivityIcon, History, Pencil } from 'lucide-react';
import { useState } from 'react';
import { useTitle } from '../../components/brand';
import { Alert, Badge, Button, Card, Drawer, EmptyState, Field, Input, Modal, PageHeader, Select, Spinner, Table, Td, Textarea, Th } from '../../components/ui';
import { useI18n } from '../../i18n';
import { api, call } from '../../lib/api';
import { useCompany } from '../../lib/company';
import { errorText } from '../../lib/errors';
import { fmtDate, fmtDateTime, fmtINR, fmtNumber, ymd } from '../../lib/format';
import { DocumentLink, useLabels } from './shared';

type Kind = '' | 'electricity' | 'fuel' | 'production' | 'other';

type Row = Awaited<ReturnType<typeof fetchRows>>[number];
const fetchRows = (companyId: string, query: Record<string, string>) => call(api.c[':companyId'].activity.$get({ param: { companyId }, query }));

export function ActivityPage() {
  const { t, lang } = useI18n();
  useTitle(t.activity.title);
  const { companyId, can } = useCompany();
  const L = useLabels();
  const [kind, setKind] = useState<Kind>('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [showOld, setShowOld] = useState(false);
  const [editing, setEditing] = useState<Row | null>(null);
  const [historyId, setHistoryId] = useState<string | null>(null);

  const query: Record<string, string> = {};
  if (kind) query.kind = kind;
  if (from) query.from = from;
  if (to) query.to = to;
  if (showOld) query.includeSuperseded = 'true';
  const q = useQuery({ queryKey: ['activity', companyId, query], queryFn: () => fetchRows(companyId, query) });

  return (
    <>
      <PageHeader title={t.activity.title} sub={t.activity.sub} />
      <Card className="mb-4 p-3 sm:p-4">
        <div className="grid gap-3 sm:grid-cols-4 sm:items-end">
          <Field label={t.activity.kind} htmlFor="a-kind">
            <Select id="a-kind" value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
              <option value="">{t.common.all}</option>
              {(['electricity', 'fuel', 'production', 'other'] as const).map((k) => (
                <option key={k} value={k}>
                  {t.activityKinds[k]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t.common.from} htmlFor="a-from">
            <Input id="a-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </Field>
          <Field label={t.common.to} htmlFor="a-to">
            <Input id="a-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </Field>
          <label className="flex h-10 items-center gap-2 text-sm text-ink-muted">
            <input type="checkbox" checked={showOld} onChange={(e) => setShowOld(e.target.checked)} className="size-4" />
            {t.activity.showSuperseded}
          </label>
        </div>
      </Card>
      <Card>
        {q.isLoading ? (
          <Spinner />
        ) : q.isError ? (
          <Alert kind="error" className="m-4">
            {errorText(t, q.error)}
          </Alert>
        ) : !q.data?.length ? (
          <EmptyState icon={<ActivityIcon className="size-8" />} title={t.activity.empty} />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>{t.common.period}</Th>
                <Th>{t.activity.category}</Th>
                <Th className="text-right">{t.activity.quantity}</Th>
                <Th className="text-right">{t.activity.cost}</Th>
                <Th>{t.activity.source}</Th>
                <Th>{t.activity.evidence}</Th>
                <Th />
              </tr>
            </thead>
            <tbody data-testid="activity-rows">
              {q.data.map((r) => (
                <tr key={r.id} className={r.superseded ? 'opacity-50' : undefined}>
                  <Td className="whitespace-nowrap">
                    {fmtDate(r.periodStart, lang)}
                    <span className="block text-xs text-ink-faint">– {fmtDate(r.periodEnd, lang)}</span>
                  </Td>
                  <Td>
                    <span className="font-medium text-ink">{r.kind === 'production' ? (r.product?.name ?? L.category(r.category)) : L.category(r.category)}</span>
                    <span className="block text-xs text-ink-faint">
                      {L.kind(r.kind)}
                      {r.product?.cnCode && ` · CN ${r.product.cnCode}`}
                      {r.siteName && ` · ${r.siteName}`}
                    </span>
                  </Td>
                  <Td className="text-right whitespace-nowrap tabular-nums">
                    {fmtNumber(r.quantity, lang, 2)} {r.unit}
                  </Td>
                  <Td className="text-right whitespace-nowrap tabular-nums">{fmtINR(r.costInr, lang)}</Td>
                  <Td>
                    <span className="flex flex-wrap gap-1">
                      <Badge>{L.source(r.source)}</Badge>
                      {r.dataQuality !== 'actual' && <Badge tone="amber">{L.quality(r.dataQuality)}</Badge>}
                      {r.supersedesId && <Badge tone="steel">{t.activity.corrected}</Badge>}
                      {r.superseded && <Badge>{t.activity.superseded}</Badge>}
                    </span>
                  </Td>
                  <Td>{r.document ? <DocumentLink documentId={r.document.id} filename={r.document.filename} /> : '—'}</Td>
                  <Td className="text-right whitespace-nowrap">
                    <button type="button" className="rounded p-1.5 text-ink-faint hover:bg-surface-muted hover:text-ink" title={t.activity.history} onClick={() => setHistoryId(r.id)}>
                      <History className="size-4" />
                    </button>
                    {can('activity.correct') && !r.superseded && (
                      <button type="button" className="rounded p-1.5 text-ink-faint hover:bg-surface-muted hover:text-ink" title={t.activity.correct} onClick={() => setEditing(r)}>
                        <Pencil className="size-4" />
                      </button>
                    )}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
      {editing && <CorrectModal row={editing} onClose={() => setEditing(null)} />}
      <HistoryDrawer id={historyId} onClose={() => setHistoryId(null)} />
    </>
  );
}

function CorrectModal({ row, onClose }: { row: Row; onClose: () => void }) {
  const { t } = useI18n();
  const { companyId } = useCompany();
  const qc = useQueryClient();
  const [quantity, setQuantity] = useState(String(row.quantity));
  const [cost, setCost] = useState(row.costInr === null ? '' : String(row.costInr));
  const [ps, setPs] = useState(ymd(row.periodStart));
  const [pe, setPe] = useState(ymd(row.periodEnd));
  const [reason, setReason] = useState('');
  const m = useMutation({
    mutationFn: () =>
      call(
        api.c[':companyId'].activity[':id'].correct.$post({
          param: { companyId, id: row.id },
          json: {
            ...(Number(quantity) !== row.quantity ? { quantity: Number(quantity) } : {}),
            ...(cost !== '' && Number(cost) !== row.costInr ? { costInr: Number(cost) } : {}),
            ...(ps !== ymd(row.periodStart) ? { periodStart: ps } : {}),
            ...(pe !== ymd(row.periodEnd) ? { periodEnd: pe } : {}),
            reason,
          },
        }),
      ),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['activity', companyId] });
      onClose();
    },
  });
  return (
    <Modal open onClose={onClose} title={t.activity.correctTitle}>
      <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={`${t.activity.quantity} (${row.unit})`} htmlFor="c-q">
            <Input id="c-q" type="number" step="any" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
          </Field>
          <Field label={t.fields.costInr} htmlFor="c-c">
            <Input id="c-c" type="number" step="any" value={cost} onChange={(e) => setCost(e.target.value)} />
          </Field>
          <Field label={t.fields.periodStart} htmlFor="c-ps">
            <Input id="c-ps" type="date" value={ps} onChange={(e) => setPs(e.target.value)} />
          </Field>
          <Field label={t.fields.periodEnd} htmlFor="c-pe">
            <Input id="c-pe" type="date" value={pe} onChange={(e) => setPe(e.target.value)} />
          </Field>
        </div>
        <Field label={t.activity.reason} htmlFor="c-r">
          <Textarea id="c-r" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        {m.isError && <Alert kind="error">{errorText(t, m.error)}</Alert>}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {t.common.cancel}
          </Button>
          <Button loading={m.isPending} disabled={reason.trim().length < 3} onClick={() => m.mutate()}>
            {t.common.save}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function HistoryDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { t, lang } = useI18n();
  const { companyId } = useCompany();
  const q = useQuery({
    queryKey: ['activity-history', companyId, id],
    queryFn: () => call(api.c[':companyId'].activity[':id'].$get({ param: { companyId, id: id! } })),
    enabled: !!id,
  });
  return (
    <Drawer open={!!id} onClose={onClose} title={t.activity.history}>
      {q.isLoading ? (
        <Spinner />
      ) : q.data ? (
        <ol className="space-y-3">
          {q.data.history.map((h, i) => (
            <li key={h.id} className="rounded-md border border-line p-3 text-sm">
              <p className="font-medium">{t.activity.version(q.data!.history.length - i)}</p>
              <p className="mt-1 text-ink-muted tabular-nums">
                {fmtNumber(h.quantity, lang, 2)} · {fmtINR(h.costInr, lang)} · {fmtDate(h.periodStart, lang)} – {fmtDate(h.periodEnd, lang)}
              </p>
              <p className="text-xs text-ink-faint">{fmtDateTime(h.createdAt, lang)}</p>
              {h.corrections.map((c) => (
                <p key={c.id} className="mt-2 text-xs text-amber">
                  {c.field}: {String(c.oldValue)} → {String(c.newValue)} — “{c.reason}”
                </p>
              ))}
            </li>
          ))}
        </ol>
      ) : null}
    </Drawer>
  );
}
