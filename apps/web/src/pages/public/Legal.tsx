import { AlertTriangle } from 'lucide-react';
import { useI18n } from '../../i18n';
import { PRIVACY, TERMS, type LegalDoc } from '../../i18n/legal';

function LegalPage({ doc }: { doc: LegalDoc }) {
  return (
    <section className="container-wide py-12 sm:py-16">
      <article className="mx-auto max-w-3xl">
        <h1 className="heading-lg">{doc.title}</h1>
        <p className="mt-2 text-sm text-ink-faint">{doc.updated}</p>
        <p className="mt-5 flex items-start gap-2 rounded-md border border-amber/25 bg-amber-soft px-3 py-2.5 text-sm text-amber">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden /> {doc.draftNote}
        </p>
        <div className="prose-legal mt-4">
          {doc.sections.map((s) => (
            <section key={s.h}>
              <h2>{s.h}</h2>
              {s.p && <p>{s.p}</p>}
              {s.list && (
                <ul>
                  {s.list.map((li) => (
                    <li key={li}>{li}</li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>
      </article>
    </section>
  );
}

export function Privacy() {
  const { lang } = useI18n();
  return <LegalPage doc={PRIVACY[lang]} />;
}

export function Terms() {
  const { lang } = useI18n();
  return <LegalPage doc={TERMS[lang]} />;
}
