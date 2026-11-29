import { COMPANY_ROLES, COMPANY_STATUSES, SECTORS, type CompanyRole, type CompanyStatus, type Sector } from '@carbonseed/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Briefcase, CheckCircle2, Eye, KeyRound, Plus } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { useTitle } from '../../components/brand';
import { Alert, Badge, Button, Card, CardHeader, CopyField, EmptyState, Field, Input, LinkButton, Modal, PageHeader, Select, Spinner, Table, Tabs, Td, Th } from '../../components/ui';
import { useI18n } from '../../i18n';
import { api, call } from '../../lib/api';
import { errorText } from '../../lib/errors';
import { fmtDate, fmtDateTime, fmtMonth } from '../../lib/format';
import { statusTone } from './Leads';

export function AdminCompanies() {
  const { t, lang } = useI18n();
  useTitle(t.adminNav.companies);
  const [params, setParams] = useSearchParams();
  const status = (params.get('status') ?? '') as CompanyStatus | '';
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(false);
  const query = { ...(status ? { status } : {}), ...(search.trim() ? { q: search.trim() } : {}) };
  const q = useQuery({ queryKey: ['admin', 'companies', query], queryFn: () => call(api.admin.companies.$get({ query })) });
  return (
    <>
      <PageHeader
        title={t.adminNav.companies}
        sub={t.admin.companiesSub}
        actions={
          <Button onClick={() => setOpen(true)}>
            <Plus className="size-4" /> {t.admin.newCompany}
          </Button>
        }
      />
      <Card className="mb-4 p-3 sm:p-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t.common.status} htmlFor="c-status">
            <Select id="c-status" value={status} onChange={(e) => setParams(e.target.value ? { status: e.target.value } : {})}>
              <option value="">{t.admin.all}</option>
              {COMPANY_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {t.companyStatus[s]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t.common.search} htmlFor="c-q">
            <Input id="c-q" value={search} onChange={(e) => setSearch(e.target.value)} />
          </Field>
        </div>
      </Card>
      <Card>
        {q.isLoading ? (
          <Spinner />
        ) : !q.data?.length ? (
          <EmptyState icon={<Briefcase className="size-8" />} title={t.admin.nothing} />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>{t.admin.company}</Th>
                <Th>{t.common.status}</Th>
                <Th>{t.admin.pilotEndDate}</Th>
                <Th className="text-right">{t.admin.users}</Th>
                <Th className="text-right">{t.admin.reviews}</Th>
                <Th>{t.admin.lastActivity}</Th>
              </tr>
            </thead>
            <tbody data-testid="company-rows">
              {q.data.map((c) => (
                <tr key={c.id}>
                  <Td>
                    <Link to={`/admin/companies/${c.id}`} className="font-medium text-ink hover:underline">
                      {c.name}
                    </Link>
                    <span className="block text-xs text-ink-faint">
                      {c.city} · {t.sectors[c.sector as Sector] ?? c.sector}
                      {c.isDemo && ` · ${t.common.demo}`}
                    </span>
                  </Td>
                  <Td>
                    <Badge tone={statusTone(c.status)}>{t.companyStatus[c.status]}</Badge>
                  </Td>
                  <Td className="whitespace-nowrap">{fmtDate(c.pilotEndDate, lang)}</Td>
                  <Td className="text-right tabular-nums">{c.users}</Td>
                  <Td className="text-right tabular-nums">{c.pendingReviews || '—'}</Td>
                  <Td className="whitespace-nowrap text-ink-faint">{fmtDate(c.lastActivityAt, lang)}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
      {open && <CompanyModal onClose={() => setOpen(false)} />}
    </>
  );
}

function CompanyModal({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [city, setCity] = useState('Kanpur');
  const [sector, setSector] = useState<Sector>('fasteners');
  const [status, setStatus] = useState<CompanyStatus>('lead');
  const m = useMutation({
    mutationFn: () => call(api.admin.companies.$post({ json: { name, city, sector, status, plan: 'pilot' } })),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin'] });
      onClose();
    },
  });
  return (
    <Modal open onClose={onClose} title={t.admin.newCompany}>
      <div className="space-y-3">
        <Field label={t.auth.companyName} htmlFor="nc-name">
          <Input id="nc-name" value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label={t.admin.city} htmlFor="nc-city">
            <Input id="nc-city" value={city} onChange={(e) => setCity(e.target.value)} />
          </Field>
          <Field label={t.admin.sector} htmlFor="nc-sector">
            <Select id="nc-sector" value={sector} onChange={(e) => setSector(e.target.value as Sector)}>
              {SECTORS.map((s) => (
                <option key={s} value={s}>
                  {t.sectors[s]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t.common.status} htmlFor="nc-status">
            <Select id="nc-status" value={status} onChange={(e) => setStatus(e.target.value as CompanyStatus)}>
              {COMPANY_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {t.companyStatus[s]}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        {m.isError && <Alert kind="error">{errorText(t, m.error)}</Alert>}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {t.common.cancel}
          </Button>
          <Button onClick={() => m.mutate()} loading={m.isPending} disabled={name.trim().length < 2}>
            {t.common.create}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

type Tab = 'details' | 'sites' | 'users' | 'data';

export function AdminCompanyDetail() {
  const { t, lang } = useI18n();
  useTitle(t.adminNav.companies);
  const { id = '' } = useParams();
  const qc = useQueryClient();
  const [tab, setTab] = useState<Tab>('details');
  const q = useQuery({ queryKey: ['admin', 'company', id], queryFn: () => call(api.admin.companies[':id'].$get({ param: { id } })) });
  const refresh = () => qc.invalidateQueries({ queryKey: ['admin'] });
  const [form, setForm] = useState<Record<string, string>>({});
  const [approveAs, setApproveAs] = useState<'pilot' | 'active'>('pilot');
  const [inviteRole, setInviteRole] = useState<CompanyRole>('owner');
  const [inviteEmail, setInviteEmail] = useState('');
  const save = useMutation({
    mutationFn: () => {
      const json: Record<string, unknown> = { ...form };
      if (json.pilotEndDate === '') json.pilotEndDate = null;
      return call(api.admin.companies[':id'].$patch({ param: { id }, json }));
    },
    onSuccess: () => {
      setForm({});
      refresh();
    },
  });
  const approve = useMutation({ mutationFn: () => call(api.admin.companies[':id'].approve.$post({ param: { id }, json: { status: approveAs } })), onSuccess: refresh });
  const invite = useMutation({ mutationFn: () => call(api.admin.companies[':id'].invites.$post({ param: { id }, json: { role: inviteRole, ...(inviteEmail ? { email: inviteEmail } : {}) } })), onSuccess: refresh });
  const [resetFor, setResetFor] = useState<{ name: string; url: string } | null>(null);
  const reset = useMutation({
    mutationFn: (u: { id: string; name: string }) => call(api.admin.users[':id']['reset-link'].$post({ param: { id: u.id } })).then((r) => ({ name: u.name, url: r.resetUrl })),
    onSuccess: (r) => setResetFor(r),
  });

  if (q.isLoading) return <Spinner />;
  if (q.isError || !q.data) return <Alert kind="error">{errorText(t, q.error)}</Alert>;
  const c = q.data;
  const val = (k: string, fallback: string | null | undefined) => form[k] ?? fallback ?? '';
  const set = (k: string) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  return (
    <>
      <Link to="/admin/companies" className="mb-4 inline-flex items-center gap-1.5 text-sm text-ink-muted hover:text-ink">
        <ArrowLeft className="size-4" /> {t.adminNav.companies}
      </Link>
      <PageHeader
        title={c.name}
        sub={
          <span className="flex flex-wrap items-center gap-2">
            <Badge tone={statusTone(c.status)}>{t.companyStatus[c.status]}</Badge>
            {c.isDemo && <Badge tone="amber">{t.common.demo}</Badge>}
            <span>
              {c.city} · {t.sectors[c.sector as Sector] ?? c.sector}
            </span>
            {c.lastActivity && (
              <span>
                · {t.admin.lastActivity}: {fmtDateTime(c.lastActivity.createdAt, lang)}
              </span>
            )}
          </span>
        }
        actions={
          <LinkButton to={`/app/c/${c.id}`} variant="secondary" data-testid="view-as">
            <Eye className="size-4" /> {t.admin.viewAs}
          </LinkButton>
        }
      />
      {c.status === 'pending' && (
        <Card className="mb-5 flex flex-wrap items-end gap-3 border-amber/30 bg-amber-soft p-4">
          <Field label={t.admin.approveAs} htmlFor="ap-as" className="w-40">
            <Select id="ap-as" value={approveAs} onChange={(e) => setApproveAs(e.target.value as 'pilot' | 'active')}>
              <option value="pilot">{t.companyStatus.pilot}</option>
              <option value="active">{t.companyStatus.active}</option>
            </Select>
          </Field>
          <Button variant="accent" onClick={() => approve.mutate()} loading={approve.isPending} data-testid="approve-company">
            <CheckCircle2 className="size-4" /> {t.admin.approveCompany}
          </Button>
        </Card>
      )}
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'details', label: t.admin.tabs.details },
          { id: 'sites', label: t.admin.tabs.sites },
          { id: 'users', label: t.admin.tabs.users },
          { id: 'data', label: t.admin.tabs.data },
        ]}
      />

      {tab === 'details' && (
        <Card className="p-4 sm:p-5">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Field label={t.auth.companyName} htmlFor="cd-name">
              <Input id="cd-name" value={val('name', c.name)} onChange={set('name')} />
            </Field>
            <Field label={t.admin.legalName} htmlFor="cd-legal">
              <Input id="cd-legal" value={val('legalName', c.legalName)} onChange={set('legalName')} />
            </Field>
            <Field label={t.admin.gstin} htmlFor="cd-gstin">
              <Input id="cd-gstin" value={val('gstin', c.gstin)} onChange={set('gstin')} />
            </Field>
            <Field label={t.common.status} htmlFor="cd-status">
              <Select id="cd-status" value={val('status', c.status)} onChange={set('status')}>
                {COMPANY_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {t.companyStatus[s]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t.admin.plan} htmlFor="cd-plan">
              <Input id="cd-plan" value={val('plan', c.plan)} onChange={set('plan')} />
            </Field>
            <Field label={t.admin.pilotEndDate} htmlFor="cd-pilot">
              <Input id="cd-pilot" type="date" value={val('pilotEndDate', c.pilotEndDate?.slice(0, 10))} onChange={set('pilotEndDate')} />
            </Field>
            <Field label={t.admin.contactEmail} htmlFor="cd-email">
              <Input id="cd-email" type="email" value={val('contactEmail', c.contactEmail)} onChange={set('contactEmail')} />
            </Field>
            <Field label={t.admin.contactPhone} htmlFor="cd-phone">
              <Input id="cd-phone" value={val('contactPhone', c.contactPhone)} onChange={set('contactPhone')} />
            </Field>
            <Field label={t.admin.city} htmlFor="cd-city">
              <Input id="cd-city" value={val('city', c.city)} onChange={set('city')} />
            </Field>
          </div>
          {save.isError && <Alert kind="error" className="mt-4">{errorText(t, save.error)}</Alert>}
          <div className="mt-4 flex items-center gap-3">
            <Button onClick={() => save.mutate()} loading={save.isPending} disabled={Object.keys(form).length === 0}>
              {t.common.save}
            </Button>
            {c.lead && (
              <Link to={`/admin/leads/${c.lead.id}`} className="text-sm text-ink-muted underline">
                {t.admin.fromLead}: {c.lead.name}
              </Link>
            )}
          </div>
        </Card>
      )}

      {tab === 'sites' && (
        <div className="space-y-5">
          <Card>
            <CardHeader title={t.settings.sites} />
            <Table>
              <thead>
                <tr>
                  <Th>{t.settings.siteName}</Th>
                  <Th>{t.settings.discom}</Th>
                  <Th>{t.settings.consumerNumber}</Th>
                  <Th className="text-right">{t.settings.contractDemand}</Th>
                </tr>
              </thead>
              <tbody>
                {c.sites.map((s) => (
                  <tr key={s.id}>
                    <Td>
                      {s.name}
                      <span className="block text-xs text-ink-faint">{s.address}</span>
                    </Td>
                    <Td>{s.discom ?? '—'}</Td>
                    <Td>{s.consumerNumber ?? '—'}</Td>
                    <Td className="text-right">{s.contractDemandKva ?? '—'}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </Card>
          <Card>
            <CardHeader title={t.settings.products} />
            <Table>
              <thead>
                <tr>
                  <Th>{t.settings.productName}</Th>
                  <Th>{t.settings.cnCode}</Th>
                </tr>
              </thead>
              <tbody>
                {c.products.map((p) => (
                  <tr key={p.id}>
                    <Td>
                      {p.name} {p.isMain && <Badge tone="green">{t.settings.isMain}</Badge>}
                    </Td>
                    <Td className="font-mono text-xs">{p.cnCode}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </Card>
        </div>
      )}

      {tab === 'users' && (
        <div className="space-y-5">
          <Card>
            <CardHeader title={t.admin.users} />
            <Table>
              <thead>
                <tr>
                  <Th>{t.auth.name}</Th>
                  <Th>{t.team.role}</Th>
                  <Th>{t.team.lastLogin}</Th>
                  <Th />
                </tr>
              </thead>
              <tbody>
                {c.memberships.map((m) => (
                  <tr key={m.id}>
                    <Td>
                      {m.user.name}
                      <span className="block text-xs text-ink-faint">{m.user.email}</span>
                    </Td>
                    <Td>
                      <Badge>{t.roles[m.role]}</Badge>
                    </Td>
                    <Td className="whitespace-nowrap text-ink-faint">{m.user.lastLoginAt ? fmtDateTime(m.user.lastLoginAt, lang) : t.team.never}</Td>
                    <Td className="text-right">
                      <Button size="sm" variant="ghost" onClick={() => reset.mutate({ id: m.user.id, name: m.user.name })}>
                        <KeyRound className="size-3.5" /> {t.admin.resetLink}
                      </Button>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </Card>
          <Card>
            <CardHeader title={t.admin.createInvite} />
            <div className="space-y-3 p-4 sm:p-5" data-testid="admin-invite">
              {invite.data ? (
                <>
                  <Alert kind="success">{t.team.linkReady}</Alert>
                  <CopyField value={invite.data.inviteUrl} copyLabel={t.common.copy} copiedLabel={t.common.copied} />
                </>
              ) : (
                <div className="grid gap-3 sm:grid-cols-3 sm:items-end">
                  <Field label={t.team.role} htmlFor="ai-role">
                    <Select id="ai-role" value={inviteRole} onChange={(e) => setInviteRole(e.target.value as CompanyRole)}>
                      {COMPANY_ROLES.filter((r) => r !== 'verifier' && r !== 'energy_auditor').map((r) => (
                        <option key={r} value={r}>
                          {t.roles[r]}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label={t.team.email} htmlFor="ai-email">
                    <Input id="ai-email" type="email" value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} />
                  </Field>
                  <Button onClick={() => invite.mutate()} loading={invite.isPending}>
                    {t.common.create}
                  </Button>
                </div>
              )}
              {invite.isError && <Alert kind="error">{errorText(t, invite.error)}</Alert>}
            </div>
            <Table>
              <thead>
                <tr>
                  <Th>{t.team.role}</Th>
                  <Th>{t.auth.email}</Th>
                  <Th>{t.common.status}</Th>
                  <Th>{t.common.date}</Th>
                </tr>
              </thead>
              <tbody>
                {c.invites.map((inv) => {
                  const status = inv.usedAt ? 'used' : inv.revokedAt ? 'revoked' : new Date(inv.expiresAt) < new Date() ? 'expired' : 'open';
                  return (
                    <tr key={inv.id}>
                      <Td>{t.roles[inv.role]}</Td>
                      <Td>{inv.email ?? '—'}</Td>
                      <Td>
                        <Badge tone={status === 'open' ? 'green' : 'neutral'}>{t.team.status[status]}</Badge>
                      </Td>
                      <Td className="text-ink-faint">{fmtDateTime(inv.createdAt, lang)}</Td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
          </Card>
        </div>
      )}

      {tab === 'data' && (
        <Card className="p-4 sm:p-5">
          <p className="font-display text-3xl font-semibold">{c.completeness.percent}%</p>
          <p className="text-sm text-ink-muted">{t.overview.completenessSub}</p>
          <div className="mt-4 grid grid-cols-3 gap-2 sm:grid-cols-6">
            {c.completeness.months.map((m) => {
              const x = c.completeness.byMonth[m]!;
              const n = Number(x.electricity) + Number(x.fuel) + Number(x.production);
              return (
                <div key={m} className={`rounded-md border p-2 text-center text-xs ${n === 3 ? 'border-accent/30 bg-accent-soft' : n > 0 ? 'border-amber/30 bg-amber-soft' : 'border-line'}`}>
                  <p className="font-medium">{fmtMonth(m, lang)}</p>
                  <p className="mt-1 text-ink-muted">{n}/3</p>
                </div>
              );
            })}
          </div>
          <p className="mt-4 text-sm text-ink-muted">
            {t.admin.documents}: {c._count.documents} · {t.admin.reviews}: {c._count.extractions} · {t.reports.title}: {c._count.reports}
          </p>
        </Card>
      )}

      <Modal open={!!resetFor} onClose={() => setResetFor(null)} title={`${t.admin.resetLink} — ${resetFor?.name ?? ''}`}>
        <p className="mb-3 text-sm text-ink-muted">{t.admin.resetReady}</p>
        {resetFor && <CopyField value={resetFor.url} copyLabel={t.common.copy} copiedLabel={t.common.copied} />}
      </Modal>
    </>
  );
}
