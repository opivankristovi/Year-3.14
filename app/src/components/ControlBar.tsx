import { useCallback, useEffect, useRef, useState } from 'react';
import { Button as AriaButton, Dialog, DialogTrigger, Popover, Radio, RadioGroup } from 'react-aria-components';
import { Bookmark, Check, CircleHelp, Music, Pause, Play, Repeat, SlidersHorizontal, Tags, Timer, ZoomIn } from 'lucide-react';
import { IconButton } from './Button';
import { SpeedStepper } from './Pickers';
import { Toggle } from './Controls';
import { cn, focusRingData, ic, icSm } from './ui';

export type LabelMode = 'fingers' | 'names' | 'solfege_fixed' | 'solfege_movable' | 'scale' | 'octave_c' | 'keys' | 'none';
/** Which keys the keyboard and the highway show: the song's notes, the player's keyboard, or all 88. Same values as settings.display.zoom. */
export type ZoomMode = 'song' | 'device' | 'full';

const labelOptions: { id: LabelMode; title: string; text: string }[] = [
  { id: 'fingers', title: 'Finger numbers', text: 'Fingering on the notes.' },
  { id: 'names', title: 'Note names', text: 'Names on the notes and the keys.' },
  { id: 'solfege_fixed', title: 'Fixed-Do solfège', text: 'Do, Re, Mi with C as Do.' },
  { id: 'solfege_movable', title: 'Movable-Do solfège', text: 'Do, Re, Mi relative to the song key.' },
  { id: 'scale', title: 'Scale numbers', text: 'Degrees 1 to 7 relative to the song key.' },
  { id: 'octave_c', title: 'Octave C markers', text: 'Print C1–C8 on C keys only.' },
  { id: 'keys', title: 'Computer keys', text: 'Which key plays each note.' },
  { id: 'none', title: 'None', text: 'A clean display.' },
];

export interface ControlBarProps {
  visible: boolean;
  /** The song is running; the main button then pauses. */
  playing: boolean;
  /** Tempo at the current speed. */
  bpm: number;
  speed: number;
  onSpeed: (pct: number) => void;
  metronome: boolean;
  onMetronome: (on: boolean) => void;
  loopStartMs: number | null;
  loopEndMs: number | null;
  loopOn: boolean;
  onLoopStart: () => void;
  onLoopEnd: () => void;
  onLoopToggle: (on: boolean) => void;
  onBookmark?: () => void;
  labelMode: LabelMode;
  onLabelMode: (m: LabelMode) => void;
  /** Zoom menu. Left out, the menu is not drawn. */
  zoom?: ZoomMode;
  onZoom?: (z: ZoomMode) => void;
  /** Keys on the player's keyboard (S14); null when there is none, which turns "My keyboard" off. */
  deviceKeys?: number | null;
  /** Notes the player must hit that sit outside the current view. */
  notesOutside?: number;
  /** Display menu (S08): sheet music toggle, size, falling notes toggle. */
  showSheet?: boolean;
  onShowSheet?: (on: boolean) => void;
  sheetSize?: 1 | 2 | 3;
  onSheetSize?: (size: 1 | 2 | 3) => void;
  fallingNotes?: boolean;
  onFallingNotes?: (on: boolean) => void;
  onTogglePause: () => void;
  onHelp: () => void;
  /** Report whether something inside holds the bar open (a popover, keyboard focus). */
  onHold?: (hold: boolean) => void;
  className?: string;
  style?: React.CSSProperties;
}

const clock = (ms: number) => {
  const s = Math.max(0, ms / 1000);
  return `${Math.floor(s / 60)}:${s % 60 < 10 ? '0' : ''}${(s % 60).toFixed(1)}`;
};

const textButton =
  'inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-surface-raised px-3 text-sm font-semibold text-text hover:brightness-[1.08]';

/**
 * Bottom toolbar of the play screen. It hides itself after 2 s without pointer movement during play (see useAutoHide); while
 * hidden it is inert, so nothing in it can be focused by accident.
 */
export function ControlBar(p: ControlBarProps) {
  const hasLoop = p.loopStartMs !== null && p.loopEndMs !== null;
  return (
    <div
      role="toolbar"
      aria-label="Playback controls"
      style={p.style}
      inert={!p.visible}
      onFocus={() => p.onHold?.(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) p.onHold?.(false);
      }}
      className={cn(
        'absolute inset-x-0 z-20 flex h-12 items-center gap-3 border-y border-border bg-surface/90 px-3 backdrop-blur',
        'transition-opacity duration-(--kt-motion-base) ease-out',
        p.visible ? 'opacity-100' : 'pointer-events-none opacity-0',
        p.className,
      )}
    >
      <IconButton
        icon={p.playing ? Pause : Play}
        variant="toolbar"
        aria-label={p.playing ? 'Pause' : 'Play'}
        tooltip={p.playing ? 'Pause (Space)' : 'Play (Space)'}
        onPress={p.onTogglePause}
      />
      <span className="w-20 text-sm tabular-nums text-text-muted" aria-label={`Tempo ${p.bpm} beats per minute`}>
        {p.bpm} BPM
      </span>
      <SpeedStepper compact value={p.speed} onChange={p.onSpeed} />
      <IconButton
        icon={Timer}
        variant="toggle"
        size={32}
        aria-label="Metronome"
        tooltip="Metronome"
        pressed={p.metronome}
        onPressedChange={p.onMetronome}
      />
      <div role="group" aria-label="Loop" className="flex items-center gap-1.5">
        <AriaButton onPress={p.onLoopStart} className={cn(textButton, focusRingData)}>
          Loop start{p.loopStartMs !== null ? <span className="text-xs text-text-muted tabular-nums">{clock(p.loopStartMs)}</span> : null}
        </AriaButton>
        <AriaButton onPress={p.onLoopEnd} className={cn(textButton, focusRingData)}>
          Loop end{p.loopEndMs !== null ? <span className="text-xs text-text-muted tabular-nums">{clock(p.loopEndMs)}</span> : null}
        </AriaButton>
        <IconButton
          icon={Repeat}
          variant="toggle"
          size={32}
          aria-label="Loop"
          tooltip={hasLoop ? 'Loop on or off' : 'Set a loop start and end first'}
          isDisabled={!hasLoop}
          pressed={p.loopOn && hasLoop}
          onPressedChange={p.onLoopToggle}
        />
      </div>
      <div className="ml-auto flex items-center gap-1">
        {p.onBookmark ? <IconButton icon={Bookmark} variant="toolbar" aria-label="Add bookmark here" onPress={p.onBookmark} /> : null}
        {p.onShowSheet && p.onFallingNotes ? (
          <DisplayPopover
            showSheet={!!p.showSheet}
            onShowSheet={p.onShowSheet}
            sheetSize={p.sheetSize ?? 2}
            onSheetSize={p.onSheetSize}
            fallingNotes={p.fallingNotes ?? true}
            onFallingNotes={p.onFallingNotes}
            onHold={p.onHold}
          />
        ) : null}
        {p.zoom && p.onZoom ? (
          <ZoomPopover mode={p.zoom} onChange={p.onZoom} deviceKeys={p.deviceKeys ?? null} outside={p.notesOutside ?? 0} onHold={p.onHold} />
        ) : null}
        <LabelsPopover mode={p.labelMode} onChange={p.onLabelMode} onHold={p.onHold} />
        <IconButton icon={CircleHelp} variant="toolbar" aria-label="Help and shortcuts" tooltip="Help (F1)" onPress={p.onHelp} />
      </div>
    </div>
  );
}

function DisplayPopover({
  showSheet,
  onShowSheet,
  sheetSize,
  onSheetSize,
  fallingNotes,
  onFallingNotes,
  onHold,
}: {
  showSheet: boolean;
  onShowSheet: (on: boolean) => void;
  sheetSize: 1 | 2 | 3;
  onSheetSize?: (s: 1 | 2 | 3) => void;
  fallingNotes: boolean;
  onFallingNotes: (on: boolean) => void;
  onHold?: (hold: boolean) => void;
}) {
  return (
    <DialogTrigger onOpenChange={(o) => onHold?.(o)}>
      <AriaButton
        aria-label="Sheet music and view"
        className={cn(
          'inline-flex h-8 items-center gap-1.5 rounded-md bg-surface/60 px-2 text-sm text-text hover:bg-surface-raised',
          focusRingData,
        )}
      >
        <SlidersHorizontal {...ic} />
        <span className="text-sm">View</span>
      </AriaButton>
      <Popover placement="top end" offset={8} className="w-72 rounded-lg border border-border bg-surface-raised p-3 shadow-pop kt-fade-in">
        <Dialog aria-label="Sheet music and view" className="flex flex-col gap-3 outline-none">
          <div className="flex items-center gap-2 text-sm font-semibold text-text">
            <Music {...icSm} className="text-accent" />
            Sheet music & highway
          </div>
          <Toggle label="Sheet music (F2)" isSelected={showSheet} onChange={onShowSheet} />
          <Toggle
            label="Falling notes (F5)"
            isSelected={fallingNotes}
            onChange={(on) => {
              onFallingNotes(on);
              if (!on && !showSheet) onShowSheet(true);
            }}
          />
          {onSheetSize ? (
            <RadioGroup
              aria-label="Sheet music size"
              value={String(sheetSize)}
              isDisabled={!showSheet}
              onChange={(v) => onSheetSize(Number(v) as 1 | 2 | 3)}
              className="flex flex-col gap-1"
            >
              <span className="text-xs text-text-muted">Sheet size (F3)</span>
              <div className="flex gap-1.5">
                {([1, 2, 3] as const).map((sz) => (
                  <Radio
                    key={sz}
                    value={String(sz)}
                    className={({ isSelected }) =>
                      cn(
                        'relative flex-1 cursor-pointer rounded-md border px-2 py-1 text-center text-xs font-semibold',
                        isSelected ? 'border-accent bg-surface text-accent' : 'border-border bg-surface text-text-muted hover:text-text',
                        focusRingData,
                      )
                    }
                  >
                    {sz === 1 ? 'Small' : sz === 2 ? 'Medium' : 'Large'}
                  </Radio>
                ))}
              </div>
            </RadioGroup>
          ) : null}
        </Dialog>
      </Popover>
    </DialogTrigger>
  );
}

const zoomName: Record<ZoomMode, string> = { song: 'Song notes', device: 'My keyboard', full: 'Full 88' };

function ZoomPopover({
  mode,
  onChange,
  deviceKeys,
  outside,
  onHold,
}: {
  mode: ZoomMode;
  onChange: (z: ZoomMode) => void;
  deviceKeys: number | null;
  outside: number;
  onHold?: (hold: boolean) => void;
}) {
  const options: { id: ZoomMode; text: string; off?: string }[] = [
    { id: 'song', text: 'Just the song, two keys of room either side. The widest keys.' },
    {
      id: 'device',
      text: deviceKeys ? `Your ${deviceKeys} keys, the way they sit on your piano.` : 'The keys you own.',
      off: deviceKeys ? undefined : 'Pick your keyboard in Devices first.',
    },
    { id: 'full', text: 'Every key, A0 to C8.' },
  ];
  return (
    <DialogTrigger onOpenChange={(o) => onHold?.(o)}>
      <AriaButton
        aria-label={`Zoom, ${zoomName[mode]}`}
        className={cn(
          'inline-flex h-8 items-center gap-1.5 rounded-md bg-surface/60 px-2 text-sm text-text hover:bg-surface-raised',
          focusRingData,
        )}
      >
        <ZoomIn {...ic} />
        <span className="text-sm">{zoomName[mode]}</span>
      </AriaButton>
      <Popover placement="top end" offset={8} className="w-72 rounded-lg border border-border bg-surface-raised p-2 shadow-pop kt-fade-in">
        <Dialog aria-label="Zoom" className="outline-none">
          <RadioGroup aria-label="Which keys to show" value={mode} onChange={(v) => onChange(v as ZoomMode)} className="flex flex-col gap-1">
            {options.map((o) => (
              <Radio
                key={o.id}
                value={o.id}
                isDisabled={!!o.off}
                className={({ isSelected, isDisabled }) =>
                  cn(
                    'relative flex items-start justify-between gap-2 rounded-md px-3 py-2',
                    isDisabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer',
                    isSelected ? 'bg-surface' : !isDisabled && 'hover:bg-surface',
                    focusRingData,
                  )
                }
              >
                {({ isSelected }) => (
                  <>
                    <span className="flex flex-col">
                      <span className="text-sm font-semibold text-text">{zoomName[o.id]}</span>
                      <span className="text-xs text-text-muted">{o.off ?? o.text}</span>
                    </span>
                    {isSelected ? <Check {...icSm} className="mt-1 text-accent" /> : null}
                  </>
                )}
              </Radio>
            ))}
          </RadioGroup>
          {outside > 0 ? (
            <p role="status" className="px-3 pt-2 text-xs text-warning">
              {outside === 1 ? '1 note you play is' : `${outside} notes you play are`} off this view. Try Song notes, or fold the song on its setup page.
            </p>
          ) : null}
        </Dialog>
      </Popover>
    </DialogTrigger>
  );
}

function LabelsPopover({ mode, onChange, onHold }: { mode: LabelMode; onChange: (m: LabelMode) => void; onHold?: (hold: boolean) => void }) {
  return (
    <DialogTrigger onOpenChange={(o) => onHold?.(o)}>
      <AriaButton
        aria-label="Labels"
        className={cn(
          'inline-flex h-8 items-center gap-1.5 rounded-md bg-surface/60 px-2 text-sm text-text hover:bg-surface-raised',
          focusRingData,
        )}
      >
        <Tags {...ic} />
        <span className="text-sm">Labels</span>
      </AriaButton>
      <Popover placement="top end" offset={8} className="max-h-96 w-72 overflow-y-auto rounded-lg border border-border bg-surface-raised p-2 shadow-pop kt-fade-in">
        <Dialog aria-label="Labels" className="outline-none">
          <RadioGroup aria-label="What to print on the notes and keys" value={mode} onChange={(v) => onChange(v as LabelMode)} className="flex flex-col gap-1">
            {labelOptions.map((o) => (
              <Radio
                key={o.id}
                value={o.id}
                className={({ isSelected }) =>
                  cn(
                    'relative flex cursor-pointer items-start justify-between gap-2 rounded-md px-3 py-2',
                    isSelected ? 'bg-surface' : 'hover:bg-surface',
                    focusRingData,
                  )
                }
              >
                {({ isSelected }) => (
                  <>
                    <span className="flex flex-col">
                      <span className="text-sm font-semibold text-text">{o.title}</span>
                      <span className="text-xs text-text-muted">{o.text}</span>
                    </span>
                    {isSelected ? <Check {...icSm} className="mt-1 text-accent" /> : null}
                  </>
                )}
              </Radio>
            ))}
          </RadioGroup>
        </Dialog>
      </Popover>
    </DialogTrigger>
  );
}

/**
 * Auto-hide for the control bar: visible while `enabled` is false (paused, waiting), otherwise it fades out after `delayMs`
 * without pointer movement and comes back on a mouse move or any key that is not a note key.
 */
export function useAutoHide(enabled: boolean, isNoteKey: (e: KeyboardEvent) => boolean, delayMs = 2000) {
  const [visible, setVisible] = useState(true);
  const timer = useRef<number | undefined>(undefined);
  const held = useRef(false);
  const on = useRef(enabled);
  on.current = enabled;

  const arm = useCallback(() => {
    window.clearTimeout(timer.current);
    if (!on.current) return;
    timer.current = window.setTimeout(() => {
      if (on.current && !held.current) setVisible(false);
      else if (held.current) arm();
    }, delayMs);
  }, [delayMs]);

  const bump = useCallback(() => {
    setVisible(true);
    arm();
  }, [arm]);

  useEffect(() => {
    if (enabled) bump();
    else {
      window.clearTimeout(timer.current);
      setVisible(true);
    }
  }, [enabled, bump]);

  useEffect(() => {
    const onMove = () => bump();
    const onKey = (e: KeyboardEvent) => {
      if (!isNoteKey(e)) bump();
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('pointerdown', onMove);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('pointerdown', onMove);
      window.removeEventListener('keydown', onKey);
      window.clearTimeout(timer.current);
    };
  }, [bump, isNoteKey]);

  const hold = useCallback((h: boolean) => {
    held.current = h;
    if (h) setVisible(true);
    else arm();
  }, [arm]);

  return { visible, bump, hold };
}
