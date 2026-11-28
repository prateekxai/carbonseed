import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Suspense, lazy, useState, type ComponentType, type ReactNode } from 'react';
import { Route, Routes } from 'react-router';
import { Spinner } from './components/ui';
import { I18nProvider } from './i18n';
import { AdminLayout } from './layouts/AdminLayout';
import { AppIndex, AppLayout, RequireSession } from './layouts/AppLayout';
import { PublicLayout } from './layouts/PublicLayout';
import { Invite, Login, NotFound, Reset, Signup } from './pages/public/Auth';
import { Landing } from './pages/public/Landing';
import { Privacy, Terms } from './pages/public/Legal';
import { Pilot } from './pages/public/Pilot';

/** Lazy-load a named export (keeps app/admin code and charts out of the public bundle). */
function lazyPage<M extends Record<string, unknown>>(loader: () => Promise<M>, name: keyof M) {
  return lazy(async () => ({ default: (await loader())[name] as ComponentType }));
}

const app = () => import('./pages/app/index');
const admin = () => import('./pages/admin/index');

const Overview = lazyPage(app, 'Overview');
const UploadPage = lazyPage(app, 'UploadPage');
const ReviewList = lazyPage(app, 'ReviewList');
const ReviewDetail = lazyPage(app, 'ReviewDetail');
const ActivityPage = lazyPage(app, 'ActivityPage');
const EmissionsPage = lazyPage(app, 'EmissionsPage');
const InsightsPage = lazyPage(app, 'InsightsPage');
const ReportsPage = lazyPage(app, 'ReportsPage');
const CompliancePage = lazyPage(app, 'CompliancePage');
const EvidencePage = lazyPage(app, 'EvidencePage');
const AuditPage = lazyPage(app, 'AuditPage');
const TeamPage = lazyPage(app, 'TeamPage');
const SettingsPage = lazyPage(app, 'SettingsPage');

const AdminOverview = lazyPage(admin, 'AdminOverview');
const AdminLeads = lazyPage(admin, 'AdminLeads');
const AdminLeadDetail = lazyPage(admin, 'AdminLeadDetail');
const AdminCompanies = lazyPage(admin, 'AdminCompanies');
const AdminCompanyDetail = lazyPage(admin, 'AdminCompanyDetail');
const AdminReviews = lazyPage(admin, 'AdminReviews');
const AdminFactors = lazyPage(admin, 'AdminFactors');
const AdminTemplates = lazyPage(admin, 'AdminTemplates');
const AdminJobs = lazyPage(admin, 'AdminJobs');
const AdminAudit = lazyPage(admin, 'AdminAudit');
const AdminUsers = lazyPage(admin, 'AdminUsers');

const S = ({ children }: { children: ReactNode }) => <Suspense fallback={<Spinner />}>{children}</Suspense>;

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<PublicLayout />}>
        <Route index element={<Landing />} />
        <Route path="pilot" element={<Pilot />} />
        <Route path="privacy" element={<Privacy />} />
        <Route path="terms" element={<Terms />} />
        <Route path="login" element={<Login />} />
        <Route path="signup" element={<Signup />} />
        <Route path="invite/:token" element={<Invite />} />
        <Route path="reset/:token" element={<Reset />} />
        <Route path="*" element={<NotFound />} />
      </Route>

      <Route path="app" element={<AppIndex />} />
      <Route
        path="app/c/:companyId"
        element={
          <RequireSession>
            <AppLayout />
          </RequireSession>
        }
      >
        <Route index element={<S><Overview /></S>} />
        <Route path="upload" element={<S><UploadPage /></S>} />
        <Route path="review" element={<S><ReviewList /></S>} />
        <Route path="review/:extractionId" element={<S><ReviewDetail /></S>} />
        <Route path="activity" element={<S><ActivityPage /></S>} />
        <Route path="emissions" element={<S><EmissionsPage /></S>} />
        <Route path="insights" element={<S><InsightsPage /></S>} />
        <Route path="reports" element={<S><ReportsPage /></S>} />
        <Route path="compliance" element={<S><CompliancePage /></S>} />
        <Route path="evidence" element={<S><EvidencePage /></S>} />
        <Route path="audit" element={<S><AuditPage /></S>} />
        <Route path="team" element={<S><TeamPage /></S>} />
        <Route path="settings" element={<S><SettingsPage /></S>} />
      </Route>

      <Route path="admin" element={<AdminLayout />}>
        <Route index element={<S><AdminOverview /></S>} />
        <Route path="leads" element={<S><AdminLeads /></S>} />
        <Route path="leads/:leadId" element={<S><AdminLeadDetail /></S>} />
        <Route path="companies" element={<S><AdminCompanies /></S>} />
        <Route path="companies/:id" element={<S><AdminCompanyDetail /></S>} />
        <Route path="reviews" element={<S><AdminReviews /></S>} />
        <Route path="factors" element={<S><AdminFactors /></S>} />
        <Route path="templates" element={<S><AdminTemplates /></S>} />
        <Route path="jobs" element={<S><AdminJobs /></S>} />
        <Route path="audit" element={<S><AdminAudit /></S>} />
        <Route path="users" element={<S><AdminUsers /></S>} />
      </Route>
    </Routes>
  );
}

export function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { staleTime: 30_000, refetchOnWindowFocus: false, retry: 1 },
    },
  });
}

/** Providers shared by the client entry and the prerender entry. */
export function AppProviders({ children, client }: { children: ReactNode; client?: QueryClient }) {
  const [qc] = useState(() => client ?? makeQueryClient());
  return (
    <QueryClientProvider client={qc}>
      <I18nProvider>{children}</I18nProvider>
    </QueryClientProvider>
  );
}
