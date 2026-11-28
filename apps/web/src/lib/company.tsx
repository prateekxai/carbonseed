import { useQuery } from '@tanstack/react-query';
import { createContext, useContext, type ReactNode } from 'react';
import { api, call } from './api';

export function useCompanyQuery(companyId: string) {
  return useQuery({
    queryKey: ['company', companyId],
    queryFn: () => call(api.c[':companyId'].$get({ param: { companyId } })),
    retry: false,
    enabled: !!companyId,
  });
}

export type CompanyData = NonNullable<ReturnType<typeof useCompanyQuery>['data']>;
export type Permission = CompanyData['access']['permissions'][number];

interface CompanyCtx {
  companyId: string;
  company: CompanyData;
  can: (p: Permission) => boolean;
}

const Ctx = createContext<CompanyCtx | null>(null);

export function CompanyProvider({ company, children }: { company: CompanyData; children: ReactNode }) {
  const value: CompanyCtx = {
    companyId: company.id,
    company,
    can: (p) => company.access.permissions.includes(p),
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useCompany(): CompanyCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error('useCompany must be used inside CompanyProvider');
  return v;
}

/** Path helper for company workspace routes. */
export function companyPath(companyId: string, sub = '') {
  return `/app/c/${companyId}${sub ? `/${sub}` : ''}`;
}
