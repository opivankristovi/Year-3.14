import { Label, Radio, RadioGroup } from 'react-aria-components';
import { Copy, Drum, Music2, Scissors, Zap } from 'lucide-react';
import { Link } from 'wouter';
import type { PartHand, SongPart } from '../core';
import { IconButton } from './Button';
import { ColourSwatchPicker } from './ColourSwatchPicker';
import { PopoverMenu } from './Controls';
import { Toggle } from './Controls';
import { InstrumentPicker } from './InstrumentPicker';
import { cn, icSm } from './ui';

export const HAND_LABEL: Record<PartHand, string> = { left: 'Left', right: 'Right', background: 'Background', custom: 'Custom' };
const HANDS: PartHand[] = ['left', 'right', 'background', 'custom'];

const handDot: Record<PartHand, string> = {
  left: 'bg-hand-left',
  right: 'bg-hand-right',
  background: 'bg-hand-background',
  custom: 'bg-accent',
};

export interface PartBoxProps {
  part: SongPart;
  /** 1-based position shown when the part has no name. */
  position: number;
  /** Other parts a copy can go to. */
  copyTargets: { index: number; label: string }[];
  /** Route of the split screen for this part. */
  splitHref: string;
  onChange: (patch: Partial<SongPart>) => void;
  onCopyTo: (target: number | 'all') => void;
  onReset: () => void;
  /** True when the part differs from its defaults (enables the reset button). */
  modified?: boolean;
}

export const partTitle = (p: Pick<SongPart, 'name'>, position: number) => p.name?.trim() || `Part ${position}`;

/** One box per MIDI part: name, note count, instrument, hand, colour, sound on/off, copy and reset. */
export function PartBox({ part, position, copyTargets, splitHref, onChange, onCopyTo, onReset, modified = true }: PartBoxProps) {
  const title = partTitle(part, position);
  const copyItems = [
    ...copyTargets.map((t) => ({ id: String(t.index), label: t.label })),
    ...(copyTargets.length > 1 ? [{ id: 'all', label: 'All parts' }] : []),
  ];
  return (
    <section
      aria-label={`Part ${position}: ${title}`}
      className={cn(
        'flex min-w-0 flex-col gap-4 rounded-lg border bg-surface p-4',
        part.colour === 'hidden' ? 'border-dashed border-border' : 'border-border',
      )}
    >
      <header className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-md bg-surface-raised text-text-muted"
        >
          {part.isDrums ? <Drum {...icSm} /> : <Music2 {...icSm} />}
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-base font-semibold text-text" title={title}>
            {title}
          </h3>
          <p className="text-xs text-text-muted tabular-nums">
            {part.noteCount === 1 ? '1 note' : `${part.noteCount.toLocaleString('en')} notes`}
            {part.isDrums ? ' · drums' : ''}
          </p>
        </div>
        <PopoverMenu
          ariaLabel={`Copy settings from ${title} to…`}
          triggerIcon={Copy}
          items={copyItems}
          onAction={(id) => onCopyTo(id === 'all' ? 'all' : Number(id))}
        />
        <IconButton
          icon={Zap}
          aria-label={`Reset ${title} to defaults`}
          tooltip="Reset to defaults"
          isDisabled={!modified}
          onPress={onReset}
        />
      </header>

      <InstrumentPicker
        value={part.program}
        onChange={(program) => onChange({ program })}
        label="Instrument"
        isDisabled={part.isDrums}
        disabledText="Drum kit"
      />

      <RadioGroup
        value={part.hand}
        onChange={(v) => onChange({ hand: v as PartHand })}
        orientation="horizontal"
        className="flex flex-col gap-1"
      >
        <Label className="text-sm text-text">Hand</Label>
        <div className="flex flex-wrap gap-2">
          {HANDS.map((h) => (
            <Radio
              key={h}
              value={h}
              className={cn(
                'relative inline-flex h-9 cursor-pointer items-center gap-2 rounded-pill border border-border bg-surface-raised px-3 text-sm text-text',
                'data-[selected]:border-accent data-[selected]:text-accent',
                'data-[focus-visible]:ring-2 data-[focus-visible]:ring-accent data-[focus-visible]:ring-offset-2 data-[focus-visible]:ring-offset-bg',
              )}
            >
              <span aria-hidden="true" className={cn('pointer-events-none size-2.5 rounded-pill', handDot[h])} />
              {HAND_LABEL[h]}
            </Radio>
          ))}
        </div>
      </RadioGroup>

      {part.hand === 'custom' ? (
        <p className="text-sm text-text-muted">
          Both hands share this part.{' '}
          <Link
            href={splitHref}
            className="inline-flex items-center gap-1 font-semibold text-accent underline underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
          >
            <Scissors {...icSm} />
            Split this part…
          </Link>
        </p>
      ) : null}

      <ColourSwatchPicker value={part.colour} onChange={(colour) => onChange({ colour })} hand={part.hand} />

      <Toggle label={part.sounded ? 'Sound on' : 'Sound off (muted)'} isSelected={part.sounded} onChange={(sounded) => onChange({ sounded })} />
    </section>
  );
}
