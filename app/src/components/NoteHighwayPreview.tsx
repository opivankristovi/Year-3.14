import { Keyboard, keyGeometry, type KeyMark } from './Keyboard';
import { cn, type Hand } from './ui';

export interface PreviewNote {
  midi: number;
  /** Distance above the hit line in px (top edge of the note). */
  y: number;
  length: number;
  hand: Hand | 'background';
  finger?: number;
  /** Currently in the hit window: outline glow. */
  inWindow?: boolean;
}

export interface NoteHighwayPreviewProps {
  from?: number;
  to?: number;
  notes: PreviewNote[];
  height?: number;
  keyHeight?: number;
}

const fill = { left: 'bg-hand-left', right: 'bg-hand-right', background: 'bg-hand-background' } as const;
const glow = { left: 'text-hand-left', right: 'text-hand-right', background: 'text-hand-background' } as const;

/** Static illustration only: absolutely positioned rects, no animation loop. */
export function NoteHighwayPreview({
  from = 48,
  to = 72,
  notes,
  height = 260,
  keyHeight = 120,
}: NoteHighwayPreviewProps) {
  const { keys, whiteWidth, whites } = keyGeometry(from, to);
  const byMidi = new Map(keys.map((k) => [k.midi, k]));
  const laneEdges = whites.map((m, i) => ({ m, i })).filter(({ m }) => m % 12 === 0 || m % 12 === 5);
  const states: Record<number, KeyMark> = {};
  for (const n of notes) {
    if (n.inWindow && n.hand !== 'background') states[n.midi] = { state: 'target', hand: n.hand };
  }
  return (
    <div className="w-full overflow-hidden rounded-lg" aria-hidden="true">
      <div className="relative w-full bg-highway-bg" style={{ height }}>
        {laneEdges.map(({ m, i }) => (
          <span key={m} className="absolute inset-y-0 w-px bg-highway-lane" style={{ left: `${i * whiteWidth}%` }} />
        ))}
        {notes.map((n, i) => {
          const g = byMidi.get(n.midi);
          if (!g) return null;
          const pad = g.black ? 0 : g.width * 0.08;
          return (
            <span
              key={i}
              className={cn(
                'absolute flex items-start justify-center rounded-sm pt-1 text-xs font-bold',
                fill[n.hand],
                n.inWindow && cn('shadow-glow', n.hand !== 'background' && glow[n.hand]),
              )}
              style={{
                left: `${g.left + pad}%`,
                width: `${g.width - pad * 2}%`,
                bottom: n.y,
                height: n.length,
              }}
            >
              <span className="text-on-note">{n.finger}</span>
            </span>
          );
        })}
        <span className="absolute inset-x-0 bottom-0 h-0.5 bg-accent" />
      </div>
      <Keyboard from={from} to={to} height={keyHeight} states={states} />
    </div>
  );
}
