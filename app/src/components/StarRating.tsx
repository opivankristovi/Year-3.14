import { useState, type KeyboardEvent } from 'react';
import { Star } from 'lucide-react';
import { cn, focusRing } from './ui';

export interface StarRatingProps {
  value: number;
  /** When set, the rating is editable (slider role). */
  onChange?: (value: number) => void;
  label?: string;
}

function Stars({ shown, cell }: { shown: number; cell?: (i: number) => { onClick: () => void; onHover: () => void } }) {
  return (
    <>
      {[1, 2, 3, 4, 5].map((i) => {
        const handlers = cell?.(i);
        const star = (
          <Star
            size={16}
            strokeWidth={1.75}
            aria-hidden="true"
            className={cn(i <= shown ? 'fill-warning text-warning' : 'text-border-input')}
          />
        );
        return handlers ? (
          <span
            key={i}
            onClick={handlers.onClick}
            onMouseEnter={handlers.onHover}
            className="flex h-10 w-10 cursor-pointer items-center justify-center"
          >
            {star}
          </span>
        ) : (
          <span key={i} className="flex">
            {star}
          </span>
        );
      })}
    </>
  );
}

export function StarRating({ value, onChange, label = 'Your rating' }: StarRatingProps) {
  const [hover, setHover] = useState<number | null>(null);
  const v = Math.max(0, Math.min(5, Math.round(value)));

  if (!onChange) {
    return (
      <span role="img" aria-label={`Rated ${v} of 5 stars`} className="inline-flex items-center gap-0.5">
        <Stars shown={v} />
      </span>
    );
  }

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    let next = v;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') next = Math.min(5, v + 1);
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') next = Math.max(0, v - 1);
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = 5;
    else return;
    e.preventDefault();
    onChange(next);
  };

  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={5}
      aria-valuenow={v}
      aria-valuetext={`${v} of 5 stars`}
      onKeyDown={onKeyDown}
      onMouseLeave={() => setHover(null)}
      className={cn('inline-flex items-center rounded-md', focusRing)}
    >
      <Stars
        shown={hover ?? v}
        cell={(i) => ({ onClick: () => onChange(i === v ? 0 : i), onHover: () => setHover(i) })}
      />
    </div>
  );
}
