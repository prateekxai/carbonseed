import { PageHeader } from '../../components/ui';
import { useI18n } from '../../i18n';
import type { Dict } from '../../i18n/en';
import { Placeholder } from '../Placeholder';

const make = (key: keyof Dict['appNav']) =>
  function Page() {
    const { t } = useI18n();
    return (
      <>
        <PageHeader title={t.appNav[key]} />
        <Placeholder title={t.common.empty} />
      </>
    );
  };

export const Overview = make('overview');
export const UploadPage = make('upload');
export const ReviewList = make('review');
export const ReviewDetail = make('review');
export const ActivityPage = make('activity');
export const EmissionsPage = make('emissions');
export const InsightsPage = make('insights');
export const ReportsPage = make('reports');
export const CompliancePage = make('compliance');
export const EvidencePage = make('evidence');
export const AuditPage = make('audit');
export const TeamPage = make('team');
export const SettingsPage = make('settings');
