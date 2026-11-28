import { zodResolver } from '@hookform/resolvers/zod';
import { CITIES, PILOT_NEEDS, SECTORS, leadSchema, type LeadInput } from '@carbonseed/shared';
import { CheckCircle2 } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Alert, Button, Field, Input, LinkButton, Select, Textarea } from '../../components/ui';
import { SITE } from '../../config/site';
import { useI18n } from '../../i18n';
import { api, call } from '../../lib/api';
import { errorText, fieldError } from '../../lib/errors';

export function Pilot() {
  const { t } = useI18n();
  const [done, setDone] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LeadInput>({
    resolver: zodResolver(leadSchema),
    defaultValues: { whatsappOptIn: true, needs: [], city: '', sector: undefined },
  });

  const onSubmit = handleSubmit(async (values) => {
    setServerError(null);
    try {
      await call(api.leads.$post({ json: leadSchema.parse(values) }));
      setDone(true);
      window.scrollTo({ top: 0 });
    } catch (err) {
      setServerError(errorText(t, err));
    }
  });

  if (done) {
    return (
      <section className="container-wide py-16 sm:py-24">
        <div className="card mx-auto max-w-xl p-8 text-center" data-testid="pilot-thanks">
          <CheckCircle2 className="mx-auto size-10 text-accent" aria-hidden />
          <h1 className="heading-md mt-4">{t.pilot.thanksTitle}</h1>
          <p className="mt-2 text-ink-muted">{t.pilot.thanksBody}</p>
          <LinkButton to="/" variant="secondary" className="mt-6">
            {t.pilot.backHome}
          </LinkButton>
        </div>
      </section>
    );
  }

  return (
    <section className="container-wide py-12 sm:py-16">
      <div className="mx-auto max-w-2xl">
        <h1 className="heading-lg">{t.pilot.title}</h1>
        <p className="mt-3 text-ink-muted">{t.pilot.sub}</p>

        <form onSubmit={onSubmit} noValidate className="card mt-8 space-y-5 p-5 sm:p-7" data-testid="pilot-form">
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label={t.pilot.name} htmlFor="p-name" error={fieldError(t, errors.name?.message)}>
              <Input id="p-name" autoComplete="name" aria-invalid={!!errors.name} {...register('name')} />
            </Field>
            <Field label={t.pilot.company} htmlFor="p-company" error={fieldError(t, errors.company?.message)}>
              <Input id="p-company" autoComplete="organization" aria-invalid={!!errors.company} {...register('company')} />
            </Field>
            <Field label={t.pilot.city} htmlFor="p-city" error={fieldError(t, errors.city?.message)}>
              <Input id="p-city" list="p-city-list" autoComplete="address-level2" aria-invalid={!!errors.city} {...register('city')} />
              <datalist id="p-city-list">
                {CITIES.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </Field>
            <Field label={t.pilot.sector} htmlFor="p-sector" error={fieldError(t, errors.sector?.message ? 'required' : undefined)}>
              <Select id="p-sector" aria-invalid={!!errors.sector} defaultValue="" {...register('sector')}>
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
            <Field label={t.pilot.phone} htmlFor="p-phone" error={fieldError(t, errors.phone?.message)}>
              <Input id="p-phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="98765 43210" aria-invalid={!!errors.phone} {...register('phone')} />
            </Field>
            <Field label={t.pilot.email} htmlFor="p-email" error={fieldError(t, errors.email?.message)}>
              <Input id="p-email" type="email" autoComplete="email" aria-invalid={!!errors.email} {...register('email')} />
            </Field>
          </div>

          <label className="flex items-center gap-2.5 text-sm text-ink">
            <input type="checkbox" className="size-4 accent-[#059669]" {...register('whatsappOptIn')} />
            {t.pilot.whatsapp}
          </label>

          <fieldset>
            <legend className="text-sm font-medium text-ink">{t.pilot.need}</legend>
            <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {PILOT_NEEDS.map((n) => (
                <label key={n} className="flex cursor-pointer items-center gap-2 rounded-md border border-line px-3 py-2.5 text-sm has-[:checked]:border-ink has-[:checked]:bg-surface-muted">
                  <input type="checkbox" value={n} className="size-4 accent-[#0f0f0f]" {...register('needs')} />
                  {t.needs[n]}
                </label>
              ))}
            </div>
            {errors.needs && <p className="mt-1.5 text-xs text-danger">{fieldError(t, errors.needs.message)}</p>}
          </fieldset>

          <Field label={t.pilot.message} htmlFor="p-message">
            <Textarea id="p-message" rows={3} {...register('message')} />
          </Field>

          {/* honeypot: hidden from people, bots fill it in */}
          <div className="hidden" aria-hidden>
            <label>
              Website <input tabIndex={-1} autoComplete="off" {...register('website')} />
            </label>
          </div>

          {serverError && (
            <Alert kind="error">
              {serverError}{' '}
              {serverError !== t.errors.rate_limited && (
                <a className="underline" href={`mailto:${SITE.contactEmail}`}>
                  {SITE.contactEmail}
                </a>
              )}
            </Alert>
          )}

          <Button type="submit" size="lg" loading={isSubmitting} className="w-full sm:w-auto">
            {isSubmitting ? t.pilot.submitting : t.pilot.submit}
          </Button>
        </form>
      </div>
    </section>
  );
}
