import { useEffect, useRef, type ReactNode } from 'react';
import { Link } from 'wouter';
import { ArrowLeft, CalendarDays, UserRound } from 'lucide-react';
import { Button, GamepadHint, cn, focusRing, icSm } from '../components';
import { navigate } from './hashRouter';
import { useDaily, usePlayer } from './hooks';

const footerHints = [
  { pad: 'A', key: 'Enter', label: 'Select' },
  { pad: 'B', key: 'Esc', label: 'Back' },
  { pad: 'D', key: 'Arrows', label: 'Move' },
];

const chip = cn(
  'inline-flex h-10 items-center gap-2 rounded-pill border border-border bg-surface-raised px-3 text-sm text-text',
  'transition-colors duration-(--kt-motion-fast) ease-out hover:border-border-input',
  focusRing,
);

export interface AppShellProps {
  title: string;
  /** Where Back goes. Omit on the main menu. */
  back?: string | null;
  /** Left sub-navigation (settings screens). */
  nav?: ReactNode;
  children: ReactNode;
}

/** Top bar (56 px), optional left nav, scrolling content, and a footer with control hints. */
export function AppShell({ title, back, nav, children }: AppShellProps) {
  const player = usePlayer();
  const daily = useDaily();
  const unplayed = !!daily && !daily.daily.bestToday;
  const main = useRef<HTMLElement>(null);

  // Each screen starts scrolled to the top.
  useEffect(() => {
    main.current?.scrollTo({ top: 0 });
  }, [title]);

  return (
    <div className="flex h-screen min-h-0 flex-col bg-bg text-text">
      <button
        type="button"
        onClick={() => main.current?.focus()}
        className={cn(
          'sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50',
          'rounded-md bg-accent px-3 py-2 text-on-accent',
          focusRing,
        )}
      >
        Skip to content
      </button>
      <header className="flex h-14 shrink-0 items-center gap-3 border-b border-border bg-surface px-4">
        {back ? (
          <Button variant="ghost" icon={ArrowLeft} onPress={() => navigate(back)}>
            Back
          </Button>
        ) : null}
        <h1 className="min-w-0 flex-1 truncate text-lg font-semibold text-text">{title}</h1>
        <Link href="/daily" className={chip}>
          <CalendarDays {...icSm} className="text-accent" />
          Daily challenge
          {unplayed ? (
            <>
              <span aria-hidden="true" className="size-2 rounded-pill bg-accent" />
              <span className="sr-only">(not played today)</span>
            </>
          ) : null}
        </Link>
        <Link href="/profile" className={chip} aria-label={player ? `Profile, level ${player.level}` : 'Profile'}>
          <UserRound {...icSm} className="text-xp" />
          <span className="tabular-nums">{player ? `Level ${player.level}` : 'Profile'}</span>
        </Link>
      </header>
      <div className="flex min-h-0 flex-1">
        {nav}
        <main ref={main} id="main" tabIndex={-1} className="min-w-0 flex-1 overflow-y-auto outline-none">
          {children}
        </main>
      </div>
      <footer className="flex h-12 shrink-0 items-center border-t border-border bg-surface px-4">
        <GamepadHint input="keyboard" items={footerHints} />
      </footer>
    </div>
  );
}
