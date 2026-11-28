import { PageHeader } from '../../components/ui';
import { useI18n } from '../../i18n';
import type { Dict } from '../../i18n/en';
import { Placeholder } from '../Placeholder';

const make = (key: keyof Dict['adminNav']) =>
  function Page() {
    const { t } = useI18n();
    return (
      <>
        <PageHeader title={t.adminNav[key]} />
        <Placeholder title={t.common.empty} />
      </>
    );
  };

export const AdminOverview = make('overview');
export const AdminLeads = make('leads');
export const AdminLeadDetail = make('leads');
export const AdminCompanies = make('companies');
export const AdminCompanyDetail = make('companies');
export const AdminReviews = make('reviews');
export const AdminFactors = make('factors');
export const AdminTemplates = make('templates');
export const AdminJobs = make('jobs');
export const AdminAudit = make('audit');
export const AdminUsers = make('users');
