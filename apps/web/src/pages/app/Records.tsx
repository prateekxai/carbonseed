import { COMPLIANCE_KINDS, DOCUMENT_KINDS, type ComplianceKind } from '@carbonseed/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FolderArchive, Plus, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { useTitle } from '../../components/brand';
import { Alert, Badge, Button, Card, EmptyState, Field, Input, Modal, PageHeader, Select, Spinner, Table, Td, Textarea, Th } from '../../components/ui';
import { useI18n } from '../../i18n';
import { ApiError, api, call, postForm } from '../../lib/api';
import { useCompany } from '../../lib/company';
import { errorText } from '../../lib/errors';
import { fmtDate, fmtDateTime, shortHash } from '../../lib/format';
import { DocumentLink, useLabels } from './shared';

const DAY = 86_400_000;

export function CompliancePage() {
  const { t, lang } = useI18n();
  useTitle(t.compliance.title);
  const { companyId, can, company } = useCompany();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const q = useQuery({ queryKey: ['compliance', companyId], queryFn: () => call(api.c[':companyId'].compliance.$get({ param: { companyId } })) });

  return (
    <>
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-2">
            {t.compliance.title} <Badge tone="steel">{t.compliance.badge}</Badge>
          </span>
        }
        sub={t.compliance.sub}
        actions={
          can('compliance.write') && (
            <Button onClick={() => setOpen(true)}>
              <Plus className="size-4" /> {t.compliance.add}
            </Button>
          )
        }
      />
      <Card>
        {q.isLoading ? (
          <Spinner />
        ) : !q.data?.length ? (
          <EmptyState icon={<ShieldCheck className="size-8" />} title={t.compliance.empty} />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>{t.compliance.titleField}</Th>
                <Th>{t.compliance.kind}</Th>
                <Th>{t.compliance.validUntil}</Th>
                <Th>{t.compliance.document}</Th>
              </tr>
            </thead>
            <tbody>
              {q.data.map((r) => {
                const days = r.validUntil ? Math.ceil((new Date(r.validUntil).getTime() - Date.now()) / DAY) : null;
                return (
                  <tr key={r.id}>
                    <Td>
                      <span className="font-medium text-ink">{r.title}</span>
                      <span className="block text-xs text-ink-faint">
                        {[r.referenceNo, r.site?.name, r.issuedAt && `${t.compliance.issued}: ${fmtDate(r.issuedAt, lang)}`].filter(Boolean).join(' · ')}
                      </span>
                    </Td>
                    <Td>{t.compliance.kinds[r.kind as ComplianceKind]}</Td>
                    <Td className="whitespace-nowrap">
                      {r.validUntil ? (
                        <>
                          {fmtDate(r.validUntil, lang)}
                          <span className="mt-0.5 block">
                            {days! < 0 ? (
                              <Badge tone="red">{t.compliance.expired(-days!)}</Badge>
                            ) : days! <= 30 ? (
                              <Badge tone="amber">{t.compliance.expiresIn(days!)}</Badge>
                            ) : (
                              <Badge tone="green">{t.compliance.valid}</Badge>
                            )}
                          </span>
                        </>
                      ) : (
                        '—'
                      )}
                    </Td>
                    <Td>{r.document ? <DocumentLink documentId={r.document.id} filename={r.document.filename} /> : '—'}</Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>
      {open && (
        <ComplianceModal
          sites={company.sites}
          onClose={() => setOpen(false)}
          onDone={() => {
            setOpen(false);
            qc.invalidateQueries({ queryKey: ['compliance', companyId] });
          }}
        />
      )}
    </>
  );
}

function ComplianceModal({ sites, onClose, onDone }: { sites: { id: string; name: string }[]; onClose: () => void; onDone: () => void }) {
  const { t } = useI18n();
  const { companyId } = useCompany();
  const [kind, setKind] = useState<ComplianceKind>('spcb_consent');
  const [title, setTitle] = useState('');
  const [referenceNo, setRef] = useState('');
  const [issuedAt, setIssued] = useState('');
  const [validUntil, setValid] = useState('');
  const [siteId, setSite] = useState(sites[0]?.id ?? '');
  const [notes, setNotes] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const m = useMutation({
    mutationFn: async () => {
      let documentId: string | undefined;
      if (file) {
        const fd = new FormData();
        fd.set('file', file);
        fd.set('kind', 'compliance');
        if (siteId) fd.set('siteId', siteId);
        documentId = (await postForm<{ id: string }>(`/api/c/${companyId}/documents`, fd)).id;
      }
      return call(
        api.c[':companyId'].compliance.$post({
          param: { companyId },
          json: { kind, title, ...(referenceNo ? { referenceNo } : {}), ...(issuedAt ? { issuedAt } : {}), ...(validUntil ? { validUntil } : {}), ...(siteId ? { siteId } : {}), ...(notes ? { notes } : {}), ...(documentId ? { documentId } : {}) },
        }),
      );
    },
    onSuccess: onDone,
    onError: (e) => setErr(e instanceof ApiError ? e.message : errorText(t, e)),
  });
  return (
    <Modal open onClose={onClose} title={t.compliance.add}>
      <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t.compliance.kind} htmlFor="c-kind">
            <Select id="c-kind" value={kind} onChange={(e) => setKind(e.target.value as ComplianceKind)}>
              {COMPLIANCE_KINDS.map((k) => (
                <option key={k} value={k}>
                  {t.compliance.kinds[k]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t.common.site} htmlFor="c-site">
            <Select id="c-site" value={siteId} onChange={(e) => setSite(e.target.value)}>
              <option value="">{t.common.none}</option>
              {sites.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label={t.compliance.titleField} htmlFor="c-title">
          <Input id="c-title" value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label={t.compliance.reference} htmlFor="c-ref">
            <Input id="c-ref" value={referenceNo} onChange={(e) => setRef(e.target.value)} />
          </Field>
          <Field label={t.compliance.issued} htmlFor="c-iss">
            <Input id="c-iss" type="date" value={issuedAt} onChange={(e) => setIssued(e.target.value)} />
          </Field>
          <Field label={t.compliance.validUntil} htmlFor="c-val">
            <Input id="c-val" type="date" value={validUntil} onChange={(e) => setValid(e.target.value)} />
          </Field>
        </div>
        <Field label={t.compliance.notes} htmlFor="c-notes">
          <Textarea id="c-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
        <Field label={t.compliance.attach}>
          <input type="file" accept="application/pdf,image/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="block w-full text-sm" />
        </Field>
        {err && <Alert kind="error">{err}</Alert>}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {t.common.cancel}
          </Button>
          <Button loading={m.isPending} disabled={title.trim().length < 2} onClick={() => m.mutate()}>
            {t.common.save}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

export function EvidencePage() {
  const { t, lang } = useI18n();
  useTitle(t.evidence.title);
  const { companyId } = useCompany();
  const L = useLabels();
  const [kind, setKind] = useState('');
  const [search, setSearch] = useState('');
  const query: Record<string, string> = { take: '200', ...(kind ? { kind } : {}), ...(search.trim().length >= 2 ? { q: search.trim() } : {}) };
  const q = useQuery({ queryKey: ['documents', companyId, query], queryFn: () => call(api.c[':companyId'].documents.$get({ param: { companyId }, query })) });
  return (
    <>
      <PageHeader title={t.evidence.title} sub={t.evidence.sub} />
      <Card className="mb-4 p-3 sm:p-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t.upload.kind} htmlFor="e-kind">
            <Select id="e-kind" value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="">{t.common.all}</option>
              {DOCUMENT_KINDS.map((k) => (
                <option key={k} value={k}>
                  {L.docKind(k)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t.common.search} htmlFor="e-q">
            <Input id="e-q" placeholder={t.evidence.search} value={search} onChange={(e) => setSearch(e.target.value)} />
          </Field>
        </div>
      </Card>
      <Card>
        {q.isLoading ? (
          <Spinner />
        ) : !q.data?.length ? (
          <EmptyState icon={<FolderArchive className="size-8" />} title={t.evidence.empty} />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>{t.evidence.file}</Th>
                <Th>{t.upload.kind}</Th>
                <Th>{t.evidence.used}</Th>
                <Th>SHA-256</Th>
                <Th>{t.evidence.uploaded}</Th>
              </tr>
            </thead>
            <tbody data-testid="evidence-rows">
              {q.data.map((d) => (
                <tr key={d.id}>
                  <Td>
                    <DocumentLink documentId={d.id} filename={d.filename} />
                    {d.siteName && <span className="block text-xs text-ink-faint">{d.siteName}</span>}
                  </Td>
                  <Td>{L.docKind(d.kind)}</Td>
                  <Td className="text-xs">
                    {d.activityRows > 0 && <span className="block">{t.evidence.rows(d.activityRows)}</span>}
                    {d.pending > 0 && <span className="block text-amber">{t.evidence.pending(d.pending)}</span>}
                    {d.activityRows === 0 && d.pending === 0 && '—'}
                  </Td>
                  <Td className="font-mono text-xs text-ink-faint" title={d.sha256}>
                    {shortHash(d.sha256)}
                  </Td>
                  <Td className="whitespace-nowrap text-ink-faint">{fmtDateTime(d.createdAt, lang)}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
