import type { ReactNode } from 'react';
import { TriangleAlert, type LucideIcon } from 'lucide-react';
import { cn, icSm } from './ui';

export interface ListRowProps {
  icon?: LucideIcon;
  title: string;
  /** Secondary line: counts, dates. */
  detail?: ReactNode;
  /** Error state: warning icon, danger edge and this message. */
  error?: string;
  /** Right-hand controls: buttons, toggles. */
  actions?: ReactNode;
}

/** Settings list row. Long titles truncate (full text in the tooltip); the actions never shrink. */
export function ListRow({ icon: Icon, title, detail, error, actions }: ListRowProps) {
  return (
    <li className={cn('flex min-h-14 flex-wrap items-center gap-3 border-l-2 px-4 py-2', error ? 'border-l-warning' : 'border-l-transparent')}>
      {error ? (
        <TriangleAlert {...icSm} className="shrink-0 text-warning" />
      ) : Icon ? (
        <Icon {...icSm} className="shrink-0 text-text-muted" />
      ) : null}
      <span className="flex min-w-0 flex-1 basis-48 flex-col">
        <span className="truncate text-sm font-semibold text-text" title={title}>
          {title}
        </span>
        {error ? <span className="text-xs text-warning">{error}</span> : null}
        {detail ? <span className="text-xs text-text-muted">{detail}</span> : null}
      </span>
      {actions ? <span className="flex shrink-0 items-center gap-1">{actions}</span> : null}
    </li>
  );
}

/** Bordered container for ListRows. */
export function ListRows({ label, children }: { label: string; children: ReactNode }) {
  return (
    <ul aria-label={label} className="flex flex-col divide-y divide-border rounded-lg border border-border bg-surface">
      {children}
    </ul>
  );
}
