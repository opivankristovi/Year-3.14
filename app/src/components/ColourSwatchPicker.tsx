import { Label, Radio, RadioGroup } from 'react-aria-components';
import { EyeOff, Wand2 } from 'lucide-react';
import { cn, focusRingData, icSm } from './ui';

/** Colour values are token names; null = automatic (follows the part's hand); 'hidden' = not drawn. */
export interface SwatchDef {
  /** Stored value: a token name, 'hidden' or 'auto'. */
  value: string;
  name: string;
  /** Static Tailwind class so the token utility is generated. */
  bg: string;
}

export const HAND_SWATCHES: SwatchDef[] = [
  { value: 'hand-left', name: 'Violet', bg: 'bg-hand-left' },
  { value: 'hand-right', name: 'Amber', bg: 'bg-hand-right' },
  { value: 'hand-background', name: 'Slate', bg: 'bg-hand-background' },
];

export const EXTRA_SWATCHES: SwatchDef[] = [
  { value: 'accent', name: 'Steel blue', bg: 'bg-accent' },
  { value: 'success', name: 'Green', bg: 'bg-success' },
  { value: 'warning', name: 'Gold', bg: 'bg-warning' },
  { value: 'danger', name: 'Coral', bg: 'bg-danger' },
  { value: 'judge-perfect', name: 'Mint', bg: 'bg-judge-perfect' },
  { value: 'xp', name: 'Lilac', bg: 'bg-xp' },
  { value: 'judge-good', name: 'Butter', bg: 'bg-judge-good' },
  { value: 'judge-great', name: 'Lime', bg: 'bg-judge-great' },
];

const ALL = [...HAND_SWATCHES, ...EXTRA_SWATCHES];

export const colourName = (colour: string | null): string =>
  colour === null ? 'Automatic' : colour === 'hidden' ? 'Hidden' : (ALL.find((s) => s.value === colour)?.name ?? colour);

/** Tailwind class for a stored colour value, given the part's hand for automatic colours. */
export const colourBg = (colour: string | null, hand: 'left' | 'right' | 'background' | 'custom'): string => {
  if (colour && colour !== 'hidden') return ALL.find((s) => s.value === colour)?.bg ?? 'bg-hand-background';
  return hand === 'left' ? 'bg-hand-left' : hand === 'right' ? 'bg-hand-right' : 'bg-hand-background';
};

export interface ColourSwatchPickerProps {
  value: string | null;
  onChange: (colour: string | null) => void;
  /** Used to paint the Automatic swatch. */
  hand: 'left' | 'right' | 'background' | 'custom';
  label?: string;
}

const swatchBase = cn(
  'relative flex size-8 items-center justify-center rounded-pill border-2 border-transparent',
  'group-data-[selected]:border-text group-data-[selected]:shadow-card',
  'group-data-[focus-visible]:ring-2 group-data-[focus-visible]:ring-accent group-data-[focus-visible]:ring-offset-2 group-data-[focus-visible]:ring-offset-surface',
);

/** Radio group of colour swatches. Each swatch has a spoken name; Hidden reads "Hidden, do not draw". */
export function ColourSwatchPicker({ value, onChange, hand, label = 'Colour' }: ColourSwatchPickerProps) {
  return (
    <RadioGroup
      value={value ?? 'auto'}
      onChange={(v) => onChange(v === 'auto' ? null : v)}
      orientation="horizontal"
      className="flex min-w-0 flex-col gap-1"
    >
      <Label className="text-sm text-text">{label}</Label>
      <div className="flex flex-wrap items-center gap-1.5">
        <Radio value="auto" aria-label="Automatic, follows the hand" className="group relative cursor-pointer">
          <span className={cn(swatchBase, colourBg(null, hand))}>
            <Wand2 {...icSm} className="text-on-note" />
          </span>
        </Radio>
        {ALL.map((s) => (
          <Radio key={s.value} value={s.value} aria-label={s.name} className="group relative cursor-pointer">
            <span className={cn(swatchBase, s.bg)} />
          </Radio>
        ))}
        <Radio value="hidden" aria-label="Hidden, do not draw" className={cn('group relative cursor-pointer', focusRingData)}>
          <span className={cn(swatchBase, 'border-border-input bg-surface group-data-[selected]:border-text')}>
            <EyeOff {...icSm} className="text-text-muted" />
          </span>
        </Radio>
      </div>
      <p className="text-xs text-text-muted" aria-hidden="true">
        {colourName(value)}
      </p>
    </RadioGroup>
  );
}
