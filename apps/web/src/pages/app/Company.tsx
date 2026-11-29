import { zodResolver } from '@hookform/resolvers/zod';
import { GUEST_ROLES, invitableRoles, passwordChangeSchema, productSchema, siteSchema, type CompanyRole } from '@carbonseed/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { useTitle } from '../../components/brand';
import { Alert, Badge, Button, Card, CardHeader, CopyField, Field, Input, Modal, PageHeader, Select, Spinner, Table, Td, Th } from '../../components/ui';
import { useI18n } from '../../i18n';
import { api, call } from '../../lib/api';
import { useCompany } from '../../lib/company';
import { errorText, fieldError } from '../../lib/errors';
import { fmtDate, fmtDateTime } from '../../lib/format';

export function TeamPage() {
  const { t, lang } = useI18n();
  useTitle(t.team.title);
  const { companyId, company, can } = useCompany();
  const qc = useQueryClient();
  const manage = can('team.manage');
  const members = useQuery({ queryKey: ['members', companyId], queryFn: () => call(api.c[':companyId'].members.$get({ param: { companyId } })) });
  const invites = useQuery({ queryKey: ['invites', companyId], queryFn: () => call(api.c[':companyId'].invites.$get({ param: { companyId } })), enabled: manage });
  const [open, setOpen] = useState(false);
  const remove = useMutation({
    mutationFn: (id: string) => call(api.c[':companyId'].members[':id'].$delete({ param: { companyId, id } })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['members', companyId] }),
  });
  const revoke = useMutation({
    mutationFn: (id: string) => call(api.c[':companyId'].invites[':id'].revoke.$post({ param: { companyId, id } })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['invites', companyId] }),
  });

  return (
    <>
      <PageHeader
        title={t.team.title}
        sub={t.team.sub}
        actions={
          manage && (
            <Button onClick={() => setOpen(true)} data-testid="create-invite">
              <Plus className="size-4" /> {t.team.invite}
            </Button>
          )
        }
      />
      {!manage && <Alert kind="info" className="mb-4">{t.team.cannotManage}</Alert>}
      {remove.isError && <Alert kind="error" className="mb-4">{errorText(t, remove.error)}</Alert>}
      <Card>
        <CardHeader title={t.team.members} />
        {members.isLoading ? (
          <Spinner />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>{t.auth.name}</Th>
                <Th>{t.team.role}</Th>
                <Th>{t.team.scope}</Th>
                <Th>{t.team.lastLogin}</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {members.data?.map((m) => (
                <tr key={m.id}>
                  <Td>
                    <span className="font-medium text-ink">{m.user.name}</span>
                    <span className="block text-xs text-ink-faint">{m.user.email}</span>
                  </Td>
                  <Td>
                    <Badge tone={m.role === 'owner' ? 'dark' : 'neutral'}>{t.roles[m.role]}</Badge>
                  </Td>
                  <Td className="text-xs text-ink-muted">
                    {m.siteName ? `${m.siteName} · ${fmtDate(m.periodStart, lang)} – ${fmtDate(m.periodEnd, lang)}` : '—'}
                    {m.expiresAt && <span className="block">{t.team.until}: {fmtDate(m.expiresAt, lang)}</span>}
                  </Td>
                  <Td className="whitespace-nowrap text-ink-faint">{m.user.lastLoginAt ? fmtDateTime(m.user.lastLoginAt, lang) : t.team.never}</Td>
                  <Td className="text-right">
                    {manage && m.role !== 'owner' && (
                      <button
                        type="button"
                        className="rounded p-1.5 text-ink-faint hover:bg-surface-muted hover:text-danger"
                        title={t.team.remove}
                        onClick={() => window.confirm(t.team.confirmRemove) && remove.mutate(m.id)}
                      >
                        <Trash2 className="size-4" />
                      </button>
                    )}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      {manage && (
        <Card className="mt-5">
          <CardHeader title={t.team.invites} />
          {invites.isLoading ? (
            <Spinner />
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>{t.team.role}</Th>
                  <Th>{t.auth.email}</Th>
                  <Th>{t.common.status}</Th>
                  <Th>{t.common.date}</Th>
                  <Th />
                </tr>
              </thead>
              <tbody>
                {invites.data?.map((inv) => {
                  const status = inv.usedAt ? 'used' : inv.revokedAt ? 'revoked' : new Date(inv.expiresAt) < new Date() ? 'expired' : 'open';
                  return (
                    <tr key={inv.id}>
                      <Td>{t.roles[inv.role]}</Td>
                      <Td className="text-ink-muted">{inv.email ?? '—'}</Td>
                      <Td>
                        <Badge tone={status === 'open' ? 'green' : 'neutral'}>{t.team.status[status]}</Badge>
                      </Td>
                      <Td className="whitespace-nowrap text-ink-faint">{fmtDateTime(inv.createdAt, lang)}</Td>
                      <Td className="text-right">
                        {status === 'open' && (
                          <Button size="sm" variant="ghost" onClick={() => revoke.mutate(inv.id)}>
                            {t.team.revoke}
                          </Button>
                        )}
                      </Td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
          )}
        </Card>
      )}
      {open && company.access.role && (
        <InviteModal
          roles={invitableRoles(company.access.role)}
          sites={company.sites}
          onClose={() => {
            setOpen(false);
            qc.invalidateQueries({ queryKey: ['invites', companyId] });
          }}
        />
      )}
    </>
  );
}

function InviteModal({ roles, sites, onClose }: { roles: CompanyRole[]; sites: { id: string; name: string }[]; onClose: () => void }) {
  const { t } = useI18n();
  const { companyId } = useCompany();
  const [role, setRole] = useState<CompanyRole>(roles[0] ?? 'viewer');
  const [email, setEmail] = useState('');
  const [siteId, setSiteId] = useState(sites[0]?.id ?? '');
  const [periodStart, setPs] = useState('');
  const [periodEnd, setPe] = useState('');
  const [accessDays, setDays] = useState('30');
  const guest = (GUEST_ROLES as readonly string[]).includes(role);
  const m = useMutation({
    mutationFn: () =>
      call(
        api.c[':companyId'].invites.$post({
          param: { companyId },
          json: { role, ...(email ? { email } : {}), ...(guest ? { siteId, periodStart, periodEnd, accessDays: Number(accessDays) } : {}) },
        }),
      ),
  });
  return (
    <Modal open onClose={onClose} title={t.team.invite}>
      {m.data ? (
        <div className="space-y-3" data-testid="invite-link">
          <Alert kind="success">{t.team.linkReady}</Alert>
          <CopyField value={m.data.inviteUrl} copyLabel={t.common.copy} copiedLabel={t.common.copied} />
          <div className="flex justify-end">
            <Button onClick={onClose}>{t.common.close}</Button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <Field label={t.team.role} htmlFor="i-role">
            <Select id="i-role" value={role} onChange={(e) => setRole(e.target.value as CompanyRole)}>
              {roles.map((r) => (
                <option key={r} value={r}>
                  {t.roles[r]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t.team.email} htmlFor="i-email" hint={t.team.emailHint}>
            <Input id="i-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          {guest && (
            <>
              <Alert kind="info">{t.team.guestTitle}</Alert>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={t.team.site} htmlFor="i-site">
                  <Select id="i-site" value={siteId} onChange={(e) => setSiteId(e.target.value)}>
                    {sites.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label={t.team.accessDays} htmlFor="i-days">
                  <Input id="i-days" type="number" min={1} max={90} value={accessDays} onChange={(e) => setDays(e.target.value)} />
                </Field>
                <Field label={t.team.periodStart} htmlFor="i-ps">
                  <Input id="i-ps" type="date" value={periodStart} onChange={(e) => setPs(e.target.value)} />
                </Field>
                <Field label={t.team.periodEnd} htmlFor="i-pe">
                  <Input id="i-pe" type="date" value={periodEnd} onChange={(e) => setPe(e.target.value)} />
                </Field>
              </div>
            </>
          )}
          {m.isError && <Alert kind="error">{errorText(t, m.error)}</Alert>}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>
              {t.common.cancel}
            </Button>
            <Button loading={m.isPending} onClick={() => m.mutate()} disabled={guest && (!siteId || !periodStart || !periodEnd)}>
              {t.common.create}
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}

export function SettingsPage() {
  const { t } = useI18n();
  useTitle(t.settings.title);
  const { companyId, company, can } = useCompany();
  const qc = useQueryClient();
  const writable = can('company.settings.write');
  const refresh = () => qc.invalidateQueries({ queryKey: ['company', companyId] });
  const [siteOpen, setSiteOpen] = useState(false);
  const [productOpen, setProductOpen] = useState(false);
  const [settings, setSettings] = useState(company.settings);
  const saveSettings = useMutation({
    mutationFn: () =>
      call(
        api.c[':companyId'].settings.$patch({
          param: { companyId },
          json: { ...settings, pfThreshold: Number(settings.pfThreshold), demandUtilisationLow: Number(settings.demandUtilisationLow), priceChangeThreshold: Number(settings.priceChangeThreshold) },
        }),
      ),
    onSuccess: refresh,
  });

  return (
    <>
      <PageHeader title={t.settings.title} sub={t.settings.sub} />
      {!writable && <Alert kind="info" className="mb-4">{t.settings.readOnly}</Alert>}

      <Card>
        <CardHeader
          title={t.settings.sites}
          action={writable && <Button size="sm" variant="secondary" onClick={() => setSiteOpen(true)}><Plus className="size-4" /> {t.settings.addSite}</Button>}
        />
        <Table>
          <thead>
            <tr>
              <Th>{t.settings.siteName}</Th>
              <Th>{t.settings.discom}</Th>
              <Th>{t.settings.consumerNumber}</Th>
              <Th>{t.settings.tariffCategory}</Th>
              <Th className="text-right">{t.settings.contractDemand}</Th>
            </tr>
          </thead>
          <tbody>
            {company.sites.map((s) => (
              <tr key={s.id}>
                <Td>
                  <span className="font-medium text-ink">{s.name}</span>
                  <span className="block text-xs text-ink-faint">{s.address}</span>
                </Td>
                <Td>{s.discom ?? '—'}</Td>
                <Td>{s.consumerNumber ?? '—'}</Td>
                <Td>{s.tariffCategory ?? '—'}</Td>
                <Td className="text-right tabular-nums">{s.contractDemandKva ?? '—'}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>

      <Card className="mt-5">
        <CardHeader
          title={t.settings.products}
          action={writable && <Button size="sm" variant="secondary" onClick={() => setProductOpen(true)} data-testid="add-product"><Plus className="size-4" /> {t.settings.addProduct}</Button>}
        />
        <Table>
          <thead>
            <tr>
              <Th>{t.settings.productName}</Th>
              <Th>{t.settings.cnCode}</Th>
              <Th>{t.settings.hsnCode}</Th>
              <Th />
            </tr>
          </thead>
          <tbody>
            {company.products.map((p) => (
              <tr key={p.id}>
                <Td className="font-medium text-ink">{p.name}</Td>
                <Td className="font-mono text-xs">{p.cnCode}</Td>
                <Td className="font-mono text-xs">{p.hsnCode ?? '—'}</Td>
                <Td>{p.isMain && <Badge tone="green">{t.settings.isMain}</Badge>}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>

      <Card className="mt-5">
        <CardHeader title={t.settings.thresholds} />
        <div className="grid gap-4 p-4 sm:grid-cols-2 sm:p-5 lg:grid-cols-4">
          <Field label={t.settings.tariffName} htmlFor="s-tariff">
            <Input id="s-tariff" disabled={!writable} value={settings.tariffName ?? ''} onChange={(e) => setSettings({ ...settings, tariffName: e.target.value || undefined })} />
          </Field>
          <Field label={t.settings.pfThreshold} htmlFor="s-pf">
            <Input id="s-pf" type="number" step="0.01" min={0.5} max={1} disabled={!writable} value={settings.pfThreshold} onChange={(e) => setSettings({ ...settings, pfThreshold: e.target.value as unknown as number })} />
          </Field>
          <Field label={t.settings.demandLow} htmlFor="s-dl" hint={t.settings.fractionHint}>
            <Input id="s-dl" type="number" step="0.05" min={0.1} max={1} disabled={!writable} value={settings.demandUtilisationLow} onChange={(e) => setSettings({ ...settings, demandUtilisationLow: e.target.value as unknown as number })} />
          </Field>
          <Field label={t.settings.priceChange} htmlFor="s-pc" hint={t.settings.fractionHint}>
            <Input id="s-pc" type="number" step="0.01" min={0.01} max={1} disabled={!writable} value={settings.priceChangeThreshold} onChange={(e) => setSettings({ ...settings, priceChangeThreshold: e.target.value as unknown as number })} />
          </Field>
        </div>
        {writable && (
          <div className="flex items-center gap-3 border-t border-line px-4 py-3 sm:px-5">
            <Button onClick={() => saveSettings.mutate()} loading={saveSettings.isPending}>
              {t.common.save}
            </Button>
            {saveSettings.isSuccess && <span className="text-sm text-accent-strong">{t.settings.saved}</span>}
            {saveSettings.isError && <span className="text-sm text-danger">{errorText(t, saveSettings.error)}</span>}
          </div>
        )}
      </Card>

      <PasswordCard />
      {siteOpen && <SiteModal onClose={() => setSiteOpen(false)} onDone={() => { setSiteOpen(false); refresh(); }} />}
      {productOpen && <ProductModal onClose={() => setProductOpen(false)} onDone={() => { setProductOpen(false); refresh(); }} />}
    </>
  );
}

function SiteModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { t } = useI18n();
  const { companyId } = useCompany();
  const form = useForm<z.input<typeof siteSchema>>({ resolver: zodResolver(siteSchema) });
  const m = useMutation({ mutationFn: (v: z.input<typeof siteSchema>) => call(api.c[':companyId'].sites.$post({ param: { companyId }, json: siteSchema.parse(v) })), onSuccess: onDone });
  return (
    <Modal open onClose={onClose} title={t.settings.addSite}>
      <form className="space-y-3" onSubmit={form.handleSubmit((v) => m.mutate(v))} noValidate>
        <Field label={t.settings.siteName} htmlFor="st-name" error={fieldError(t, form.formState.errors.name?.message)}>
          <Input id="st-name" {...form.register('name')} />
        </Field>
        <Field label={t.settings.address} htmlFor="st-addr">
          <Input id="st-addr" {...form.register('address')} />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t.settings.city} htmlFor="st-city">
            <Input id="st-city" {...form.register('city')} />
          </Field>
          <Field label={t.settings.discom} htmlFor="st-discom">
            <Input id="st-discom" placeholder="UPPCL / KESCo / MVVNL" {...form.register('discom')} />
          </Field>
          <Field label={t.settings.consumerNumber} htmlFor="st-cn">
            <Input id="st-cn" {...form.register('consumerNumber')} />
          </Field>
          <Field label={t.settings.tariffCategory} htmlFor="st-tc">
            <Input id="st-tc" {...form.register('tariffCategory')} />
          </Field>
          <Field label={t.settings.contractDemand} htmlFor="st-cd">
            <Input id="st-cd" type="number" step="any" {...form.register('contractDemandKva', { setValueAs: (v) => (v === '' ? null : Number(v)) })} />
          </Field>
        </div>
        {m.isError && <Alert kind="error">{errorText(t, m.error)}</Alert>}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {t.common.cancel}
          </Button>
          <Button type="submit" loading={m.isPending}>
            {t.common.save}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function ProductModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { t } = useI18n();
  const { companyId } = useCompany();
  const form = useForm<z.input<typeof productSchema>>({ resolver: zodResolver(productSchema), defaultValues: { isMain: false } });
  const m = useMutation({ mutationFn: (v: z.input<typeof productSchema>) => call(api.c[':companyId'].products.$post({ param: { companyId }, json: productSchema.parse(v) })), onSuccess: onDone });
  return (
    <Modal open onClose={onClose} title={t.settings.addProduct}>
      <form className="space-y-3" onSubmit={form.handleSubmit((v) => m.mutate(v))} noValidate data-testid="product-form">
        <Field label={t.settings.productName} htmlFor="pr-name" error={fieldError(t, form.formState.errors.name?.message)}>
          <Input id="pr-name" {...form.register('name')} />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t.settings.cnCode} htmlFor="pr-cn" hint={t.settings.cnHint} error={fieldError(t, form.formState.errors.cnCode?.message)}>
            <Input id="pr-cn" inputMode="numeric" {...form.register('cnCode')} />
          </Field>
          <Field label={t.settings.hsnCode} htmlFor="pr-hsn">
            <Input id="pr-hsn" inputMode="numeric" {...form.register('hsnCode')} />
          </Field>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="size-4" {...form.register('isMain')} /> {t.settings.isMain}
        </label>
        {m.isError && <Alert kind="error">{errorText(t, m.error)}</Alert>}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {t.common.cancel}
          </Button>
          <Button type="submit" loading={m.isPending}>
            {t.common.save}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function PasswordCard() {
  const { t } = useI18n();
  const form = useForm<z.input<typeof passwordChangeSchema>>({ resolver: zodResolver(passwordChangeSchema) });
  const m = useMutation({ mutationFn: (v: z.input<typeof passwordChangeSchema>) => call(api.auth.password.$post({ json: v })), onSuccess: () => form.reset() });
  return (
    <Card className="mt-5">
      <CardHeader title={t.settings.password} />
      <form className="grid gap-4 p-4 sm:grid-cols-3 sm:items-end sm:p-5" onSubmit={form.handleSubmit((v) => m.mutate(v))} noValidate>
        <Field label={t.settings.currentPassword} htmlFor="pw-cur">
          <Input id="pw-cur" type="password" autoComplete="current-password" {...form.register('currentPassword')} />
        </Field>
        <Field label={t.settings.newPassword} htmlFor="pw-new" hint={t.auth.passwordHint} error={fieldError(t, form.formState.errors.newPassword?.message)}>
          <Input id="pw-new" type="password" autoComplete="new-password" {...form.register('newPassword')} />
        </Field>
        <div>
          <Button type="submit" variant="secondary" loading={m.isPending}>
            {t.common.save}
          </Button>
        </div>
        {m.isSuccess && <Alert kind="success" className="sm:col-span-3">{t.settings.passwordChanged}</Alert>}
        {m.isError && <Alert kind="error" className="sm:col-span-3">{errorText(t, m.error)}</Alert>}
      </form>
    </Card>
  );
}
