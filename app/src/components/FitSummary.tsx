import { Link } from 'wouter';
import { ArrowLeftRight, Check, Music2 } from 'lucide-react';
import type { PitchRange } from '../core';
import { FULL_HIGH, FULL_LOW, fitOf, keyCount, keyboardName, rangeText, rangeWithSize, type Keyboard } from '../play/fit';
import { cn, focusRing, icSm } from './ui';

const pct = (midi: number) => Math.max(0, Math.min(100, ((midi - FULL_LOW) / (FULL_HIGH - FULL_LOW + 1)) * 100));

/** Two thin bars on the 88-key scale: where the song sits, where your keyboard sits. The words next to it carry the meaning. */
function RangeBars({ song, keyboard }: { song: PitchRange; keyboard: Keyboard }) {
  const bar = (lo: number, hi: number, tone: string) => (
    <span className="relative block h-2 rounded-pill bg-surface-raised">
      <span className={cn('absolute inset-y-0 rounded-pill', tone)} style={{ left: `${pct(lo)}%`, width: `${Math.max(1.5, pct(hi + 1) - pct(lo))}%` }} />
    </span>
  );
  return (
    <span aria-hidden="true" className="flex flex-col gap-1">
      {bar(song.low, song.high, 'bg-accent')}
      {bar(keyboard.low, keyboard.high, 'bg-text-muted')}
    </span>
  );
}

export interface FitSummaryProps {
  /** The range the player has to hit, or null for a hand with no notes. */
  range: PitchRange | null;
  keyboard: Keyboard;
  /** The player has told us about their keyboard (a connected input, or a size other than 88 keys). */
  hasProfile: boolean;
  /** "right hand", "both hands". */
  handLabel?: string;
  className?: string;
}

/** The song's range against the keyboard from S14, in words and a small bar chart. Shown on S03 and S04. */
export function FitSummary({ range, keyboard, hasProfile, handLabel = 'both hands', className }: FitSummaryProps) {
  if (!range) {
    return (
      <p className={cn('flex items-center gap-2 text-sm text-text-muted', className)}>
        <Music2 {...icSm} />
        No notes for {handLabel}, so there is nothing to fit.
      </p>
    );
  }
  const fit = fitOf(range, keyboard)!;
  const kb = { low: keyboard.low, high: keyboard.high };
  const wider = keyCount(range.low, range.high) > keyCount(keyboard.low, keyboard.high);
  return (
    <div className={cn('flex flex-col gap-2 text-sm', className)} data-testid="fit-summary">
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
        <dt className="text-text-muted">Song range</dt>
        <dd className="tabular-nums text-text">{rangeWithSize(range)}</dd>
        <dt className="text-text-muted">Your keyboard</dt>
        <dd className="tabular-nums text-text">
          {hasProfile ? `${rangeText({ low: kb.low, high: kb.high })}, ${keyboardName(kb)}` : '88 keys (not set)'}
        </dd>
      </dl>
      <RangeBars song={range} keyboard={kb} />
      {fit.fits ? (
        <p className="flex items-center gap-2 text-text">
          <Check {...icSm} className="text-success" />
          {hasProfile ? 'Every note is on your keyboard.' : 'This fits a full piano.'}
        </p>
      ) : (
        <p role="status" className="flex items-start gap-2 text-text">
          <ArrowLeftRight {...icSm} className="mt-0.5 shrink-0 text-warning" />
          <span>
            {hasProfile
              ? `Needs ${fit.need} more ${fit.need === 1 ? 'key' : 'keys'} than you have: ${fit.below ? `${fit.below} below` : ''}${fit.below && fit.above ? ' and ' : ''}${fit.above ? `${fit.above} above` : ''}.`
              : wider
                ? `Wider than a full piano by ${fit.need} ${fit.need === 1 ? 'key' : 'keys'}.`
                : `Reaches ${fit.need} ${fit.need === 1 ? 'key' : 'keys'} past a full piano.`}
          </span>
        </p>
      )}
      {!hasProfile ? (
        <p className="text-text-muted">
          Tell Year-3.14 how many keys you have and it will check every song.{' '}
          <Link href="/settings/devices" className={cn('text-accent underline underline-offset-2', focusRing)}>
            Set my keyboard
          </Link>
        </p>
      ) : null}
    </div>
  );
}
