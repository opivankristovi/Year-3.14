import { cn, type Grade } from './ui';

/** 1 to 10 shown as 5 pips; odd values fill half a pip. */
export function DifficultyPips({ value }: { value: number }) {
  const v = Math.max(1, Math.min(10, Math.round(value)));
  return (
    <span role="img" aria-label={`Difficulty ${v} of 10`} className="inline-flex items-center gap-1">
      {[0, 1, 2, 3, 4].map((i) => {
        const fill = Math.max(0, Math.min(2, v - i * 2)) / 2;
        return (
          <span
            key={i}
            aria-hidden="true"
            className="relative size-2.5 overflow-hidden rounded-pill bg-surface-raised border border-border-input"
          >
            <span className="absolute inset-y-0 left-0 bg-accent" style={{ width: `${fill * 100}%` }} />
          </span>
        );
      })}
    </span>
  );
}

const tier: Record<Exclude<Grade, 'S'>, string> = {
  A: 'border-success',
  B: 'border-accent',
  C: 'border-border-input',
  D: 'border-border',
};

export function GradeBadge({ grade, size = 'sm' }: { grade: Grade; size?: 'sm' | 'xl' }) {
  const label = `Grade ${grade}`;
  if (size === 'xl') {
    return (
      <span
        role="img"
        aria-label={label}
        className={cn(
          'inline-flex items-center justify-center rounded-lg border-4 bg-surface-raised px-6 text-grade tabular-nums',
          grade === 'S' ? 'border-grade-s text-grade-s' : cn('text-text', tier[grade]),
        )}
      >
        {grade}
      </span>
    );
  }
  return (
    <span
      role="img"
      aria-label={label}
      className={cn(
        'inline-flex size-8 items-center justify-center rounded-md border-2 text-sm font-bold',
        grade === 'S'
          ? 'border-grade-s bg-surface-raised text-grade-s'
          : cn('bg-surface-raised text-text', tier[grade]),
      )}
    >
      {grade}
    </span>
  );
}
