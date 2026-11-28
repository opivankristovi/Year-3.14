import { Link, useLocation } from 'wouter';
import { Cable, Music2, SlidersHorizontal, Volume2, type LucideIcon } from 'lucide-react';
import { cn, focusRing, ic } from '../components';

const items: { href: string; label: string; icon: LucideIcon }[] = [
  { href: '/settings/devices', label: 'Devices', icon: Cable },
  { href: '/settings/songs', label: 'Songs', icon: Music2 },
  { href: '/settings/sound', label: 'Sound', icon: Volume2 },
  { href: '/settings/general', label: 'General', icon: SlidersHorizontal },
];

/** Left sub-navigation shared by the four settings screens. */
export function SettingsNav() {
  const [location] = useLocation();
  return (
    <nav aria-label="Settings" className="w-56 shrink-0 border-r border-border bg-surface p-3">
      <ul className="flex flex-col gap-1">
        {items.map(({ href, label, icon: Icon }) => {
          const current = location === href;
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={current ? 'page' : undefined}
                className={cn(
                  'relative flex h-10 items-center gap-3 rounded-md px-3 text-sm',
                  current ? 'bg-surface-raised text-text' : 'text-text-muted hover:bg-surface-raised hover:text-text',
                  focusRing,
                )}
              >
                {current ? <span aria-hidden="true" className="absolute inset-y-1 left-0 w-1 rounded-pill bg-accent" /> : null}
                <Icon {...ic} />
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
