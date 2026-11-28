import { CalendarDays, Keyboard as KeyboardIcon, TriangleAlert, Usb } from 'lucide-react';
import { Button } from './Button';
import { Slider } from './Controls';
import { GradeBadge } from './Difficulty';
import { EmptyState, Skeleton } from './Feedback';
import { DifficultyPips } from './Difficulty';
import { cn, icSm, type Grade } from './ui';

/* --------------------------------------------------------- CalibrationTapper */

export type CalibrationState = 'idle' | 'running' | 'done' | 'highJitter' | 'noDevice';

export interface CalibrationTapperProps {
  state: CalibrationState;
  /** 1 to 16. */
  beat?: number;
  offsetMs?: number;
  jitterMs?: number;
  nudge?: number;
  onNudge?: (v: number) => void;
}

/** Visual states only. Timing is driven by the parent. */
export function CalibrationTapper({ state, beat = 0, offsetMs, jitterMs, nudge = 0, onNudge }: CalibrationTapperProps) {
  const running = state === 'running';
  const finished = state === 'done' || state === 'highJitter';
  return (
    <div className="flex w-full max-w-md flex-col items-center gap-4 rounded-lg border border-border bg-surface p-6">
      {state === 'noDevice' ? (
        <EmptyState
          icon={Usb}
          title="No keyboard found"
          description="Connect a MIDI keyboard to calibrate, or skip and play with your computer keys."
        />
      ) : (
        <>
          <div className="relative flex size-32 items-center justify-center" aria-hidden="true">
            {running ? (
              <span className="kt-pulse absolute inset-0 rounded-pill border-2 border-accent" />
            ) : null}
            <span
              className={cn(
                'flex size-24 items-center justify-center rounded-pill border-2 text-lg font-bold tabular-nums',
                running ? 'border-accent bg-surface-raised text-text' : 'border-border-input bg-surface-raised text-text-muted',
                finished && 'border-success',
              )}
            >
              {running ? beat : finished ? 'Done' : '–'}
            </span>
          </div>
          <p className="text-base text-text" role="status">
            {state === 'idle'
              ? 'Tap any key on the beat'
              : running
                ? `Beat ${beat} of 16`
                : `Your offset is ${offsetMs ?? 0} ms, jitter ${jitterMs ?? 0} ms.`}
          </p>
          <dl className="grid w-full grid-cols-2 gap-3 text-center">
            <div className="rounded-md bg-surface-raised p-3">
              <dt className="text-xs text-text-muted">Offset</dt>
              <dd className="text-lg text-text tabular-nums">{offsetMs !== undefined ? `${offsetMs} ms` : '–'}</dd>
            </div>
            <div className="rounded-md bg-surface-raised p-3">
              <dt className="text-xs text-text-muted">Jitter</dt>
              <dd className="text-lg text-text tabular-nums">{jitterMs !== undefined ? `${jitterMs} ms` : '–'}</dd>
            </div>
          </dl>
          {state === 'highJitter' ? (
            <p className="flex items-start gap-2 rounded-md border border-warning p-3 text-sm text-warning">
              <TriangleAlert {...icSm} className="mt-0.5 shrink-0" />
              Wireless keyboards add delay, try USB.
            </p>
          ) : null}
          {finished ? (
            <Slider
              label="Fine-tune delay"
              value={nudge}
              onChange={onNudge}
              minValue={-50}
              maxValue={50}
              step={1}
              formatOptions={{ style: 'unit', unit: 'millisecond', unitDisplay: 'long', signDisplay: 'exceptZero' }}
            />
          ) : null}
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------- DailyChallengeCard */

export interface DailyChallengeCardProps {
  state: 'notPlayed' | 'played' | 'offline' | 'loading';
  song?: string;
  difficulty?: number;
  /** For example "6 h 12 min". Computed by the caller from the UTC reset. */
  resetsIn?: string;
  bestGrade?: Grade;
  bestScore?: number;
  /** False when today's song is not on this device. */
  canPlay?: boolean;
  onPlay?: () => void;
}

export function DailyChallengeCard({ state, song, difficulty = 5, resetsIn, bestGrade, bestScore, canPlay = true, onPlay }: DailyChallengeCardProps) {
  if (state === 'loading') {
    return (
      <div className="flex w-full max-w-md flex-col gap-3 rounded-lg border border-border bg-surface p-5" aria-busy="true">
        <Skeleton variant="table-row" />
        <Skeleton variant="row" />
      </div>
    );
  }
  return (
    <section
      aria-label="Daily challenge"
      className="flex w-full max-w-md flex-col gap-3 rounded-lg border border-accent bg-surface-raised p-5 shadow-card"
    >
      <p className="flex items-center gap-2 text-xs uppercase tracking-[.06em] text-text-muted">
        <CalendarDays {...icSm} /> Daily challenge
      </p>
      {state === 'offline' ? (
        <p className="text-sm text-text-muted">Today's challenge needs a connection.</p>
      ) : (
        <>
          <div className="flex items-center justify-between gap-3">
            <p className="truncate text-lg text-text" title={song}>{song}</p>
            <DifficultyPips value={difficulty} />
          </div>
          <p className="text-sm text-text-muted tabular-nums">Resets in {resetsIn}</p>
          {state === 'played' && bestGrade ? (
            <p className="flex items-center gap-2 text-sm text-text">
              Your best today <GradeBadge grade={bestGrade} />
              <span className="tabular-nums text-text-muted">{bestScore} / 100</span>
            </p>
          ) : (
            <p className="text-sm text-text-muted">You have not played this one today.</p>
          )}
        </>
      )}
      <Button size="lg" isDisabled={state === 'offline' || !canPlay} onPress={onPlay}>
        {state === 'played' ? 'Play again' : 'Play'}
      </Button>
    </section>
  );
}

/* ---------------------------------------------------------------- DeviceList */

export interface Device {
  id: string;
  name: string;
  direction: 'input' | 'output';
  /** Live activity: a note was received just now. */
  active?: boolean;
  disconnected?: boolean;
}

export function DeviceList({ devices }: { devices: Device[] }) {
  if (devices.length === 0) {
    return (
      <EmptyState
        icon={KeyboardIcon}
        title="No keyboard found"
        description="Connect a keyboard by USB, or play with your computer keys."
      />
    );
  }
  return (
    <ul aria-label="MIDI devices" className="flex flex-col divide-y divide-border rounded-lg border border-border bg-surface">
      {devices.map((d) => (
        <li key={d.id} className="flex min-h-14 items-center gap-3 px-4">
          <span
            aria-hidden="true"
            className={cn(
              'size-2.5 shrink-0 rounded-pill',
              d.disconnected ? 'bg-danger' : d.active ? 'bg-success shadow-glow text-success' : 'bg-border-input',
            )}
          />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-sm font-semibold text-text">{d.name}</span>
            <span className="text-xs text-text-muted">
              {d.direction === 'input' ? 'Input' : 'Output'}
              {' · '}
              {d.disconnected ? 'Disconnected' : d.active ? 'Receiving notes' : 'Connected'}
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
}
