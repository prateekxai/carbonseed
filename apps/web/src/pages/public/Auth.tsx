import { zodResolver } from '@hookform/resolvers/zod';
import { SECTORS, loginSchema, resetPasswordSchema, signupSchema, type CompanyRole } from '@carbonseed/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import type { z } from 'zod';
import { useTitle } from '../../components/brand';
import { Alert, Button, Field, Input, LinkButton, Select, Spinner } from '../../components/ui';
import { useI18n } from '../../i18n';
import { api, call } from '../../lib/api';
import { errorText, fieldError } from '../../lib/errors';
import { fmtDate } from '../../lib/format';
import { SESSION_KEY } from '../../lib/session';

function AuthCard({ title, sub, children, footer }: { title: string; sub?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  return (
    <section className="grid-pattern flex min-h-[calc(100vh-4rem)] items-start justify-center px-4 py-10 sm:items-center sm:py-16">
      <div className="w-full max-w-md">
        <div className="card p-6 sm:p-8">
          <h1 className="font-display text-2xl font-semibold tracking-tight">{title}</h1>
          {sub && <p className="mt-1.5 text-sm text-ink-muted">{sub}</p>}
          <div className="mt-6">{children}</div>
        </div>
        {footer && <p className="mt-4 text-center text-sm text-ink-muted">{footer}</p>}
      </div>
    </section>
  );
}

/** Where to go after login: ?next=, else admin for platform users, else the first company. */
function landingPath(
  data: { user: { platformRole: string | null } | null; memberships: { companyId: string }[] },
  next: string | null,
): string {
  if (next && next.startsWith('/') && !next.startsWith('//')) return next;
  if (data.user?.platformRole) return '/admin';
  if (data.memberships[0]) return `/app/c/${data.memberships[0].companyId}`;
  return '/app';
}

export function Login() {
  const { t } = useI18n();
  useTitle(t.auth.loginTitle);
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [params] = useSearchParams();
  const [error, setError] = useState<string | null>(null);
  const form = useForm<z.input<typeof loginSchema>>({ resolver: zodResolver(loginSchema) });
  const { errors, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async (values) => {
    setError(null);
    try {
      const data = await call(api.auth.login.$post({ json: loginSchema.parse(values) }));
      await qc.invalidateQueries({ queryKey: SESSION_KEY });
      navigate(landingPath(data, params.get('next')), { replace: true });
    } catch (err) {
      setError(errorText(t, err));
    }
  });

  return (
    <AuthCard
      title={t.auth.loginTitle}
      sub={t.auth.loginSub}
      footer={
        <>
          {t.auth.noAccount}{' '}
          <Link to="/signup" className="font-medium text-ink underline">
            {t.auth.signupLink}
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} noValidate className="space-y-4" data-testid="login-form">
        <Field label={t.auth.email} htmlFor="l-email" error={fieldError(t, errors.email?.message)}>
          <Input id="l-email" type="email" autoComplete="email" {...form.register('email')} />
        </Field>
        <Field label={t.auth.password} htmlFor="l-password" error={fieldError(t, errors.password?.message)}>
          <Input id="l-password" type="password" autoComplete="current-password" {...form.register('password')} />
        </Field>
        {error && <Alert kind="error">{error}</Alert>}
        <Button type="submit" className="w-full" loading={isSubmitting}>
          {isSubmitting ? t.auth.loggingIn : t.auth.login}
        </Button>
        <p className="text-xs text-ink-faint">{t.auth.forgot}</p>
      </form>
    </AuthCard>
  );
}

export function Signup() {
  const { t } = useI18n();
  useTitle(t.auth.signupTitle);
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const form = useForm<z.input<typeof signupSchema>>({ resolver: zodResolver(signupSchema), defaultValues: { sector: undefined } });
  const { errors, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async (values) => {
    setError(null);
    try {
      const data = await call(api.auth.signup.$post({ json: signupSchema.parse(values) }));
      await qc.invalidateQueries({ queryKey: SESSION_KEY });
      navigate(`/app/c/${data.company.id}`, { replace: true });
    } catch (err) {
      setError(errorText(t, err));
    }
  });

  return (
    <AuthCard
      title={t.auth.signupTitle}
      sub={t.auth.signupSub}
      footer={
        <>
          {t.auth.haveAccount}{' '}
          <Link to="/login" className="font-medium text-ink underline">
            {t.auth.loginLink}
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} noValidate className="space-y-4" data-testid="signup-form">
        <Field label={t.auth.name} htmlFor="s-name" error={fieldError(t, errors.name?.message)}>
          <Input id="s-name" autoComplete="name" {...form.register('name')} />
        </Field>
        <Field label={t.auth.email} htmlFor="s-email" error={fieldError(t, errors.email?.message)}>
          <Input id="s-email" type="email" autoComplete="email" {...form.register('email')} />
        </Field>
        <Field label={t.auth.password} htmlFor="s-password" hint={t.auth.passwordHint} error={fieldError(t, errors.password?.message)}>
          <Input id="s-password" type="password" autoComplete="new-password" {...form.register('password')} />
        </Field>
        <Field label={t.auth.companyName} htmlFor="s-company" error={fieldError(t, errors.companyName?.message)}>
          <Input id="s-company" autoComplete="organization" {...form.register('companyName')} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t.auth.city} htmlFor="s-city" error={fieldError(t, errors.city?.message)}>
            <Input id="s-city" autoComplete="address-level2" {...form.register('city')} />
          </Field>
          <Field label={t.auth.sector} htmlFor="s-sector" error={errors.sector ? t.errors.required : undefined}>
            <Select id="s-sector" defaultValue="" {...form.register('sector')}>
              <option value="" disabled>
                {t.pilot.selectPlaceholder}
              </option>
              {SECTORS.map((s) => (
                <option key={s} value={s}>
                  {t.sectors[s]}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label={t.auth.phoneOptional} htmlFor="s-phone" error={fieldError(t, errors.phone?.message)}>
          <Input id="s-phone" type="tel" autoComplete="tel" {...form.register('phone')} />
        </Field>
        {error && <Alert kind="error">{error}</Alert>}
        <Button type="submit" className="w-full" loading={isSubmitting}>
          {isSubmitting ? t.auth.creating : t.auth.createAccount}
        </Button>
      </form>
    </AuthCard>
  );
}

export function Invite() {
  const { t, lang } = useI18n();
  useTitle(t.auth.inviteTitle);
  const { token = '' } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const q = useQuery({ queryKey: ['invite', token], queryFn: () => call(api.invites[':token'].$get({ param: { token } })), retry: false });

  if (q.isLoading) return <Spinner label={t.common.loading} />;
  if (q.isError || !q.data) {
    return (
      <AuthCard title={t.auth.inviteTitle}>
        <Alert kind="error">{t.auth.inviteInvalid}</Alert>
      </AuthCard>
    );
  }
  const inv = q.data;
  const roleLabel = t.roles[inv.role as CompanyRole] ?? inv.role;

  const accept = async () => {
    setError(null);
    setBusy(true);
    try {
      const body = inv.signedIn ? {} : { name, password, ...(inv.email ? {} : { email }) };
      const r = await call(api.invites[':token'].accept.$post({ param: { token }, json: body }));
      await qc.invalidateQueries({ queryKey: SESSION_KEY });
      navigate(`/app/c/${r.companyId}`, { replace: true });
    } catch (err) {
      setError(errorText(t, err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthCard title={t.auth.inviteTitle} sub={t.auth.inviteBody(inv.companyName, roleLabel)}>
      <div className="space-y-4" data-testid="invite-form">
        {inv.siteName && (
          <Alert kind="info" title={t.auth.inviteGuestScope}>
            {inv.siteName} · {fmtDate(inv.periodStart, lang)} – {fmtDate(inv.periodEnd, lang)}
          </Alert>
        )}
        {inv.signedIn ? (
          <p className="text-sm text-ink-muted">{t.auth.inviteSignedInAs(inv.signedIn.email)}</p>
        ) : (
          <>
            <Field label={t.auth.email} htmlFor="i-email">
              <Input id="i-email" type="email" value={inv.email ?? email} disabled={!!inv.email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
            <Field label={t.auth.name} htmlFor="i-name">
              <Input id="i-name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
            </Field>
            <Field label={t.auth.password} htmlFor="i-password" hint={t.auth.passwordHint}>
              <Input id="i-password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
            </Field>
          </>
        )}
        {error && <Alert kind="error">{error}</Alert>}
        <Button className="w-full" onClick={accept} loading={busy}>
          {t.auth.inviteAccept}
        </Button>
      </div>
    </AuthCard>
  );
}

export function Reset() {
  const { t } = useI18n();
  useTitle(t.auth.resetTitle);
  const { token = '' } = useParams();
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const q = useQuery({ queryKey: ['reset', token], queryFn: () => call(api.auth.reset[':token'].$get({ param: { token } })), retry: false });
  const form = useForm<z.input<typeof resetPasswordSchema>>({ resolver: zodResolver(resetPasswordSchema) });

  if (q.isLoading) return <Spinner label={t.common.loading} />;
  if (q.isError || !q.data)
    return (
      <AuthCard title={t.auth.resetTitle}>
        <Alert kind="error">{t.auth.resetInvalid}</Alert>
      </AuthCard>
    );
  if (done)
    return (
      <AuthCard title={t.auth.resetTitle}>
        <Alert kind="success">{t.auth.resetDone}</Alert>
        <LinkButton to="/login" className="mt-4 w-full">
          {t.auth.login}
        </LinkButton>
      </AuthCard>
    );

  const onSubmit = form.handleSubmit(async (values) => {
    setError(null);
    try {
      await call(api.auth.reset[':token'].$post({ param: { token }, json: values }));
      setDone(true);
    } catch (err) {
      setError(errorText(t, err));
    }
  });

  return (
    <AuthCard title={t.auth.resetTitle} sub={t.auth.resetFor(q.data.email)}>
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <Field label={t.auth.newPassword} htmlFor="r-password" hint={t.auth.passwordHint} error={fieldError(t, form.formState.errors.password?.message)}>
          <Input id="r-password" type="password" autoComplete="new-password" {...form.register('password')} />
        </Field>
        {error && <Alert kind="error">{error}</Alert>}
        <Button type="submit" className="w-full" loading={form.formState.isSubmitting}>
          {t.auth.savePassword}
        </Button>
      </form>
    </AuthCard>
  );
}

export function NotFound() {
  const { t } = useI18n();
  useTitle(t.errors.notFoundTitle);
  return (
    <section className="container-wide py-24 text-center">
      <p className="label-mono">404</p>
      <h1 className="heading-lg mt-3">{t.errors.notFoundTitle}</h1>
      <p className="mt-2 text-ink-muted">{t.errors.notFoundBody}</p>
      <LinkButton to="/" variant="secondary" className="mt-6">
        {t.pilot.backHome}
      </LinkButton>
    </section>
  );
}
