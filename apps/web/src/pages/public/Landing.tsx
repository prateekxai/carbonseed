import {
  ArrowRight,
  BadgeCheck,
  Ban,
  Calculator,
  Check,
  ChevronDown,
  ExternalLink,
  Factory,
  FileSpreadsheet,
  FileText,
  Gauge,
  Hash,
  KeyRound,
  Languages,
  Link2,
  Scan,
  Share2,
  ShieldCheck,
  Upload,
  UserCheck,
  Users,
} from 'lucide-react';
import { LinkButton, buttonClass } from '../../components/ui';
import { PRICING, WHY_NOW } from '../../config/site';
import { useI18n, useL } from '../../i18n';
import { fmtINR } from '../../lib/format';

const STEP_ICONS = [Upload, UserCheck, Calculator, Share2];
const FEATURE_ICONS = [Scan, FileSpreadsheet, Factory, Gauge, FileText, Link2, KeyRound, Languages];
const SEGMENT_ICONS = [Factory, ShieldCheck, Users];

export function Landing() {
  const { t, lang } = useI18n();
  const l = useL();

  return (
    <>
      {/* hero */}
      <section className="relative overflow-hidden border-b border-line">
        <div className="grid-pattern pointer-events-none absolute inset-0 opacity-70" aria-hidden />
        <div className="container-wide relative grid gap-10 py-14 sm:py-20 lg:grid-cols-[1.15fr_0.85fr] lg:items-center lg:py-24">
          <div>
            <p className="label-mono mb-5 text-accent-strong">{t.hero.eyebrow}</p>
            <h1 className="heading-xl max-w-3xl text-balance text-ink">{t.hero.title}</h1>
            <p className="mt-5 max-w-2xl text-base leading-relaxed text-ink-muted sm:text-lg">{t.hero.sub}</p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <LinkButton to="/pilot" size="lg">
                {t.hero.ctaPrimary} <ArrowRight className="size-4" aria-hidden />
              </LinkButton>
              <a href="#how" className={buttonClass('secondary', 'lg')}>
                {t.hero.ctaSecondary}
              </a>
            </div>
            <p className="mt-5 flex items-center gap-2 text-sm text-ink-muted">
              <Check className="size-4 text-accent" aria-hidden /> {t.hero.noHardware}
            </p>
          </div>

          {/* audit trail illustration — no statistics, just the flow */}
          <div className="card relative p-5 shadow-[0_1px_0_rgba(0,0,0,0.02),0_20px_40px_-24px_rgba(0,0,0,0.25)]">
            <div className="mb-4 flex items-center justify-between">
              <p className="label-mono">{t.hero.trailTitle}</p>
              <span className="inline-flex items-center gap-1 rounded bg-accent-soft px-2 py-0.5 text-xs font-medium text-accent-strong">
                <BadgeCheck className="size-3.5" aria-hidden /> {t.hero.trailHash}
              </span>
            </div>
            <ol className="relative space-y-4 border-l border-dashed border-line pl-5">
              {t.hero.trailItems.map((item, i) => (
                <li key={i} className="relative">
                  <span className="absolute -left-[27px] top-0.5 flex size-3.5 items-center justify-center rounded-full border-2 border-accent bg-surface-elevated" aria-hidden />
                  <p className="text-sm text-ink">{item}</p>
                  <p className="mt-0.5 flex items-center gap-1 font-mono text-[11px] text-ink-faint">
                    <Hash className="size-3" aria-hidden />
                    {['9f2c41a0', '3be7d915', 'c07a6e2f', '51d48b3c', 'e8a1f702'][i]}…
                  </p>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </section>

      {/* how it works */}
      <section id="how" className="scroll-mt-16 border-b border-line bg-surface-elevated py-16 sm:py-20">
        <div className="container-wide">
          <p className="label-mono">{t.how.label}</p>
          <h2 className="heading-lg mt-3 max-w-2xl">{t.how.title}</h2>
          <ol className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {t.how.steps.map((s, i) => {
              const Icon = STEP_ICONS[i]!;
              return (
                <li key={s.title} className="card relative p-5">
                  <div className="flex items-center justify-between">
                    <span className="flex size-10 items-center justify-center rounded-md bg-ink text-white">
                      <Icon className="size-5" aria-hidden />
                    </span>
                    <span className="font-display text-sm text-ink-faint">0{i + 1}</span>
                  </div>
                  <h3 className="heading-md mt-4">{s.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-ink-muted">{s.body}</p>
                  {i < 3 && <ArrowRight className="absolute top-1/2 -right-3 z-10 hidden size-5 -translate-y-1/2 text-ink-faint lg:block" aria-hidden />}
                </li>
              );
            })}
          </ol>
        </div>
      </section>

      {/* features */}
      <section id="product" className="scroll-mt-16 border-b border-line py-16 sm:py-20">
        <div className="container-wide">
          <p className="label-mono">{t.features.label}</p>
          <h2 className="heading-lg mt-3 max-w-2xl">{t.features.title}</h2>
          <div className="mt-10 grid gap-px overflow-hidden rounded-lg border border-line bg-line sm:grid-cols-2 lg:grid-cols-4">
            {t.features.items.map((f, i) => {
              const Icon = FEATURE_ICONS[i]!;
              return (
                <div key={f.title} className="bg-surface-elevated p-5">
                  <Icon className="size-5 text-accent" aria-hidden />
                  <h3 className="mt-3 font-display text-base font-semibold">{f.title}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-ink-muted">{f.body}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* who it's for */}
      <section id="who" className="scroll-mt-16 border-b border-line bg-surface-elevated py-16 sm:py-20">
        <div className="container-wide">
          <p className="label-mono">{t.who.label}</p>
          <h2 className="heading-lg mt-3 max-w-2xl">{t.who.title}</h2>
          <div className="mt-10 grid gap-4 lg:grid-cols-3">
            {t.who.segments.map((s, i) => {
              const Icon = SEGMENT_ICONS[i]!;
              return (
                <article key={s.title} className="card flex flex-col p-6">
                  <Icon className="size-6 text-ink" aria-hidden />
                  <h3 className="heading-md mt-4">{s.title}</h3>
                  <p className="mt-1 text-sm text-ink-faint">{s.examples}</p>
                  <ul className="mt-5 space-y-3">
                    {s.pains.map((p) => (
                      <li key={p} className="flex gap-2.5 text-sm text-ink-soft">
                        <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-amber-bright" aria-hidden />
                        {p}
                      </li>
                    ))}
                  </ul>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      {/* why now */}
      <section id="why-now" className="scroll-mt-16 border-b border-line bg-ink py-16 text-white sm:py-20">
        <div className="container-wide">
          <p className="label-mono text-white/50">{t.whyNow.label}</p>
          <h2 className="heading-lg mt-3 max-w-2xl text-white">{t.whyNow.title}</h2>
          <ul className="mt-10 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {WHY_NOW.map((f) => (
              <li key={f.url} className="flex flex-col justify-between rounded-lg border border-white/10 bg-white/[0.03] p-5">
                <p className="text-base leading-relaxed text-white/90">{l(f.text)}</p>
                <a
                  href={f.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-4 inline-flex items-center gap-1.5 text-xs text-white/55 hover:text-white"
                >
                  {t.whyNow.source}: {f.source} <ExternalLink className="size-3" aria-hidden />
                </a>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* what carbonseed is not */}
      <section id="not" className="scroll-mt-16 border-b border-line py-16 sm:py-20">
        <div className="container-wide">
          <p className="label-mono">{t.not.label}</p>
          <h2 className="heading-lg mt-3 max-w-2xl">{t.not.title}</h2>
          <ul className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            {t.not.items.map((n) => (
              <li key={n.title} className="card p-5">
                <Ban className="size-5 text-ink-faint" aria-hidden />
                <h3 className="mt-3 font-display text-base font-semibold">{n.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-ink-muted">{n.body}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* pricing */}
      <section id="pricing" className="scroll-mt-16 border-b border-line bg-surface-elevated py-16 sm:py-20">
        <div className="container-wide">
          <p className="label-mono">{t.pricing.label}</p>
          <h2 className="heading-lg mt-3">{t.pricing.title}</h2>
          <div className="mt-10 grid gap-6 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
            {PRICING.map((p) => (
              <div key={p.id} className="card flex flex-col border-ink p-6 ring-1 ring-ink">
                <h3 className="font-display text-lg font-semibold">{l(p.name)}</h3>
                <p className="mt-4 font-display text-3xl font-semibold tracking-tight">
                  {p.isFree ? t.pricing.free : `${fmtINR(p.priceInr, lang)}`}
                  {!p.isFree && <span className="ml-1 text-sm font-normal text-ink-muted">{l(p.period)}</span>}
                </p>
                <p className="mt-1 text-sm text-ink-muted">
                  {t.pricing.duration}: {l(p.duration)}
                </p>
                <ul className="mt-6 flex-1 space-y-2.5">
                  {p.features.map((f) => (
                    <li key={f.en} className="flex gap-2 text-sm text-ink-soft">
                      <Check className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden /> {l(f)}
                    </li>
                  ))}
                </ul>
                <LinkButton to="/pilot" className="mt-6 w-full">
                  {t.pricing.cta}
                </LinkButton>
                {!p.isFree && <p className="mt-3 text-xs text-ink-faint">{t.pricing.note}</p>}
              </div>
            ))}
            <div className="rounded-lg border border-line bg-surface p-6">
              <h3 className="font-display text-lg font-semibold">{t.pricing.howTitle}</h3>
              <ol className="mt-5 space-y-5">
                {t.pricing.howSteps.map((s, i) => (
                  <li key={s.title} className="flex gap-4">
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-full border border-ink font-display text-sm font-semibold">{i + 1}</span>
                    <div>
                      <p className="font-medium text-ink">{s.title}</p>
                      <p className="mt-1 text-sm leading-relaxed text-ink-muted">{s.body}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </div>
      </section>

      {/* faq */}
      <section id="faq" className="scroll-mt-16 border-b border-line py-16 sm:py-20">
        <div className="container-wide grid gap-10 lg:grid-cols-[0.8fr_1.2fr]">
          <div>
            <p className="label-mono">{t.faq.label}</p>
            <h2 className="heading-lg mt-3">{t.faq.title}</h2>
          </div>
          <div className="divide-y divide-line rounded-lg border border-line bg-surface-elevated">
            {t.faq.items.map((f) => (
              <details key={f.q} className="group px-5 py-4">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-medium text-ink">
                  {f.q}
                  <ChevronDown className="size-4 shrink-0 text-ink-faint transition-transform group-open:rotate-180" aria-hidden />
                </summary>
                <p className="mt-3 text-sm leading-relaxed text-ink-muted">{f.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* closing CTA */}
      <section className="py-16 sm:py-20">
        <div className="container-wide">
          <div className="flex flex-col items-start justify-between gap-6 rounded-xl bg-ink p-8 text-white sm:p-10 lg:flex-row lg:items-center">
            <div>
              <h2 className="font-display text-2xl font-semibold tracking-tight sm:text-3xl">{t.ctaBand.title}</h2>
              <p className="mt-2 text-white/70">{t.ctaBand.body}</p>
            </div>
            <LinkButton to="/pilot" variant="accent" size="lg">
              {t.nav.bookPilot} <ArrowRight className="size-4" aria-hidden />
            </LinkButton>
          </div>
        </div>
      </section>
    </>
  );
}
