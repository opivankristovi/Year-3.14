import { useEffect, useRef } from 'react';
import { cn, focusRing } from './ui';

export interface TimelineBookmark {
  id: string;
  ms: number;
  label?: string | null;
}

export interface TimelineProps {
  durationMs: number;
  /** Bar-line times; the length of a bar sets the keyboard step. */
  barsMs: number[];
  /** Current song time. Read in the component's own animation frame, so the parent never re-renders to move the playhead. */
  getTime: () => number;
  onSeek: (ms: number) => void;
  bookmarks?: TimelineBookmark[];
  /** The loop region, drawn as a band with a handle at each end. */
  loop?: { startMs: number; endMs: number } | null;
  /** Dim the band when the loop is switched off. */
  loopOn?: boolean;
  onLoopChange?: (loop: { startMs: number; endMs: number }) => void;
}

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
const clock = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/**
 * Scrubber along the top edge: a 4 px strip that grows to 12 px under the pointer. Click or drag to seek. It is a slider:
 * arrows move one bar, PageUp / PageDown eight bars. The loop handles are two more sliders.
 */
export function Timeline({ durationMs, barsMs, getTime, onSeek, bookmarks = [], loop, loopOn = true, onLoopChange }: TimelineProps) {
  const root = useRef<HTMLDivElement>(null);
  const fill = useRef<HTMLDivElement>(null);
  const slider = useRef<HTMLDivElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const live = useRef({ getTime, onSeek, durationMs, loop, onLoopChange });
  live.current = { getTime, onSeek, durationMs, loop, onLoopChange };
  const barMs = barsMs.length > 1 ? barsMs[1]! - barsMs[0]! : 2000;

  const syncDom = (tRaw: number) => {
    const d = live.current.durationMs;
    const t = clamp(tRaw, 0, d);
    if (fill.current) fill.current.style.transform = `scaleX(${d ? t / d : 0})`;
    if (slider.current) {
      const bar = Math.min(barsMs.length, Math.max(1, Math.floor(t / barMs) + 1));
      slider.current.setAttribute('aria-valuenow', String(Math.round(t)));
      slider.current.setAttribute('aria-valuetext', `Bar ${bar} of ${barsMs.length}, ${clock(t)}`);
    }
  };

  // Move the fill and refresh the slider value by touching the DOM directly: nothing here is React state.
  useEffect(() => {
    let raf = 0;
    let last = 0;
    const loopFrame = (now: number) => {
      const { getTime: get, durationMs: d } = live.current;
      const t = clamp(get(), 0, d);
      if (fill.current) fill.current.style.transform = `scaleX(${d ? t / d : 0})`;
      if (slider.current && now - last > 250) {
        last = now;
        const bar = Math.min(barsMs.length, Math.max(1, Math.floor(t / barMs) + 1));
        slider.current.setAttribute('aria-valuenow', String(Math.round(t)));
        slider.current.setAttribute('aria-valuetext', `Bar ${bar} of ${barsMs.length}, ${clock(t)}`);
      }
      raf = requestAnimationFrame(loopFrame);
    };
    raf = requestAnimationFrame(loopFrame);
    return () => cancelAnimationFrame(raf);
  }, [barMs, barsMs.length]);

  const msAt = (clientX: number) => {
    const r = root.current!.getBoundingClientRect();
    return clamp(((clientX - r.left) / r.width) * live.current.durationMs, 0, live.current.durationMs);
  };

  const showTip = (clientX: number) => {
    const el = tip.current;
    if (!el || !root.current) return;
    const r = root.current.getBoundingClientRect();
    el.style.display = 'block';
    el.style.left = `${clamp(clientX - r.left, 24, r.width - 24)}px`;
    el.textContent = clock(msAt(clientX));
  };

  const step = (dir: 1 | -1, bars: number) => {
    const cur = clamp(live.current.getTime(), 0, live.current.durationMs);
    const next = clamp(cur + dir * bars * barMs, 0, live.current.durationMs);
    live.current.onSeek(next);
    syncDom(next);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    let handled = true;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') step(-1, 1);
    else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') step(1, 1);
    else if (e.key === 'PageUp') step(1, 8);
    else if (e.key === 'PageDown') step(-1, 8);
    else if (e.key === 'Home') {
      live.current.onSeek(0);
      syncDom(0);
    } else if (e.key === 'End') {
      live.current.onSeek(live.current.durationMs);
      syncDom(live.current.durationMs);
    } else handled = false;
    if (handled) {
      e.preventDefault();
      e.stopPropagation(); // the screen's own Left/Right seek must not also run
    }
  };

  const pct = (ms: number) => `${(clamp(ms, 0, durationMs) / (durationMs || 1)) * 100}%`;

  const handle = (kind: 'start' | 'end') => {
    if (!loop || !onLoopChange) return null;
    const value = kind === 'start' ? loop.startMs : loop.endMs;
    const move = (ms: number) => {
      const l = live.current.loop!;
      const min = 250;
      if (kind === 'start') onLoopChange({ startMs: clamp(ms, 0, l.endMs - min), endMs: l.endMs });
      else onLoopChange({ startMs: l.startMs, endMs: clamp(ms, l.startMs + min, live.current.durationMs) });
    };
    return (
      <div
        role="slider"
        tabIndex={0}
        aria-label={kind === 'start' ? 'Loop start' : 'Loop end'}
        aria-orientation="horizontal"
        aria-valuemin={0}
        aria-valuemax={durationMs}
        aria-valuenow={Math.round(value)}
        aria-valuetext={clock(value)}
        onPointerDown={(e) => {
          e.stopPropagation();
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) move(msAt(e.clientX));
        }}
        onKeyDown={(e) => {
          const dir = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : 0;
          if (!dir) return;
          e.preventDefault();
          e.stopPropagation();
          move(value + dir * barMs);
        }}
        className={cn(
          'absolute top-1/2 z-10 h-4 w-2 -translate-x-1/2 -translate-y-1/2 cursor-ew-resize rounded-sm bg-accent',
          focusRing,
        )}
        style={{ left: pct(value) }}
      />
    );
  };

  return (
    <div
      ref={root}
      className="group absolute inset-x-0 top-0 z-20 h-4 select-none"
      onPointerLeave={() => {
        if (tip.current && !dragging.current) tip.current.style.display = 'none';
      }}
      onPointerMove={(e) => {
        showTip(e.clientX);
        if (dragging.current) {
          const ms = msAt(e.clientX);
          live.current.onSeek(ms);
          syncDom(ms);
        }
      }}
    >
      <div
        ref={slider}
        role="slider"
        tabIndex={0}
        aria-label="Song position"
        aria-orientation="horizontal"
        aria-valuemin={0}
        aria-valuemax={Math.round(durationMs)}
        aria-valuenow={0}
        onKeyDown={onKeyDown}
        onPointerDown={(e) => {
          dragging.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          const ms = msAt(e.clientX);
          live.current.onSeek(ms);
          syncDom(ms);
        }}
        onPointerUp={(e) => {
          dragging.current = false;
          e.currentTarget.releasePointerCapture(e.pointerId);
          if (tip.current) tip.current.style.display = 'none';
        }}
        onPointerCancel={() => {
          dragging.current = false;
        }}
        className={cn('absolute inset-0 cursor-pointer', focusRing)}
      >
        <div
          className={cn(
            'absolute inset-x-0 top-0 h-1 overflow-hidden bg-surface-raised transition-[height] duration-(--kt-motion-fast)',
            'group-hover:h-3 group-focus-within:h-3',
          )}
        >
          {loop ? (
            <div
              aria-hidden="true"
              className={cn('absolute inset-y-0 bg-accent', loopOn ? 'opacity-30' : 'opacity-10')}
              style={{ left: pct(loop.startMs), width: `${((loop.endMs - loop.startMs) / (durationMs || 1)) * 100}%` }}
            />
          ) : null}
          <div ref={fill} aria-hidden="true" className="h-full w-full origin-left bg-accent" style={{ transform: 'scaleX(0)' }} />
          {bookmarks.map((b) => (
            <span
              key={b.id}
              aria-hidden="true"
              title={b.label ?? 'Bookmark'}
              className="absolute inset-y-0 w-0.5 bg-text"
              style={{ left: pct(b.ms) }}
            />
          ))}
        </div>
      </div>
      {handle('start')}
      {handle('end')}
      <div
        ref={tip}
        aria-hidden="true"
        className="pointer-events-none absolute top-5 hidden -translate-x-1/2 rounded-md border border-border bg-surface-raised px-2 py-0.5 text-xs tabular-nums text-text shadow-pop"
      />
    </div>
  );
}
