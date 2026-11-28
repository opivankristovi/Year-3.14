import { Radio, RadioGroup } from 'react-aria-components';
import { Check, Eye, Hand as HandIcon, Lock, Minus, Plus, TriangleAlert } from 'lucide-react';
import { cn, focusRing, focusRingData, ic, icSm, type Hand } from './ui';

/* ---------------------------------------------------------------- ModePicker */

export type PlayMode = 'practice' | 'rhythm' | 'performance';

const modes: { id: PlayMode; title: string; text: string }[] = [
  { id: 'practice', title: 'Practice', text: 'The song waits for you to find each note.' },
  { id: 'rhythm', title: 'Rhythm', text: 'Keeps time without you. Unranked if speed is not 100%.' },
  { id: 'performance', title: 'Performance', text: 'Full tempo, scored and ranked.' },
];

export interface ModePickerProps {
  value: PlayMode;
  onChange: (mode: PlayMode) => void;
  locked?: PlayMode[];
}

export function ModePicker({ value, onChange, locked = [] }: ModePickerProps) {
  return (
    <RadioGroup
      aria-label="Play mode"
      value={value}
      onChange={(v) => onChange(v as PlayMode)}
      orientation="horizontal"
      className="grid gap-3 sm:grid-cols-3"
    >
      {modes.map((m) => {
        const isLocked = locked.includes(m.id);
        return (
          <Radio
            key={m.id}
            value={m.id}
            isDisabled={isLocked}
            className={({ isSelected }) =>
              cn(
                'relative flex min-h-24 cursor-pointer flex-col gap-1 rounded-lg border-2 bg-surface p-4 shadow-card',
                'transition-colors duration-(--kt-motion-fast) ease-out',
                focusRingData,
                isSelected ? 'border-accent bg-surface-raised' : 'border-border hover:bg-surface-raised',
                isLocked && 'cursor-not-allowed opacity-40',
              )
            }
          >
            {({ isSelected }) => (
              <>
                <span className="flex items-center justify-between text-base font-semibold text-text">
                  {m.title}
                  {isLocked ? (
                    <Lock {...icSm} className="text-text-muted" />
                  ) : isSelected ? (
                    <Check {...ic} className="text-accent" />
                  ) : null}
                </span>
                <span className="text-sm text-text-muted">{m.text}</span>
              </>
            )}
          </Radio>
        );
      })}
    </RadioGroup>
  );
}

/* ---------------------------------------------------------------- HandPicker */

export type HandChoice = 'left' | 'right' | 'both' | 'watch';

const handOptions: { id: HandChoice; label: string }[] = [
  { id: 'left', label: 'Left' },
  { id: 'right', label: 'Right' },
  { id: 'both', label: 'Both' },
  { id: 'watch', label: 'Watch' },
];

function HandGlyph({ hand }: { hand: Hand }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex items-center gap-0.5 text-xs font-bold',
        hand === 'left' ? 'text-hand-left' : 'text-hand-right',
      )}
    >
      <HandIcon {...icSm} className={hand === 'left' ? '-scale-x-100' : ''} />
      {hand === 'left' ? 'L' : 'R'}
    </span>
  );
}

export interface HandPickerProps {
  value: HandChoice;
  onChange: (v: HandChoice) => void;
  /** Option id to the reason it cannot be chosen. */
  unavailable?: Partial<Record<HandChoice, string>>;
}

export function HandPicker({ value, onChange, unavailable = {} }: HandPickerProps) {
  return (
    <RadioGroup
      aria-label="Which hand"
      value={value}
      onChange={(v) => onChange(v as HandChoice)}
      orientation="horizontal"
      className="grid grid-cols-2 gap-3 sm:grid-cols-4"
    >
      {handOptions.map((o) => {
        const reason = unavailable[o.id];
        return (
          <Radio
            key={o.id}
            value={o.id}
            isDisabled={!!reason}
            className={({ isSelected }) =>
              cn(
                'relative flex min-h-16 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border-2 bg-surface px-3 py-2 text-center',
                focusRingData,
                isSelected ? 'border-accent bg-surface-raised' : 'border-border hover:bg-surface-raised',
                reason && 'cursor-not-allowed opacity-40',
              )
            }
          >
            <span className="flex items-center gap-2 text-sm font-semibold text-text">
              {o.id === 'left' ? <HandGlyph hand="left" /> : null}
              {o.id === 'right' ? <HandGlyph hand="right" /> : null}
              {o.id === 'both' ? (
                <>
                  <HandGlyph hand="left" />
                  <HandGlyph hand="right" />
                </>
              ) : null}
              {o.id === 'watch' ? <Eye {...icSm} className="text-text-muted" /> : null}
              {o.label}
            </span>
            {reason ? <span className="text-xs text-text-muted">{reason}</span> : null}
          </Radio>
        );
      })}
    </RadioGroup>
  );
}

/* --------------------------------------------------------------- SpeedStepper */

const MIN = 25;
const MAX = 150;
const STEP = 5;

export interface SpeedStepperProps {
  value: number;
  onChange: (v: number) => void;
  /** True when the chosen mode is ranked; shows the unranked chip when speed is not 100. */
  ranked?: boolean;
  presets?: number[];
  /** One slim row for toolbars: no presets, no unranked chip. */
  compact?: boolean;
}

export function SpeedStepper({ value, onChange, ranked = false, presets = [50, 75, 100], compact = false }: SpeedStepperProps) {
  const clamp = (n: number) => Math.max(MIN, Math.min(MAX, n));
  const step = (d: number) => onChange(clamp(value + d));
  const stepBtn = cn(compact ? 'size-8' : 'size-10', 'inline-flex items-center justify-center rounded-md border border-border bg-surface-raised text-text hover:brightness-[1.08] aria-disabled:opacity-40 aria-disabled:cursor-not-allowed aria-disabled:hover:brightness-100');
  return (
    <div role="group" aria-label="Speed" className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <button
          type="button"
          aria-label="Slower by 5 percent"
          aria-disabled={value <= MIN}
          onClick={() => {
            if (value > MIN) step(-STEP);
          }}
          className={cn(stepBtn, focusRing)}
        >
          <Minus {...ic} />
        </button>
        <div
          role="spinbutton"
          tabIndex={0}
          aria-label="Speed"
          aria-valuemin={MIN}
          aria-valuemax={MAX}
          aria-valuenow={value}
          aria-valuetext={`${value} percent speed`}
          onKeyDown={(e) => {
            if (e.key === 'ArrowUp' || e.key === 'ArrowRight') step(STEP);
            else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') step(-STEP);
            else if (e.key === 'PageUp') step(25);
            else if (e.key === 'PageDown') step(-25);
            else if (e.key === 'Home') onChange(MIN);
            else if (e.key === 'End') onChange(MAX);
            else return;
            e.preventDefault();
          }}
          className={cn(
            'flex w-20 items-center justify-center rounded-md bg-surface font-semibold text-text tabular-nums',
            compact ? 'h-8 text-sm' : 'h-10 text-base',
            focusRing,
          )}
        >
          {value}%
        </div>
        <button
          type="button"
          aria-label="Faster by 5 percent"
          aria-disabled={value >= MAX}
          onClick={() => {
            if (value < MAX) step(STEP);
          }}
          className={cn(stepBtn, focusRing)}
        >
          <Plus {...ic} />
        </button>
        {!compact && ranked && value !== 100 ? (
          <span className="inline-flex items-center gap-1 rounded-pill border border-warning px-3 py-1 text-xs text-warning">
            <TriangleAlert {...icSm} />
            Unranked at this speed
          </span>
        ) : null}
      </div>
      <div className={cn('flex gap-2', compact && 'hidden')}>
        {presets.map((p) => (
          <button
            key={p}
            type="button"
            aria-pressed={value === p}
            onClick={() => onChange(p)}
            className={cn(
              'h-10 min-w-14 rounded-pill border px-3 text-sm tabular-nums',
              focusRing,
              value === p
                ? 'border-accent bg-surface-raised text-text'
                : 'border-border text-text-muted hover:bg-surface-raised hover:text-text',
            )}
          >
            {p}%
          </button>
        ))}
      </div>
    </div>
  );
}
