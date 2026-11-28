import { Button as AriaButton } from 'react-aria-components';
import { cn, focusRingData } from './ui';

/** Eight stripe tones, mapped onto existing colour tokens until dedicated group tokens exist. */
export type GroupTone = 'all' | 'one' | 'two' | 'three' | 'four' | 'five' | 'six' | 'seven' | 'eight';

const stripe: Record<GroupTone, string> = {
  all: 'bg-text-muted',
  one: 'bg-accent',
  two: 'bg-hand-left',
  three: 'bg-hand-right',
  four: 'bg-judge-perfect',
  five: 'bg-judge-great',
  six: 'bg-judge-good',
  seven: 'bg-xp',
  eight: 'bg-success',
};

export interface GroupTileProps {
  name: string;
  songCount: number;
  /** Average best score, 0 to 100. */
  averageBest: number;
  tone?: GroupTone;
  onPress?: () => void;
}

export function GroupTile({ name, songCount, averageBest, tone = 'one', onPress }: GroupTileProps) {
  const empty = songCount === 0;
  const avg = Math.round(averageBest);
  return (
    <AriaButton
      onPress={onPress}
      className={cn(
        'group relative flex min-h-20 w-full flex-col justify-center gap-2 overflow-hidden rounded-lg bg-surface py-3 pl-5 pr-4 text-left shadow-card',
        'transition-shadow duration-(--kt-motion-base) ease-out',
        'hover:shadow-pop data-[focus-visible]:shadow-pop',
        focusRingData,
      )}
    >
      <span aria-hidden="true" className={cn('absolute inset-y-0 left-0 w-1.5', stripe[tone])} />
      <span className="flex items-baseline justify-between gap-3">
        <span className="truncate text-base font-semibold text-text">{name}</span>
        <span className="sr-only">, </span>
        <span className="shrink-0 text-xs text-text-muted tabular-nums">
          {empty ? 'No songs yet' : `${songCount} ${songCount === 1 ? 'song' : 'songs'}`}
        </span>
      </span>
      <span className="sr-only">{empty ? '' : `, average ${avg}%`}</span>
      <span aria-hidden="true" className="block h-1 w-full overflow-hidden rounded-pill bg-surface-raised">
        <span className="block h-full rounded-pill bg-accent" style={{ width: `${empty ? 0 : avg}%` }} />
      </span>
    </AriaButton>
  );
}
