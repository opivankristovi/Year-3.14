import type { ReactNode } from 'react';
import { Button as AriaButton } from 'react-aria-components';
import { HelpCircle, Lock, type LucideIcon } from 'lucide-react';
import { cn, focusRingData, ic } from './ui';

/* ---------------------------------------------------------------- EmptyState */

export interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description?: string;
  action?: ReactNode;
}

export function EmptyState({ icon: Icon, title, description, action }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center gap-3 px-4 py-8 text-center">
      <span
        aria-hidden="true"
        className="flex size-[120px] items-center justify-center rounded-pill bg-surface-raised text-text-muted"
      >
        <Icon size={48} strokeWidth={1.5} />
      </span>
      <p className="text-base font-semibold text-text">{title}</p>
      {description ? <p className="max-w-xs text-sm text-text-muted">{description}</p> : null}
      {action}
    </div>
  );
}

/* ------------------------------------------------------------------ Skeleton */

export function Skeleton({ variant = 'row' }: { variant?: 'row' | 'tile' | 'table-row' }) {
  const shape =
    variant === 'tile' ? 'h-20 w-full rounded-lg' : variant === 'table-row' ? 'h-10 w-full rounded-sm' : 'h-14 w-full rounded-md';
  return <div aria-hidden="true" className={cn('kt-shimmer bg-surface-raised', shape)} />;
}

/* ------------------------------------------------------------- GamepadHint */

export interface HintItem {
  pad: string;
  key: string;
  label: string;
}

export function GamepadHint({ items, input = 'gamepad' }: { items: HintItem[]; input?: 'gamepad' | 'keyboard' }) {
  return (
    <ul aria-label="Controls" className="flex flex-wrap items-center gap-4 text-sm text-text-muted">
      {items.map((it) => (
        <li key={it.label} className="flex items-center gap-2">
          {input === 'gamepad' ? (
            <span
              aria-hidden="true"
              className="flex size-6 items-center justify-center rounded-pill border border-border-input text-xs font-bold text-text"
            >
              {it.pad}
            </span>
          ) : (
            <kbd className="flex h-6 min-w-6 items-center justify-center rounded-sm border border-border-input px-1.5 text-xs text-text">
              {it.key}
            </kbd>
          )}
          <span>
            <span className="sr-only">{input === 'gamepad' ? `Button ${it.pad}: ` : `Key ${it.key}: `}</span>
            {it.label}
          </span>
        </li>
      ))}
    </ul>
  );
}

/* ---------------------------------------------------------- AchievementTile */

export interface AchievementTileProps {
  state: 'unlocked' | 'locked' | 'hidden';
  title: string;
  description?: string;
  /** Shown when unlocked. */
  date?: string;
  icon: LucideIcon;
  newlyUnlocked?: boolean;
  onPress?: () => void;
}

export function AchievementTile({ state, title, description, date, icon: Icon, newlyUnlocked, onPress }: AchievementTileProps) {
  const hidden = state === 'hidden';
  const unlocked = state === 'unlocked';
  const Art = hidden ? HelpCircle : unlocked ? Icon : Lock;
  return (
    <AriaButton
      onPress={onPress}
      className={cn(
        'flex w-full items-center gap-3 rounded-lg border border-border bg-surface p-3 text-left shadow-card',
        focusRingData,
        'hover:bg-surface-raised',
        newlyUnlocked && 'kt-glow-once text-grade-s',
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          'flex size-14 shrink-0 items-center justify-center rounded-pill',
          unlocked ? 'bg-surface-raised text-grade-s' : 'bg-surface-raised text-text-muted opacity-70',
        )}
      >
        <Art {...ic} size={28} />
      </span>
      <span className="flex min-w-0 flex-col text-text">
        <span className={cn('truncate text-sm font-semibold', !unlocked && 'text-text-muted')}>
          {hidden ? '???' : title}
        </span>
        <span className="sr-only">{hidden ? ' (hidden achievement), ' : unlocked ? ', ' : ', locked: '}</span>
        <span className="text-xs text-text-muted">
          {hidden ? 'Keep playing to find out.' : unlocked ? `Unlocked ${date ?? ''}` : description}
        </span>
      </span>
    </AriaButton>
  );
}
