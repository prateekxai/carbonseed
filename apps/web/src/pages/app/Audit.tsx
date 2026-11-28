import { useInfiniteQuery, useMutation } from '@tanstack/react-query';
import { ShieldCheck } from 'lucide-react';
import { useTitle } from '../../components/brand';
import { Alert, Button, Card, PageHeader, Spinner, Table, Td, Th } from '../../components/ui';
import { useI18n } from '../../i18n';
import { api, call } from '../../lib/api';
import { useCompany } from '../../lib/company';
import { errorText } from '../../lib/errors';
import { fmtDateTime, shortHash } from '../../lib/format';

/** Readable label for an audit action like "extraction.approved". */
export function actionLabel(action: string) {
  return action.replace(/[._]/g, ' ');
}

export function AuditPage() {
  const { t, lang } = useI18n();
  useTitle(t.audit.title);
  const { companyId } = useCompany();
  const q = useInfiniteQuery({
    queryKey: ['audit', companyId],
    initialPageParam: undefined as number | undefined,
    queryFn: ({ pageParam }) =>
      call(api.c[':companyId'].audit.$get({ param: { companyId }, query: pageParam ? { before: String(pageParam) } : {} })),
    getNextPageParam: (last) => last.nextBefore ?? undefined,
  });
  const verify = useMutation({ mutationFn: () => call(api.c[':companyId'].audit.verify.$get({ param: { companyId } })) });
  const events = q.data?.pages.flatMap((p) => p.events) ?? [];

  return (
    <>
      <PageHeader
        title={t.audit.title}
        sub={t.audit.sub}
        actions={
          <Button variant="secondary" onClick={() => verify.mutate()} loading={verify.isPending} data-testid="verify-chain">
            <ShieldCheck className="size-4" /> {t.audit.verify}
          </Button>
        }
      />
      {verify.data && (
        <Alert kind={verify.data.ok ? 'success' : 'error'} className="mb-4">
          {verify.data.ok ? t.audit.ok(verify.data.checked) : t.audit.broken(verify.data.firstBrokenSeq ?? 0)}
          {verify.data.headHash && <span className="ml-2 font-mono text-xs">head {shortHash(verify.data.headHash)}</span>}
        </Alert>
      )}
      {verify.isError && <Alert kind="error" className="mb-4">{errorText(t, verify.error)}</Alert>}
      <Card>
        {q.isLoading ? (
          <Spinner />
        ) : q.isError ? (
          <Alert kind="error" className="m-4">
            {errorText(t, q.error)}
          </Alert>
        ) : (
          <>
            <Table>
              <thead>
                <tr>
                  <Th>#</Th>
                  <Th>{t.audit.when}</Th>
                  <Th>{t.audit.actor}</Th>
                  <Th>{t.audit.action}</Th>
                  <Th>{t.audit.record}</Th>
                  <Th>{t.audit.hash}</Th>
                </tr>
              </thead>
              <tbody data-testid="audit-rows">
                {events.map((e) => (
                  <tr key={e.id}>
                    <Td className="text-ink-faint tabular-nums">{e.seq}</Td>
                    <Td className="whitespace-nowrap">{fmtDateTime(e.createdAt, lang)}</Td>
                    <Td>
                      {e.actorName ?? (e.actorRole === 'system' ? t.audit.system : (e.actorRole ?? '—'))}
                      {e.actorRole && e.actorName && <span className="block text-xs text-ink-faint">{e.actorRole.replace('_', ' ')}</span>}
                    </Td>
                    <Td className="font-medium text-ink">{actionLabel(e.action)}</Td>
                    <Td className="text-xs text-ink-muted">
                      {e.entityType}
                      {e.entityId && <span className="font-mono"> {e.entityId.slice(0, 8)}</span>}
                    </Td>
                    <Td className="font-mono text-xs text-ink-faint" title={`prev ${e.prevHash}\nhash ${e.hash}`}>
                      {shortHash(e.hash)}
                    </Td>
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
