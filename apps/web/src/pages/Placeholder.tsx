import { Construction } from 'lucide-react';
import { Card, EmptyState } from '../components/ui';

/** Temporary page body for sections that are being built. */
export function Placeholder({ title }: { title: string }) {
  return (
    <Card>
      <EmptyState icon={<Construction className="size-8" />} title={title} />
    </Card>
  );
}
