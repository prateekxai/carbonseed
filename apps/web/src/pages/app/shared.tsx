import { useQuery } from '@tanstack/react-query';
import { FileText } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '../../components/ui';
import { useI18n } from '../../i18n';
import type { Dict } from '../../i18n/en';
import { api, call } from '../../lib/api';
import { useCompany } from '../../lib/company';

/** Translate a key from one of the dictionary's label maps, falling back to the raw key. */
export function label(map: Record<string, unknown>, key: string | null | undefined): string {
  if (!key) return '—';
  const v = map[key];
  return typeof v === 'string' ? v : key;
}

export function useLabels() {
  const { t } = useI18n();
  return {
    category: (k: string | null | undefined) => label(t.categories, k),
    kind: (k: string | null | undefined) => label(t.activityKinds, k),
    docKind: (k: string | null | undefined) => label(t.docKinds, k),
    docType: (k: string | null | undefined) => label(t.docTypes, k),
    source: (k: string | null | undefined) => label(t.sources, k),
    quality: (k: string | null | undefined) => label(t.dataQuality, k),
    field: (k: string) => label(t.fields, k),
  };
}

export function ConfidenceBadge({ value, t }: { value: number; t: Dict }) {
  const pct = Math.round(value * 100);
  const tone = value >= 0.85 ? 'green' : value >= 0.7 ? 'amber' : 'red';
  return (
    <Badge tone={tone} className="tabular-nums">
      <span className="sr-only">{t.review.confidence}: </span>
      {pct}%
    </Badge>
  );
}

/** Opens a document through a fresh short-lived signed URL. */
export function DocumentLink({ documentId, filename }: { documentId: string; filename: string }) {
  const { companyId } = useCompany();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      disabled={busy}
      className="inline-flex max-w-[16rem] items-center gap-1.5 truncate text-left text-sm text-ink underline decoration-line underline-offset-2 hover:decoration-ink"
      onClick={async () => {
        setBusy(true);
        const w = window.open('about:blank', '_blank');
        try {
          const r = await call(api.c[':companyId'].documents[':id'].url.$get({ param: { companyId, id: documentId } }));
          if (w) w.location.href = r.url;
        } catch {
          w?.close();
        } finally {
          setBusy(false);
        }
      }}
    >
      <FileText className="size-3.5 shrink-0" aria-hidden />
      <span className="truncate">{filename}</span>
    </button>
  );
}

export function useSites() {
  const { company } = useCompany();
  return company.sites;
}

export function usePendingCount() {
  const { companyId } = useCompany();
  return useQuery({
    queryKey: ['extractions', companyId, 'pending'],
    queryFn: () => call(api.c[':companyId'].extractions.$get({ param: { companyId }, query: { status: 'pending' } })),
  });
}
