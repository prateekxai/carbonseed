import { factorSchema, type FactorInput } from '@carbonseed/shared';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ClipboardCheck, KeyRound, Plus, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { useTitle } from '../../components/brand';
import { Alert, Badge, Button, Card, CardHeader, CopyField, EmptyState, Field, Input, LinkButton, Modal, PageHeader, Select, Spinner, Table, Td, Textarea, Th } from '../../components/ui';
import { useI18n } from '../../i18n';
import { api, call } from '../../lib/api';
import { errorText } from '../../lib/errors';
import { fmtDate, fmtDateTime, shortHash } from '../../lib/format';
import { actionLabel } from '../app/Audit';
import { ConfidenceBadge, label } from '../app/shared';

export function AdminReviews() {
  const { t, lang } = useI18n();
  useTitle(t.adminNav.reviews);
  const q = useQuery({ queryKey: ['admin', 'reviews'], queryFn: () => call(api.admin.reviews.$get()) });
  return (
    <>
      <PageHeader title={t.adminNav.reviews} sub={t.admin.reviewsSub} />
      <Card>
        {q.isLoading ? (
          <Spinner />
        ) : !q.data?.length ? (
          <EmptyState icon={<ClipboardCheck className="size-8" />} title={t.review.empty} />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>{t.admin.company}</Th>
                <Th>{t.upload.kind}</Th>
                <Th>{t.review.document}</Th>
                <Th>{t.common.period}</Th>
                <Th>{t.review.confidence}</Th>
                <Th />
              </tr>
            </thead>
            <tbody data-testid="admin-review-rows">
              {q.data.map((x) => (
                <tr key={x.id}>
                  <Td className="font-medium text-ink">{x.companyName}</Td>
                  <Td>{label(t.docTypes, x.docType)}</Td>
                  <Td className="max-w-[14rem] truncate">{x.filename ?? '—'}</Td>
                  <Td className="whitespace-nowrap">{fmtDate(x.periodStart, lang)}</Td>
                  <Td>
                    <ConfidenceBadge value={x.overallConfidence} t={t} />
                  </Td>
                  <Td className="text-right">
                    <LinkButton size="sm" to={`/app/c/${x.companyId}/review/${x.id}`}>
                      {t.admin.open}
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

type Factor = NonNullable<Awaited<ReturnType<typeof fetchFactors>>>[number];
const fetchFactors = () => call(api.admin.factors.$get());

export function AdminFactors() {
  const { t, lang } = useI18n();
  useTitle(t.adminNav.factors);
  const q = useQuery({ queryKey: ['admin', 'factors'], queryFn: fetchFactors });
  const [editing, setEditing] = useState<Factor | 'new' | null>(null);
  return (
    <>
      <PageHeader
        title={t.adminNav.factors}
        sub={t.admin.factorsSub}
        actions={
          <Button onClick={() => setEditing('new')}>
            <Plus className="size-4" /> {t.admin.addVersion}
          </Button>
        }
      />
      <Card>
        {q.isLoading ? (
          <Spinner />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>{t.admin.name}</Th>
                <Th>{t.admin.version}</Th>
                <Th className="text-right">{t.admin.value}</Th>
                <Th>{t.admin.source}</Th>
                <Th>{t.admin.validFrom}</Th>
                <Th />
              </tr>
            </thead>
            <tbody data-testid="factor-rows">
              {q.data?.map((f) => (
                <tr key={f.id}>
                  <Td>
                    <span className="font-medium text-ink">{f.name}</span>
                    <span className="block font-mono text-xs text-ink-faint">
                      {f.key} · {t.admin.scope} {f.scope}
                    </span>
                  </Td>
                  <Td className="text-xs">
                    {f.version}
                    <span className="mt-1 flex flex-wrap gap-1">
                      {f.isPlaceholder && f.value === null && <Badge tone="amber">{t.admin.placeholder}</Badge>}
                      {f.isDemo && <Badge tone="amber">{t.common.demo}</Badge>}
                      {f.usedInRuns && <Badge tone="steel">{t.admin.inUse}</Badge>}
                    </span>
                  </Td>
                  <Td className="text-right whitespace-nowrap tabular-nums">
                    {f.value ?? '—'} <span className="text-xs text-ink-faint">{f.unit}</span>
                  </Td>
                  <Td className="max-w-[18rem] text-xs">
                    {f.sourceUrl ? (
                      <a href={f.sourceUrl} target="_blank" rel="noreferrer" className="underline">
                        {f.sourceName}
                      </a>
                    ) : (
                      f.sourceName
                    )}
                  </Td>
                  <Td className="whitespace-nowrap text-xs">
                    {fmtDate(f.validFrom, lang)}
                    {f.validTo && ` – ${fmtDate(f.validTo, lang)}`}
                  </Td>
                  <Td className="text-right">
                    {!f.isDemo && !f.usedInRuns && (
                      <Button size="sm" variant="ghost" onClick={() => setEditing(f)}>
                        {t.common.edit}
                      </Button>
                    )}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
      {editing && <FactorModal factor={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function FactorModal({ factor, onClose }: { factor: Factor | null; onClose: () => void }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [f, setF] = useState<Record<string, string>>({
    key: factor?.key ?? '',
    name: factor?.name ?? '',
    category: factor?.category ?? 'fuel',
    scope: String(factor?.scope ?? 1),
    value: factor?.value === null || factor?.value === undefined ? '' : String(factor.value),
    unit: factor?.unit ?? 'kgCO2e/litre',
    activityUnit: factor?.activityUnit ?? 'litre',
    sourceName: factor?.sourceName ?? '',
    sourceUrl: factor?.sourceUrl ?? '',
    version: factor ? factor.version : '',
    validFrom: factor ? factor.validFrom.slice(0, 10) : '',
    validTo: factor?.validTo ? factor.validTo.slice(0, 10) : '',
    notes: factor?.notes ?? '',
  });
  const [err, setErr] = useState<string | null>(null);
  const set = (k: string) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }));
  const m = useMutation({
    mutationFn: async () => {
      const parsed = factorSchema.safeParse({
        ...f,
        scope: Number(f.scope),
        value: f.value === '' ? null : Number(f.value),
        validTo: f.validTo || null,
        sourceUrl: f.sourceUrl || undefined,
        notes: f.notes || undefined,
      });
      if (!parsed.success) throw new Error(parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
      const json: FactorInput = parsed.data;
      return factor ? call(api.admin.factors[':id'].$patch({ param: { id: factor.id }, json })) : call(api.admin.factors.$post({ json }));
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin', 'factors'] });
      onClose();
    },
    onError: (e) => setErr(e instanceof Error && !('status' in e) ? e.message : errorText(t, e)),
  });
  return (
    <Modal open onClose={onClose} title={factor ? `${t.common.edit}: ${factor.name}` : t.admin.addVersion} wide>
      <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label={t.admin.key} htmlFor="f-key">
            <Input id="f-key" value={f.key} onChange={set('key')} placeholder="grid_electricity" />
          </Field>
          <Field label={t.admin.name} htmlFor="f-name" className="sm:col-span-2">
            <Input id="f-name" value={f.name} onChange={set('name')} />
          </Field>
          <Field label={t.admin.category} htmlFor="f-cat">
            <Select id="f-cat" value={f.category} onChange={set('category')}>
              <option value="electricity">electricity</option>
              <option value="fuel">fuel</option>
              <option value="cbam_default">cbam_default</option>
            </Select>
          </Field>
          <Field label={t.admin.scope} htmlFor="f-scope">
            <Select id="f-scope" value={f.scope} onChange={set('scope')}>
              <option value="1">1</option>
              <option value="2">2</option>
              <option value="0">0 (CBAM default)</option>
            </Select>
          </Field>
          <Field label={t.admin.version} htmlFor="f-version">
            <Input id="f-version" value={f.version} onChange={set('version')} placeholder="v20 (2024-25)" />
          </Field>
          <Field label={t.admin.value} htmlFor="f-value">
            <Input id="f-value" type="number" step="any" value={f.value} onChange={set('value')} />
          </Field>
          <Field label={t.admin.unit} htmlFor="f-unit">
            <Input id="f-unit" value={f.unit} onChange={set('unit')} />
          </Field>
          <Field label={t.admin.activityUnit} htmlFor="f-au">
            <Input id="f-au" value={f.activityUnit} onChange={set('activityUnit')} />
          </Field>
          <Field label={t.admin.source} htmlFor="f-src" className="sm:col-span-2">
            <Input id="f-src" value={f.sourceName} onChange={set('sourceName')} />
          </Field>
          <Field label={t.admin.sourceUrl} htmlFor="f-url">
            <Input id="f-url" value={f.sourceUrl} onChange={set('sourceUrl')} />
          </Field>
          <Field label={t.admin.validFrom} htmlFor="f-from">
            <Input id="f-from" type="date" value={f.validFrom} onChange={set('validFrom')} />
          </Field>
          <Field label={t.admin.validTo} htmlFor="f-to">
            <Input id="f-to" type="date" value={f.validTo} onChange={set('validTo')} />
          </Field>
        </div>
        <Field label={t.common.notes} htmlFor="f-notes">
          <Textarea id="f-notes" rows={2} value={f.notes} onChange={set('notes')} />
        </Field>
        {err && <Alert kind="error">{err}</Alert>}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {t.common.cancel}
          </Button>
          <Button onClick={() => m.mutate()} loading={m.isPending}>
            {t.common.save}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

export function AdminTemplates() {
  const { t, lang } = useI18n();
  useTitle(t.adminNav.templates);
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin', 'templates'], queryFn: () => call(api.admin.templates.$get()) });
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: ({ id, text }: { id: string; text: string }) => call(api.admin.templates[':id'].$put({ param: { id }, json: { data: JSON.parse(text) } })),
    onSuccess: (_r, v) => {
      setDrafts((d) => {
        const n = { ...d };
        delete n[v.id];
        return n;
      });
      qc.invalidateQueries({ queryKey: ['admin', 'templates'] });
    },
  });
  const active = q.data?.filter((x) => x.isActive) ?? [];
  return (
    <>
      <PageHeader title={t.adminNav.templates} sub={t.admin.templatesSub} />
      {q.isLoading && <Spinner />}
      <div className="space-y-5">
        {active.map((tpl) => {
          const text = drafts[tpl.id] ?? JSON.stringify(tpl.data, null, 2);
          return (
            <Card key={tpl.id}>
              <CardHeader title={tpl.name} sub={`${tpl.kind} · v${tpl.version} · ${fmtDateTime(tpl.updatedAt, lang)}`} />
              <div className="space-y-3 p-4 sm:p-5">
                <Textarea
                  value={text}
                  rows={12}
                  className="font-mono text-xs"
                  spellCheck={false}
                  aria-label={tpl.name}
                  onChange={(e) => {
                    const v = e.target.value;
                    setDrafts((d) => ({ ...d, [tpl.id]: v }));
                    try {
                      JSON.parse(v);
                      setErrors((x) => ({ ...x, [tpl.id]: '' }));
                    } catch {
                      setErrors((x) => ({ ...x, [tpl.id]: t.admin.jsonInvalid }));
                    }
                  }}
                />
                {errors[tpl.id] && <p className="text-xs text-danger">{errors[tpl.id]}</p>}
                <Button size="sm" disabled={!drafts[tpl.id] || !!errors[tpl.id]} loading={save.isPending && save.variables?.id === tpl.id} onClick={() => save.mutate({ id: tpl.id, text })}>
                  {t.admin.saveVersion}
                </Button>
              </div>
            </Card>
          );
        })}
      </div>
    </>
  );
}

export function AdminJobs() {
  const { t, lang } = useI18n();
  useTitle(t.adminNav.jobs);
  const qc = useQueryClient();
  const [status, setStatus] = useState<'' | 'queued' | 'running' | 'succeeded' | 'failed'>('');
  const q = useQuery({ queryKey: ['admin', 'jobs', status], queryFn: () => call(api.admin.jobs.$get({ query: status ? { status } : {} })) });
  const retry = useMutation({ mutationFn: (id: string) => call(api.admin.jobs[':id'].retry.$post({ param: { id } })), onSuccess: () => qc.invalidateQueries({ queryKey: ['admin'] }) });
  return (
    <>
      <PageHeader
        title={t.adminNav.jobs}
        sub={t.admin.jobsSub}
        actions={
          <Select value={status} onChange={(e) => setStatus(e.target.value as typeof status)} className="w-40" aria-label={t.common.status}>
            <option value="">{t.admin.all}</option>
            {(['queued', 'running', 'succeeded', 'failed'] as const).map((s) => (
              <option key={s} value={s}>
                {t.admin.jobStatus[s]}
              </option>
            ))}
          </Select>
        }
      />
      {retry.isError && <Alert kind="error" className="mb-4">{errorText(t, retry.error)}</Alert>}
      <Card>
        {q.isLoading ? (
          <Spinner />
        ) : !q.data?.length ? (
          <EmptyState title={t.admin.nothing} />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>{t.admin.type}</Th>
                <Th>{t.admin.company}</Th>
                <Th>{t.common.status}</Th>
                <Th className="text-right">{t.admin.attempts}</Th>
                <Th>{t.common.date}</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {q.data.map((j) => (
                <tr key={j.id}>
                  <Td className="font-mono text-xs">{j.type}</Td>
                  <Td>{j.company ? <Link to={`/admin/companies/${j.company.id}`} className="hover:underline">{j.company.name}</Link> : '—'}</Td>
                  <Td>
                    <Badge tone={j.status === 'succeeded' ? 'green' : j.status === 'failed' ? 'red' : 'neutral'}>{t.admin.jobStatus[j.status]}</Badge>
                    {j.lastError && <span className="mt-1 block max-w-xs truncate text-xs text-danger" title={j.lastError}>{j.lastError}</span>}
                  </Td>
                  <Td className="text-right tabular-nums">{j.attempts}</Td>
                  <Td className="whitespace-nowrap text-ink-faint">{fmtDateTime(j.createdAt, lang)}</Td>
                  <Td className="text-right">
                    {j.status === 'failed' && (
                      <Button size="sm" variant="secondary" onClick={() => retry.mutate(j.id)} loading={retry.isPending && retry.variables === j.id}>
                        {t.admin.retry}
                      </Button>
                    )}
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

export function AdminAudit() {
  const { t, lang } = useI18n();
  useTitle(t.adminNav.audit);
  const [chain, setChain] = useState('');
  const q = useInfiniteQuery({
    queryKey: ['admin', 'audit', chain],
    initialPageParam: undefined as number | undefined,
    queryFn: ({ pageParam }) => call(api.admin.audit.$get({ query: { ...(chain ? { chain } : {}), ...(pageParam ? { before: String(pageParam) } : {}) } })),
    getNextPageParam: (last) => last.nextBefore ?? undefined,
  });
  const verify = useMutation({ mutationFn: () => call(api.admin.audit.verify.$get({ query: { chain: chain || 'platform' } })) });
  const events = q.data?.pages.flatMap((p) => p.events) ?? [];
  return (
    <>
      <PageHeader
        title={t.adminNav.audit}
        sub={t.admin.auditSub}
        actions={
          <>
            <Select value={chain} onChange={(e) => setChain(e.target.value)} className="w-44" aria-label={t.admin.chain}>
              <option value="">{t.admin.all}</option>
              <option value="platform">{t.admin.platformChain}</option>
            </Select>
            <Button variant="secondary" onClick={() => verify.mutate()} loading={verify.isPending}>
              <ShieldCheck className="size-4" /> {t.admin.verifyPlatform}
            </Button>
          </>
        }
      />
      {verify.data && (
        <Alert kind={verify.data.ok ? 'success' : 'error'} className="mb-4">
          {verify.data.ok ? t.audit.ok(verify.data.checked) : t.audit.broken(verify.data.firstBrokenSeq ?? 0)}
        </Alert>
      )}
      <Card>
        {q.isLoading ? (
          <Spinner />
        ) : (
          <>
            <Table>
              <thead>
                <tr>
                  <Th>#</Th>
                  <Th>{t.audit.when}</Th>
                  <Th>{t.admin.chain}</Th>
                  <Th>{t.audit.actor}</Th>
                  <Th>{t.audit.action}</Th>
                  <Th>{t.audit.hash}</Th>
                </tr>
              </thead>
              <tbody>
                {events.map((e) => (
                  <tr key={e.id}>
                    <Td className="text-ink-faint tabular-nums">{e.seq}</Td>
                    <Td className="whitespace-nowrap">{fmtDateTime(e.createdAt, lang)}</Td>
                    <Td className="text-xs">{e.chain === 'platform' ? t.admin.platformChain : (e.companyName ?? e.chain.slice(0, 8))}</Td>
                    <Td className="text-xs">{e.actorName ?? e.actorRole ?? '—'}</Td>
                    <Td className="font-medium text-ink">{actionLabel(e.action)}</Td>
                    <Td className="font-mono text-xs text-ink-faint">{shortHash(e.hash)}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
            {q.hasNextPage && (
              <div className="p-3 text-center">
                <Button variant="ghost" onClick={() => q.fetchNextPage()} loading={q.isFetchingNextPage}>
                  {t.audit.loadMore}
                </Button>
              </div>
            )}
          </>
        )}
      </Card>
    </>
  );
}

export function AdminUsers() {
  const { t, lang } = useI18n();
  useTitle(t.adminNav.users);
  const [search, setSearch] = useState('');
  const q = useQuery({ queryKey: ['admin', 'users', search], queryFn: () => call(api.admin.users.$get({ query: search.trim() ? { q: search.trim() } : {} })) });
  const [link, setLink] = useState<{ name: string; url: string } | null>(null);
  const reset = useMutation({
    mutationFn: (u: { id: string; name: string }) => call(api.admin.users[':id']['reset-link'].$post({ param: { id: u.id } })).then((r) => ({ name: u.name, url: r.resetUrl })),
    onSuccess: setLink,
  });
  return (
    <>
      <PageHeader title={t.adminNav.users} sub={t.admin.usersSub} actions={<Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t.common.search} className="w-56" aria-label={t.common.search} />} />
      {reset.isError && <Alert kind="error" className="mb-4">{errorText(t, reset.error)}</Alert>}
      <Card>
        {q.isLoading ? (
          <Spinner />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>{t.auth.name}</Th>
                <Th>{t.admin.platformRole}</Th>
                <Th>{t.admin.memberships}</Th>
                <Th>{t.team.lastLogin}</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {q.data?.map((u) => (
                <tr key={u.id}>
                  <Td>
                    <span className="font-medium text-ink">{u.name}</span>
                    <span className="block text-xs text-ink-faint">{u.email}</span>
                  </Td>
                  <Td>{u.platformRole ? <Badge tone="dark">{t.roles[u.platformRole]}</Badge> : '—'}</Td>
                  <Td className="text-xs">
                    {u.memberships.map((m) => (
                      <span key={m.company.id} className="block">
                        {m.company.name} · {t.roles[m.role]}
                      </span>
                    ))}
                  </Td>
                  <Td className="whitespace-nowrap text-ink-faint">{u.lastLoginAt ? fmtDateTime(u.lastLoginAt, lang) : t.team.never}</Td>
                  <Td className="text-right">
                    <Button size="sm" variant="ghost" onClick={() => reset.mutate({ id: u.id, name: u.name })}>
                      <KeyRound className="size-3.5" /> {t.admin.resetLink}
                    </Button>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
      <Modal open={!!link} onClose={() => setLink(null)} title={`${t.admin.resetLink} — ${link?.name ?? ''}`}>
        <p className="mb-3 text-sm text-ink-muted">{t.admin.resetReady}</p>
        {link && <CopyField value={link.url} copyLabel={t.common.copy} copiedLabel={t.common.copied} />}
      </Modal>
    </>
  );
}
