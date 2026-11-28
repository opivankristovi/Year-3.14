import { Fragment } from 'react';
import { ChevronRight } from 'lucide-react';
import { cn, focusRing, icSm } from './ui';

export interface BreadcrumbItem {
  id: string;
  label: string;
}

export function Breadcrumb({
  items,
  onNavigate,
}: {
  items: BreadcrumbItem[];
  onNavigate?: (id: string) => void;
}) {
  return (
    <nav aria-label="Library path">
      <ol className="flex flex-wrap items-center gap-1 text-sm">
        {items.map((item, i) => {
          const current = i === items.length - 1;
          return (
            <Fragment key={item.id}>
              <li className="flex items-center">
                {current ? (
                  <span aria-current="page" className="px-2 text-text-muted">
                    {item.label}
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => onNavigate?.(item.id)}
                    className={cn(
                      'inline-flex h-10 items-center rounded-md px-2 text-text',
                      'hover:bg-surface-raised',
                      focusRing,
                    )}
                  >
                    {item.label}
                  </button>
                )}
              </li>
              {!current ? (
                <li aria-hidden="true" className="flex items-center text-text-muted">
                  <ChevronRight {...icSm} />
                </li>
              ) : null}
            </Fragment>
          );
        })}
      </ol>
    </nav>
  );
}
