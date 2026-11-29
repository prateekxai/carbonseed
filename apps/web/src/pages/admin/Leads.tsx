import { LEAD_STATUSES, type LeadStatus, type Sector } from '@carbonseed/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Inbox } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { useTitle } from '../../components/brand';
import { Alert, Badge, Button, Card, CardHeader, CopyField, EmptyState, Field, Input, LinkButton, PageHeader, Select, Spinner, Stat, Table, Td, Textarea, Th } from '../../components/ui';
import { useI18n } from '../../i18n';
import { api, call } from '../../lib/api';
import { errorText } from '../../lib/errors';
import { fmtDate, fmtDateTime } from '../../lib/format';

const STATUS_TONE: Record<string, 'neutral' | 'green' | 'amber' | 'red' | 'steel' | 'dark'> = {
  pending: 'amber',
  lead: 'steel',
  pilot: 'green',
  active: 'dark',
  paused: 'neutral',
  rejected: 'red',
  new: 'amber',
  contacted: 'steel',
  qualified: 'green',
  converted: 'dark',
  closed: 'neutral',
};
export const statusTone = (s: string) => STATUS_TONE[s] ?? 'neutral';

export function AdminOverview() {
  const { t, lang } = useI18n();
  useTitle(t.adminNav.overview);
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin', 'overview'], queryFn: () => call(api.admin.overview.$get()) });
  const approve = useMutation({
    mutationFn: (id: string) => call(api.admin.companies[':id'].approve.$post({ param: { id }, json: { status: 'pilot' } })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin'] }),
  });
  if (q.isLoading) return <Spinner />;
  if (q.isError || !q.data) return <Alert kind="error">{errorText(t, q.error)}</Alert>;
  const d = q.data;
  return (
    <>
      <PageHeader title={t.adminNav.overview} sub={t.admin.overviewSub} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="admin-stats">
        <Link to="/admin/reviews">
          <Stat label={t.admin.pendingReviews} value={d.pendingReviews} tone={d.pendingReviews ? 'amber' : undefined} />
        </Link>
        <Link to="/admin/leads">
          <Stat label={t.admin.newLeads} value={d.newLeads} />
        </Link>
        <Link to="/admin/jobs">
          <Stat label={t.admin.failedJobs} value={d.failedJobs} tone={d.failedJobs ? 'amber' : undefined} />
        </Link>
        <Stat label={t.admin.pendingSignups} value={d.companies.pending ?? 0} />
      </div>
      <Card className="mt-5">
        <CardHeader title={t.admin.companiesByStatus} />
        <div className="grid grid-cols-2 gap-px bg-line sm:grid-cols-4">
          {(['lead', 'pilot', 'active', 'paused'] as const).map((s) => (
            <Link key={s} to={`/admin/companies?status=${s}`} className="bg-surface-elevated p-4 hover:bg-surface">
              <p className="label-mono">{t.companyStatus[s]}</p>
              <p className="mt-1 font-display text-2xl font-semibold">{d.companies[s] ?? 0}</p>
            </Link>
          ))}
        </div>
      </Card>
      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader title={t.admin.pendingSignups} />
          {d.pendingSignups.length === 0 ? (
            <p className="p-4 text-sm text-ink-muted">{t.admin.nothing}</p>
          ) : (
            <ul className="divide-y divide-line-muted" data-testid="pending-signups">
              {d.pendingSignups.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                  <div className="min-w-0">
                    <Link to={`/admin/companies/${c.id}`} className="font-medium text-ink hover:underline">
                      {c.name}
                    </Link>
                    <p className="text-xs text-ink-faint">
                      {c.city} · {t.sectors[c.sector as Sector] ?? c.sector} · {c.contactEmail} · {fmtDate(c.createdAt, lang)}
                    </p>
                  </div>
                  <Button size="sm" variant="accent" onClick={() => approve.mutate(c.id)} loading={approve.isPending && approve.variables === c.id} data-testid={`approve-${c.name}`}>
                    {t.admin.approve}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card>
          <CardHeader title={t.admin.reminders} />
          {d.reminders.length === 0 ? (
            <p className="p-4 text-sm text-ink-muted">{t.admin.nothing}</p>
          ) : (
            <ul className="divide-y divide-line-muted">
              {d.reminders.map((r) => (
                <li key={r.id} className="px-4 py-3 text-sm">
                  <Link to={`/admin/companies/${r.company.id}`} className="font-medium hover:underline">
                    {r.company.name}
                  </Link>
                  <p className="text-ink-muted">{r.message}</p>
                  <p className="text-xs text-ink-faint">{fmtDate(r.dueDate, lang)}</p>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}

export function AdminLeads() {
  const { t, lang } = useI18n();
  useTitle(t.adminNav.leads);
  const [status, setStatus] = useState<LeadStatus | ''>('');
  const q = useQuery({ queryKey: ['admin', 'leads', status], queryFn: () => call(api.admin.leads.$get({ query: status ? { status } : {} })) });
  return (
    <>
      <PageHeader
        title={t.adminNav.leads}
        sub={t.admin.leadsSub}
        actions={
          <Select value={status} onChange={(e) => setStatus(e.target.value as LeadStatus | '')} aria-label={t.common.status} className="w-40">
            <option value="">{t.admin.all}</option>
            {LEAD_STATUSES.map((s) => (
              <option key={s} value={s}>
                {t.admin.leadStatus[s]}
              </option>
            ))}
          </Select>
        }
      />
      <Card>
        {q.isLoading ? (
          <Spinner />
        ) : !q.data?.length ? (
          <EmptyState icon={<Inbox className="size-8" />} title={t.admin.nothing} />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>{t.admin.company}</Th>
                <Th>{t.admin.contact}</Th>
                <Th>{t.admin.needs}</Th>
                <Th>{t.common.status}</Th>
                <Th>{t.admin.received}</Th>
              </tr>
            </thead>
            <tbody data-testid="lead-rows">
              {q.data.map((l) => (
                <tr key={l.id}>
                  <Td>
                    <Link to={`/admin/leads/${l.id}`} className="font-medium text-ink hover:underline">
                      {l.company}
                    </Link>
                    <span className="block text-xs text-ink-faint">
                      {l.city} · {t.sectors[l.sector as Sector] ?? l.sector}
                    </span>
                  </Td>
                  <Td>
                    {l.name}
                    <span className="block text-xs text-ink-faint">
                      {l.phone} · {l.email}
                    </span>
                  </Td>
                  <Td className="text-xs">{l.needs.map((n) => t.needs[n as keyof typeof t.needs] ?? n).join(', ')}</Td>
                  <Td>
                    <Badge tone={statusTone(l.status)}>{t.admin.leadStatus[l.status]}</Badge>
                  </Td>
                  <Td className="whitespace-nowrap text-ink-faint">{fmtDate(l.createdAt, lang)}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}

export function AdminLeadDetail() {
  const { t, lang } = useI18n();
  useTitle(t.adminNav.leads);
  const { leadId = '' } = useParams();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin', 'lead', leadId], queryFn: () => call(api.admin.leads[':id'].$get({ param: { id: leadId } })) });
  const [note, setNote] = useState('');
  const [convStatus, setConvStatus] = useState<'lead' | 'pilot' | 'active'>('pilot');
  const [pilotEnd, setPilotEnd] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const refresh = () => qc.invalidateQueries({ queryKey: ['admin'] });
  const setStatus = useMutation({ mutationFn: (status: LeadStatus) => call(api.admin.leads[':id'].$patch({ param: { id: leadId }, json: { status } })), onSuccess: refresh });
  const addNote = useMutation({
    mutationFn: () => call(api.admin.leads[':id'].notes.$post({ param: { id: leadId }, json: { body: note } })),
    onSuccess: () => {
      setNote('');
      refresh();
    },
  });
  const convert = useMutation({
    mutationFn: () => call(api.admin.leads[':id'].convert.$post({ param: { id: leadId }, json: { status: convStatus, ...(pilotEnd ? { pilotEndDate: pilotEnd } : {}), ...(ownerEmail ? { ownerEmail } : {}) } })),
    onSuccess: refresh,
  });
  if (q.isLoading) return <Spinner />;
  if (q.isError || !q.data) return <Alert kind="error">{errorText(t, q.error)}</Alert>;
  const l = q.data;
  return (
    <>
      <Link to="/admin/leads" className="mb-4 inline-flex items-center gap-1.5 text-sm text-ink-muted hover:text-ink">
        <ArrowLeft className="size-4" /> {t.adminNav.leads}
      </Link>
      <PageHeader title={l.company} sub={`${l.city} · ${t.sectors[l.sector as Sector] ?? l.sector} · ${fmtDateTime(l.createdAt, lang)}`} actions={<Badge tone={statusTone(l.status)}>{t.admin.leadStatus[l.status]}</Badge>} />
      <div className="grid gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title={t.admin.contact} />
          <dl className="grid gap-x-6 gap-y-3 p-4 text-sm sm:grid-cols-2 sm:p-5">
            <div>
              <dt className="text-ink-faint">{t.pilot.name}</dt>
              <dd className="text-ink">{l.name}</dd>
            </div>
            <div>
              <dt className="text-ink-faint">{t.pilot.phone}</dt>
              <dd className="text-ink">
                {l.phone} {l.whatsappOptIn && <Badge tone="green">{t.admin.whatsapp}</Badge>}
              </dd>
            </div>
            <div>
              <dt className="text-ink-faint">{t.pilot.email}</dt>
              <dd className="text-ink">{l.email}</dd>
            </div>
            <div>
              <dt className="text-ink-faint">{t.admin.needs}</dt>
              <dd className="text-ink">{l.needs.map((n) => t.needs[n as keyof typeof t.needs] ?? n).join(', ')}</dd>
            </div>
            {l.message && (
              <div className="sm:col-span-2">
                <dt className="text-ink-faint">{t.admin.message}</dt>
                <dd className="whitespace-pre-wrap text-ink">{l.message}</dd>
              </div>
            )}
          </dl>
          <div className="flex flex-wrap gap-2 border-t border-line px-4 py-3 sm:px-5">
            {LEAD_STATUSES.filter((s) => s !== 'converted' && s !== l.status).map((s) => (
              <Button key={s} size="sm" variant="secondary" onClick={() => setStatus.mutate(s)} loading={setStatus.isPending && setStatus.variables === s}>
                {t.admin.leadStatus[s]}
              </Button>
            ))}
          </div>
        </Card>
        <Card>
          <CardHeader title={t.admin.convert} />
          <div className="space-y-3 p-4 sm:p-5" data-testid="convert-lead">
            {convert.data ? (
              <>
                <Alert kind="success">{t.admin.converted}</Alert>
                <CopyField value={convert.data.inviteUrl} copyLabel={t.common.copy} copiedLabel={t.common.copied} />
                <LinkButton to={`/admin/companies/${convert.data.companyId}`} variant="secondary" size="sm">
                  {t.admin.openCompany}
                </LinkButton>
              </>
            ) : l.convertedCompany ? (
              <LinkButton to={`/admin/companies/${l.convertedCompany.id}`} variant="secondary" className="h-auto w-full justify-start py-2 text-left whitespace-normal">
                {t.admin.openCompany}: {l.convertedCompany.name}
              </LinkButton>
            ) : (
              <>
                <Field label={t.admin.convertStatus} htmlFor="cv-status">
                  <Select id="cv-status" value={convStatus} onChange={(e) => setConvStatus(e.target.value as 'lead' | 'pilot' | 'active')}>
                    {(['lead', 'pilot', 'active'] as const).map((s) => (
                      <option key={s} value={s}>
                        {t.companyStatus[s]}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label={t.admin.pilotEnd} htmlFor="cv-end">
                  <Input id="cv-end" type="date" value={pilotEnd} onChange={(e) => setPilotEnd(e.target.value)} />
                </Field>
                <Field label={t.admin.ownerEmail} htmlFor="cv-email">
                  <Input id="cv-email" type="email" placeholder={l.email} value={ownerEmail} onChange={(e) => setOwnerEmail(e.target.value)} />
                </Field>
                {convert.isError && <Alert kind="error">{errorText(t, convert.error)}</Alert>}
                <Button onClick={() => convert.mutate()} loading={convert.isPending} className="w-full" data-testid="convert">
                  {t.admin.convert}
                </Button>
              </>
            )}
          </div>
        </Card>
      </div>
      <Card className="mt-5">
        <CardHeader title={t.admin.notes} />
        <div className="space-y-3 p-4 sm:p-5">
          <Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} aria-label={t.admin.addNote} />
          <Button size="sm" onClick={() => addNote.mutate()} disabled={!note.trim()} loading={addNote.isPending}>
            {t.admin.addNote}
          </Button>
          <ul className="space-y-2">
            {l.notes.map((n) => (
              <li key={n.id} className="rounded-md border border-line p-3 text-sm">
                <p className="whitespace-pre-wrap text-ink">{n.body}</p>
                <p className="mt-1 text-xs text-ink-faint">
                  {n.authorName} · {fmtDateTime(n.createdAt, lang)}
                </p>
              </li>
            ))}
          </ul>
        </div>
      </Card>
    </>
  );
}
