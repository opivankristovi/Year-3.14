import { useEffect, useMemo, useRef } from 'react';
import type { ChartNote } from '../core';
import { pitchToStaff, rhythmicKind } from '../play/sheet';
import { cn } from './ui';

export interface SheetMusicProps {
  notes: readonly ChartNote[];
  barsMs: readonly number[];
  durationMs: number;
  bpm: number;
  tonic?: number;
  /** Size level 1..3 (S08). */
  size?: 1 | 2 | 3;
  /** True when falling notes are off: renders wrapped multi-line grand-staff systems filling the stage. */
  fullScreen?: boolean;
  getTime: () => number;
  onSeek?: (ms: number) => void;
  className?: string;
}

const TREBLE_LINES = [2, 4, 6, 8, 10];
const BASS_LINES = [-10, -8, -6, -4, -2];
const PX_PER_SEC = 110;
const SYSTEM_MS = 8000;

/**
 * Grand-staff SVG notation view (S08): runs in either a scrolling strip above the falling notes or
 * full-screen wrapped systems when falling notes are turned off.
 */
export function SheetMusic({
  notes,
  barsMs,
  durationMs,
  bpm,
  tonic = 0,
  size = 2,
  fullScreen = false,
  getTime,
  onSeek,
  className,
}: SheetMusicProps) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const playheadRef = useRef<SVGLineElement>(null);

  const stepPx = size === 1 ? 3.5 : size === 2 ? 4.5 : 5.5;
  const trebleMidY = fullScreen ? 68 : size === 1 ? 42 : size === 2 ? 54 : 66;
  const bassMidY = fullScreen ? 156 : size === 1 ? 100 : size === 2 ? 128 : 156;
  const systemHeight = bassMidY + 56;

  const yForStep = (step: number, clef: 'treble' | 'bass') =>
    clef === 'treble' ? trebleMidY - (step - 6) * stepPx : bassMidY - (step + 6) * stepPx;

  const visibleNotes = useMemo(() => notes.filter((n) => n.hand !== 'background'), [notes]);
  const stripWidth = Math.max(800, Math.ceil((Math.max(durationMs, 4000) / 1000) * PX_PER_SEC) + 220);

  // Sync horizontal scroll / playhead at animation frame rate without React re-renders.
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const t = Math.max(0, getTime());
      if (!fullScreen) {
        const x = 90 + (t / 1000) * PX_PER_SEC;
        if (playheadRef.current) {
          playheadRef.current.setAttribute('x1', String(x));
          playheadRef.current.setAttribute('x2', String(x));
        }
        const el = scrollerRef.current;
        if (el) el.scrollLeft = Math.max(0, x - el.clientWidth * 0.25);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [fullScreen, getTime]);

  if (fullScreen) {
    const systems = Math.max(1, Math.ceil(Math.max(1, durationMs) / SYSTEM_MS));
    const sysW = 1100;
    return (
      <div
        role="region"
        aria-label="Sheet music"
        data-sheet-mode="fullscreen"
        className={cn('h-full w-full overflow-y-auto bg-highway-bg p-4', className)}
      >
        <div className="mx-auto flex max-w-6xl flex-col gap-4">
          {Array.from({ length: systems }, (_, sysIdx) => {
            const start = sysIdx * SYSTEM_MS;
            const end = start + SYSTEM_MS;
            const sysNotes = visibleNotes.filter((n) => n.startMs >= start && n.startMs < end);
            const sysBars = barsMs.filter((b) => b >= start && b <= end);
            const xOf = (ms: number) => 70 + ((ms - start) / SYSTEM_MS) * (sysW - 100);
            return (
              <svg
                key={sysIdx}
                viewBox={`0 0 ${sysW} ${systemHeight}`}
                className="w-full rounded-md border border-border bg-surface/60"
                onClick={(e) => {
                  if (!onSeek) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  const frac = Math.max(0, Math.min(1, ((e.clientX - rect.left) / rect.width * sysW - 70) / (sysW - 100)));
                  onSeek(Math.round(start + frac * SYSTEM_MS));
                }}
              >
                {TREBLE_LINES.map((s) => (
                  <line key={`tl-${s}`} x1={40} x2={sysW - 20} y1={yForStep(s, 'treble')} y2={yForStep(s, 'treble')} stroke="var(--kt-color-border)" strokeWidth={1} />
                ))}
                {BASS_LINES.map((s) => (
                  <line key={`bl-${s}`} x1={40} x2={sysW - 20} y1={yForStep(s, 'bass')} y2={yForStep(s, 'bass')} stroke="var(--kt-color-border)" strokeWidth={1} />
                ))}
                <line x1={40} x2={40} y1={yForStep(10, 'treble')} y2={yForStep(-10, 'bass')} stroke="var(--kt-color-text-muted)" strokeWidth={2} />
                <text x={48} y={trebleMidY + 5} fill="var(--kt-color-text-muted)" fontSize={18}>𝄞</text>
                <text x={48} y={bassMidY + 5} fill="var(--kt-color-text-muted)" fontSize={16}>𝄢</text>
                {sysBars.map((b, i) => (
                  <line key={i} x1={xOf(b)} x2={xOf(b)} y1={yForStep(10, 'treble')} y2={yForStep(-10, 'bass')} stroke="var(--kt-color-border)" strokeWidth={1} strokeDasharray="3 3" />
                ))}
                {sysNotes.map((n) => {
                  const pos = pitchToStaff(n.pitch, n.hand, tonic);
                  const cx = xOf(n.startMs);
                  const cy = yForStep(pos.step, pos.clef);
                  const fill = n.hand === 'left' ? 'var(--kt-color-hand-left)' : 'var(--kt-color-hand-right)';
                  const kind = rhythmicKind(n.durMs, bpm);
                  const hollow = kind === 'whole' || kind === 'half';
                  return (
                    <g key={n.id}>
                      {pos.ledgers.map((ls) => (
                        <line key={ls} x1={cx - 8} x2={cx + 8} y1={yForStep(ls, pos.clef)} y2={yForStep(ls, pos.clef)} stroke="var(--kt-color-text-muted)" strokeWidth={1} />
                      ))}
                      {pos.accidental ? (
                        <text x={cx - 12} y={cy + 4} fill={fill} fontSize={11} fontWeight="700">{pos.accidental === '#' ? '♯' : '♭'}</text>
                      ) : null}
                      <ellipse cx={cx} cy={cy} rx={5.5} ry={4} fill={hollow ? 'none' : fill} stroke={fill} strokeWidth={1.8} />
                      {kind !== 'whole' ? (
                        <line x1={cx + 5} x2={cx + 5} y1={cy} y2={cy - 22} stroke={fill} strokeWidth={1.4} />
                      ) : null}
                    </g>
                  );
                })}
              </svg>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div
      ref={scrollerRef}
      role="region"
      aria-label="Sheet music"
      data-sheet-mode="strip"
      data-sheet-size={size}
      className={cn('w-full overflow-x-auto border-b border-border bg-surface/90 backdrop-blur', className)}
      style={{ height: systemHeight }}
    >
      <svg
        width={stripWidth}
        height={systemHeight}
        onClick={(e) => {
          if (!onSeek) return;
          const rect = e.currentTarget.getBoundingClientRect();
          const x = e.clientX - rect.left;
          onSeek(Math.max(0, Math.round(((x - 90) / PX_PER_SEC) * 1000)));
        }}
      >
        {TREBLE_LINES.map((s) => (
          <line key={`tl-${s}`} x1={20} x2={stripWidth - 20} y1={yForStep(s, 'treble')} y2={yForStep(s, 'treble')} stroke="var(--kt-color-border)" strokeWidth={1} />
        ))}
        {BASS_LINES.map((s) => (
          <line key={`bl-${s}`} x1={20} x2={stripWidth - 20} y1={yForStep(s, 'bass')} y2={yForStep(s, 'bass')} stroke="var(--kt-color-border)" strokeWidth={1} />
        ))}
        <text x={28} y={trebleMidY + 5} fill="var(--kt-color-text-muted)" fontSize={18}>𝄞</text>
        <text x={28} y={bassMidY + 5} fill="var(--kt-color-text-muted)" fontSize={16}>𝄢</text>
        {barsMs.map((b, i) => {
          const x = 90 + (b / 1000) * PX_PER_SEC;
          return <line key={i} x1={x} x2={x} y1={yForStep(10, 'treble')} y2={yForStep(-10, 'bass')} stroke="var(--kt-color-border)" strokeWidth={1} strokeDasharray="3 3" />;
        })}
        {visibleNotes.map((n) => {
          const pos = pitchToStaff(n.pitch, n.hand, tonic);
          const cx = 90 + (n.startMs / 1000) * PX_PER_SEC;
          const cy = yForStep(pos.step, pos.clef);
          const fill = n.hand === 'left' ? 'var(--kt-color-hand-left)' : 'var(--kt-color-hand-right)';
          const kind = rhythmicKind(n.durMs, bpm);
          const hollow = kind === 'whole' || kind === 'half';
          return (
            <g key={n.id}>
              {pos.ledgers.map((ls) => (
                <line key={ls} x1={cx - 7} x2={cx + 7} y1={yForStep(ls, pos.clef)} y2={yForStep(ls, pos.clef)} stroke="var(--kt-color-text-muted)" strokeWidth={1} />
              ))}
              {pos.accidental ? (
                <text x={cx - 11} y={cy + 3.5} fill={fill} fontSize={10} fontWeight="700">{pos.accidental === '#' ? '♯' : '♭'}</text>
              ) : null}
              <ellipse cx={cx} cy={cy} rx={5} ry={3.6} fill={hollow ? 'none' : fill} stroke={fill} strokeWidth={1.6} />
              {kind !== 'whole' ? <line x1={cx + 4.5} x2={cx + 4.5} y1={cy} y2={cy - 18} stroke={fill} strokeWidth={1.3} /> : null}
            </g>
          );
        })}
        <line ref={playheadRef} x1={90} x2={90} y1={8} y2={systemHeight - 8} stroke="var(--kt-color-accent)" strokeWidth={2} />
      </svg>
    </div>
  );
}
