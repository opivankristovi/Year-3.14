import { useEffect, useState } from 'react';
import { cn, judgeText, judgeLabel, type JudgeKind } from './ui';

/* -------------------------------------------------------------- JudgmentText */

export interface JudgmentTextProps {
  kind: JudgeKind;
  timing?: 'early' | 'late';
  /** Play appear, hold and fade. Static when false. Change `playKey` to replay. */
  animate?: boolean;
  playKey?: number | string;
}

export function JudgmentText({ kind, timing, animate = false, playKey }: JudgmentTextProps) {
  return (
    <span
      key={playKey}
      className={cn('inline-flex flex-col items-center leading-none', animate && 'kt-judge')}
    >
      <span className={cn('text-lg font-extrabold uppercase tracking-[.06em]', judgeText[kind])}>
        {judgeLabel[kind]}
      </span>
      {timing ? (
        <span className="mt-1 text-xs capitalize text-text-muted">{timing}</span>
      ) : (
        <span className="mt-1 text-xs" aria-hidden="true">
          &nbsp;
        </span>
      )}
    </span>
  );
}

/* ----------------------------------------------------------------------- HUD */

export interface HudProps {
  score: number;
  combo: number;
  /** 1 to 4. */
  multiplier: number;
  /** 0 to 100. */
  accuracy: number;
  /** 0 to 1. */
  progress: number;
  mode?: 'rhythm' | 'practice';
  waitingFor?: string;
  /** Combo just hit 50 or 100: pop. */
  milestone?: boolean;
  /** Combo just broke: shake and fade out the old number. */
  broken?: boolean;
  /** The combo that was just lost. Shown shaking and fading while `broken` (10 or more). */
  brokenFrom?: number;
}

export function Hud({
  score,
  combo,
  multiplier,
  accuracy,
  progress,
  mode = 'rhythm',
  waitingFor,
  milestone,
  broken,
  brokenFrom,
}: HudProps) {
  const practice = mode === 'practice';
  const breaking = !!broken && brokenFrom !== undefined && brokenFrom >= 10;
  const shown = breaking ? brokenFrom : combo;
  return (
    <div className="flex w-72 flex-col items-end gap-2 rounded-lg bg-highway-bg p-4 text-text">
      <div className="text-xs uppercase tracking-[.06em] text-text-muted">Score</div>
      <div className="text-display tabular-nums">{score.toLocaleString('en-US')}</div>
      {practice ? (
        <p className="text-base text-text-muted">Waiting for {waitingFor ?? 'C4'}</p>
      ) : (
        <>
          <div className="flex min-h-14 items-center gap-3" aria-hidden={shown < 10 || breaking}>
            {shown >= 10 ? (
              <>
                <span
                  className={cn(
                    'rounded-pill bg-surface-raised px-2 py-0.5 text-sm font-semibold tabular-nums',
                    multiplier > 1 ? 'text-accent' : 'text-text-muted',
                    breaking && 'kt-shake',
                  )}
                >
                  ×{multiplier}
                </span>
                <span
                  key={breaking ? `b${brokenFrom}` : milestone ? `m${combo}` : 'c'}
                  className={cn('text-hud tabular-nums', milestone && !breaking && 'kt-pop', breaking && 'kt-shake')}
                >
                  {shown}
                </span>
              </>
            ) : null}
          </div>
          <div className="text-sm text-text-muted tabular-nums">Accuracy {accuracy.toFixed(1)}%</div>
        </>
      )}
      <div
        role="progressbar"
        aria-label="Song progress"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(progress * 100)}
        className="h-1 w-full overflow-hidden rounded-pill bg-surface-raised"
      >
        <div className="h-full bg-accent" style={{ width: `${progress * 100}%` }} />
      </div>
    </div>
  );
}

/* --------------------------------------------------------------------- XpBar */

export interface XpBarProps {
  level: number;
  /** 0 to 1, fill before the gain. */
  progress: number;
  /** 0 to 1, size of the gain segment. */
  gain?: number;
  gainLabel?: string;
  state?: 'idle' | 'gaining' | 'levelUp';
}

export function XpBar({ level, progress, gain = 0, gainLabel, state = 'idle' }: XpBarProps) {
  const total = Math.min(1, progress + gain);
  const animating = state === 'gaining' || state === 'levelUp';
  // Render at the old value first, then move to the new total after mount so the width transition runs.
  const [reached, setReached] = useState(!animating);
  useEffect(() => {
    if (!animating) {
      setReached(true);
      return;
    }
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => setReached(true));
    });
    return () => {
      cancelAnimationFrame(outer);
      cancelAnimationFrame(inner);
    };
  }, [animating]);
  return (
    <div className="flex items-center gap-3">
      <span
        className={cn(
          'flex h-8 min-w-12 items-center justify-center rounded-pill px-3 text-sm font-bold tabular-nums',
          state === 'levelUp' ? 'bg-xp text-on-note kt-pop' : 'bg-surface-raised text-text',
        )}
      >
        Lv {level}
      </span>
      <div
        role="progressbar"
        aria-label="Experience"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(total * 100)}
        className="relative h-2 flex-1 overflow-hidden rounded-pill bg-surface-raised"
      >
        <div
          className="absolute inset-y-0 left-0 rounded-pill bg-xp opacity-50"
          style={{ width: `${total * 100}%`, transition: 'width var(--kt-motion-slow) var(--kt-motion-ease)' }}
        />
        <div
          className="absolute inset-y-0 left-0 rounded-pill bg-xp"
          style={{
            width: `${(animating && reached ? total : progress) * 100}%`,
            transition: 'width var(--kt-motion-slow) var(--kt-motion-ease)',
          }}
        />
      </div>
      {gainLabel ? <span className="text-sm font-semibold text-xp tabular-nums">{gainLabel}</span> : null}
      {state === 'levelUp' ? <span className="sr-only">Level up</span> : null}
    </div>
  );
}
