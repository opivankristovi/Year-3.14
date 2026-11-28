import { ToggleButton, ToggleButtonGroup } from 'react-aria-components';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { cn, focusRingData, icSm } from './ui';

export type SortKey = 'points' | 'title' | 'lastPlayed' | 'playCount' | 'rating' | 'difficulty';
export type SortDir = 'asc' | 'desc';

const keys: { key: SortKey; label: string; asc: string; desc: string }[] = [
  { key: 'points', label: 'Points', asc: 'low to high', desc: 'high to low' },
  { key: 'title', label: 'Title', asc: 'A to Z', desc: 'Z to A' },
  { key: 'lastPlayed', label: 'Last played', asc: 'oldest first', desc: 'newest first' },
  { key: 'playCount', label: 'Play count', asc: 'fewest first', desc: 'most first' },
  { key: 'rating', label: 'Rating', asc: 'lowest first', desc: 'highest first' },
  { key: 'difficulty', label: 'Difficulty', asc: 'easiest first', desc: 'hardest first' },
];

export interface SortBarProps {
  sortKey: SortKey;
  direction: SortDir;
  onChange: (key: SortKey, direction: SortDir) => void;
}

/** Radio group. Pressing the active key flips its direction. */
export function SortBar({ sortKey, direction, onChange }: SortBarProps) {
  return (
    <ToggleButtonGroup
      aria-label="Sort songs by"
      selectionMode="single"
      disallowEmptySelection
      selectedKeys={[sortKey]}
      onSelectionChange={() => {}}
      className="flex flex-wrap gap-1"
    >
      {keys.map((k) => {
        const active = k.key === sortKey;
        return (
          <ToggleButton
            key={k.key}
            id={k.key}
            aria-label={active ? `${k.label}, ${direction === 'asc' ? k.asc : k.desc}` : k.label}
            onPress={() => onChange(k.key, active ? (direction === 'asc' ? 'desc' : 'asc') : 'asc')}
            className={({ isSelected }) =>
              cn(
                'inline-flex h-10 items-center gap-1 rounded-pill border px-4 text-sm',
                'transition-colors duration-(--kt-motion-fast) ease-out',
                focusRingData,
                isSelected
                  ? 'border-accent bg-surface-raised text-text'
                  : 'border-border bg-transparent text-text-muted hover:bg-surface-raised hover:text-text',
              )
            }
          >
            {k.label}
            {active ? direction === 'asc' ? <ChevronUp {...icSm} /> : <ChevronDown {...icSm} /> : null}
          </ToggleButton>
        );
      })}
    </ToggleButtonGroup>
  );
}
