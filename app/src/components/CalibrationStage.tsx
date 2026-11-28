import { useEffect, useRef, useState } from 'react';
import { cn } from './ui';

export interface CalibrationStageProps {
  /** performance.now() time of the first click, or null when idle. */
  startMs: number | null;
  beatMs: number;
  countIn: number;
  beats: number;
  onTap?: (t: number) => void;
  /** Shown inside the circle when idle or finished. */
  idleLabel?: string;
  finished?: boolean;
}

/**
 * The pulsing circle. Its flash is driven by the same performance.now() clock the clicks were scheduled on, so the eye and the ear
 * agree. Under reduced motion the flash is a brightness change only, with no scaling.
 */
export function CalibrationStage({ startMs, beatMs, countIn, beats, onTap, idleLabel = '–', finished = false }: CalibrationStageProps) {
  const ring = useRef<HTMLSpanElement>(null);
  const core = useRef<HTMLSpanElement>(null);
  const [n, setN] = useState(-1); // index of the current click: 0..countIn-1 is the count-in

  useEffect(() => {
    if (startMs === null) {
      setN(-1);
      return;
    }
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let raf = 0;
    let last = -2;
    const frame = () => {
      const t = performance.now() - startMs;
      const idx = t < 0 ? -1 : Math.min(Math.floor(t / beatMs), countIn + beats - 1);
      if (idx !== last) {
        last = idx;
        setN(idx);
      }
      // 1 at the click, easing to 0 over 40% of the beat.
      const phase = t < 0 ? 0 : (t % beatMs) / beatMs;
      const flash = t < 0 || t > (countIn + beats) * beatMs ? 0 : Math.max(0, 1 - phase / 0.4);
      if (core.current) {
        core.current.style.transform = reduce ? '' : `scale(${1 + 0.12 * flash})`;
        core.current.style.filter = `brightness(${1 + 0.5 * flash})`;
      }
      if (ring.current) {
        ring.current.style.opacity = String(flash * 0.9);
        ring.current.style.transform = reduce ? '' : `scale(${1 + 0.35 * (1 - flash)})`;
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [startMs, beatMs, countIn, beats]);

  const running = startMs !== null && !finished;
  const inCountIn = running && n < countIn;
  const label = !running ? idleLabel : n < 0 ? '…' : inCountIn ? String(countIn - n) : String(n - countIn + 1);

  return (
    <div
      className="relative flex size-44 items-center justify-center self-center select-none"
      onPointerDown={onTap ? (e) => onTap(e.timeStamp) : undefined}
    >
      <span ref={ring} aria-hidden="true" className="absolute inset-0 rounded-pill border-2 border-accent opacity-0" />
      <span
        ref={core}
        aria-hidden="true"
        className={cn(
          'flex size-32 items-center justify-center rounded-pill border-2 text-xl font-bold tabular-nums',
          running ? 'border-accent bg-surface-raised text-text' : 'border-border-input bg-surface-raised text-text-muted',
          finished && 'border-success text-success',
        )}
      >
        {label}
      </span>
      <span className="sr-only">
        {running ? (inCountIn ? 'Count-in' : `Beat ${Math.max(0, n - countIn + 1)} of ${beats}`) : 'Tap area'}
      </span>
    </div>
  );
}
