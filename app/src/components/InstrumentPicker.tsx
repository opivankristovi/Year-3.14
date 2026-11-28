import { useEffect, useRef, useState } from 'react';
import {
  Button as AriaButton,
  ComboBox,
  Header,
  Input,
  Label,
  ListBox,
  ListBoxItem,
  ListBoxSection,
  Popover,
} from 'react-aria-components';
import { AudioLines, ChevronDown, Play } from 'lucide-react';
import { core } from '../core';
import { GM_CATEGORIES, gmName } from './gm';
import { cn, focusRingData, ic, icSm } from './ui';

export interface InstrumentPickerProps {
  /** General MIDI program 0-127. */
  value: number;
  onChange: (program: number) => void;
  label?: string;
  /** Drum parts have no melodic instrument. */
  isDisabled?: boolean;
  disabledText?: string;
}

const PHRASE = [60, 64, 67, 72, 67, 64]; // a short arpeggio

/** Play a short phrase with the given program. Resolves when it ends. The web synth may ignore the program. */
export async function playPreviewPhrase(program: number, shouldStop: () => boolean = () => false) {
  await core.audio.resume();
  for (const pitch of PHRASE) {
    if (shouldStop()) return;
    core.audio.noteOn(pitch, 85, program);
    await new Promise((r) => window.setTimeout(r, 170));
    core.audio.noteOff(pitch);
  }
}

/**
 * General MIDI instrument chooser: a ComboBox (type to filter, arrows to browse) over 16 categories, plus a
 * preview button that plays a short phrase with the chosen program.
 */
export function InstrumentPicker({ value, onChange, label = 'Instrument', isDisabled, disabledText }: InstrumentPickerProps) {
  const [previewing, setPreviewing] = useState(false);
  const alive = useRef(true);
  const run = useRef(0);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      run.current++;
    };
  }, []);

  const preview = async () => {
    const id = ++run.current;
    setPreviewing(true);
    try {
      await playPreviewPhrase(value, () => run.current !== id);
    } finally {
      if (alive.current && run.current === id) setPreviewing(false);
    }
  };

  if (isDisabled) {
    return (
      <div className="flex min-w-0 flex-col gap-1">
        <span className="text-sm text-text">{label}</span>
        <p className="flex h-10 items-center rounded-md border border-border bg-surface px-3 text-sm text-text-muted">
          {disabledText ?? 'Not available'}
        </p>
      </div>
    );
  }

  return (
    <div className="flex min-w-0 items-end gap-2">
      <ComboBox
        selectedKey={value}
        onSelectionChange={(k) => k !== null && onChange(Number(k))}
        defaultFilter={(text, input) => text.toLowerCase().includes(input.trim().toLowerCase())}
        menuTrigger="focus"
        allowsEmptyCollection
        className="flex min-w-0 flex-1 flex-col gap-1"
      >
        <Label className="text-sm text-text">{label}</Label>
        <div className="relative flex">
          <Input
            className={cn(
              'h-10 w-full min-w-0 rounded-md border border-border-input bg-surface pl-3 pr-10 text-sm text-text',
              focusRingData,
            )}
          />
          <AriaButton
            aria-label={`Show all ${label.toLowerCase()} options`}
            className={cn('absolute right-0 top-0 flex size-10 items-center justify-center rounded-md text-text-muted', focusRingData)}
          >
            <ChevronDown {...icSm} />
          </AriaButton>
        </div>
        <Popover className="w-(--trigger-width) rounded-lg border border-border bg-surface-raised p-1 shadow-pop kt-fade-in">
          <ListBox
            className="max-h-80 overflow-y-auto outline-none"
            renderEmptyState={() => <p className="px-3 py-2 text-sm text-text-muted">No instrument matches</p>}
          >
            {GM_CATEGORIES.map((c) => (
              <ListBoxSection key={c.id} id={c.id}>
                <Header className="px-3 pb-1 pt-2 text-xs font-semibold text-text-muted">{c.name}</Header>
                {c.instruments.map((name, i) => (
                  <ListBoxItem
                    key={c.start + i}
                    id={c.start + i}
                    textValue={name}
                    className={cn(
                      'flex min-h-10 cursor-pointer items-center gap-2 rounded-md px-3 text-sm text-text outline-none',
                      'data-[focused]:bg-surface data-[selected]:text-accent',
                      'data-[focus-visible]:ring-2 data-[focus-visible]:ring-accent',
                    )}
                  >
                    {name}
                  </ListBoxItem>
                ))}
              </ListBoxSection>
            ))}
          </ListBox>
        </Popover>
      </ComboBox>
      <AriaButton
        aria-label={`Preview ${gmName(value)}`}
        onPress={preview}
        className={cn(
          'flex size-10 shrink-0 items-center justify-center rounded-md border border-border bg-surface-raised text-text hover:brightness-[1.08]',
          focusRingData,
        )}
      >
        {previewing ? <AudioLines {...ic} className="text-accent" /> : <Play {...ic} />}
      </AriaButton>
    </div>
  );
}
