import type { ReactNode } from 'react';
import { Construction, type LucideIcon } from 'lucide-react';
import { EmptyState } from '../components';

/** Placeholder body for screens that are built in a later step. The shell around it supplies the title and Back. */
export function Stub({
  id,
  name,
  note = 'built in a later step',
  icon = Construction,
  action,
}: {
  id: string;
  name: string;
  note?: string;
  icon?: LucideIcon;
  action?: ReactNode;
}) {
  return (
    <div className="flex min-h-full items-center justify-center p-6">
      <EmptyState icon={icon} title={`${name} (${id}) — ${note}`} description="This screen is routed and reachable, but its content does not exist yet." action={action} />
    </div>
  );
}
