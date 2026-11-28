import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, call } from './api';

export const SESSION_KEY = ['session'] as const;

export function useSession() {
  return useQuery({
    queryKey: SESSION_KEY,
    queryFn: () => call(api.auth.session.$get()),
    staleTime: 60_000,
    retry: false,
  });
}

export type Session = NonNullable<ReturnType<typeof useSession>['data']>;
export type Membership = Session['memberships'][number];

export function useLogout() {
  const qc = useQueryClient();
  return async () => {
    await call(api.auth.logout.$post()).catch(() => undefined);
    qc.clear();
    window.location.assign('/login');
  };
}
