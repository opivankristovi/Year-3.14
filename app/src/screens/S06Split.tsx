import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'wouter';
import {
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Drum,
  Minus,
  Music2,
  Plus,
  Redo2,
  RotateCcw,
  Save,
  Scissors,
  Undo2,
  Wand2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  assignNotes,
  autoSplit,
  core,
  countSides,
  emptySplit,
  isSplitEdited,
  linePitchAt,
  pitchName,
  resolveSides,
  setLine,
  splitFrom,
  toggleNotes,
  type CustomSplit,
  type PartNotes,
  type Side,
  type SongPart,
  type SongSummary,
} from '../core';
import { Button, Dialog, EmptyState, IconButton, Skeleton, Timeline, Toggle, cn, useAnnounce, useToasts } from '../components';
import { partTitle } from '../components/PartBox';
import { decodeParam, navigate } from '../shell/hashRouter';
import { useLeaveGuard } from '../shell/useLeaveGuard';
import { SplitRoll, type RollView } from './split/SplitRoll';

interface History {
  past: CustomSplit[];
  present: CustomSplit;
  future: CustomSplit[];
}

const MAX_UNDO = 100;
const LONG_PART = 5000;
const sameSplit = (a: CustomSplit, b: CustomSplit) => JSON.stringify(a) === JSON.stringify(b);
const keyOf = (hand: string, split: CustomSplit) => JSON.stringify([hand, isSplitEdited(split) ? split : null]);
const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n));

type Load =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'missing'; message: string }
  | { status: 'ready'; song: SongSummary; parts: SongPart[]; part: SongPart; data: PartNotes };

/** S06: share one piano part between the hands, by a split line, by chord, or note by note. */
export default function SplitScreen() {
  const { songId: rawSongId, index: rawIndex } = useParams<{ songId: string; index: string }>();
  const songId = decodeParam(rawSongId);
  const partIndex = Number(rawIndex);
  const toasts = useToasts();
  const announce = useAnnounce();

  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [hand, setHand] = useState<SongPart['hand']>('custom');
  const [hist, setHist] = useState<History>({ past: [], present: emptySplit(), future: [] });
  const [savedKey, setSavedKey] = useState('');
  const [saving, setSaving] = useState(false);
  const [asking, setAsking] = useState(false);

  const [view, setView] = useState<RollView>({ startMs: 0, visibleMs: 8000 });
  const [posMs, setPosMs] = useState(0);
  const posRef = useRef(0);
  posRef.current = posMs;
  const [focus, setFocus] = useState<number | null>(null);
  const [anchor, setAnchor] = useState<number | null>(null);
  const [pitchDraft, setPitchDraft] = useState<number | null>(null);
  const [glyphs, setGlyphs] = useState(true);

  /* ---------------------------------------------------------------- loading */
  useEffect(() => {
    let live = true;
    setLoad({ status: 'loading' });
    (async () => {
      const [song, parts] = await Promise.all([core.library.get(songId), core.library.parts(songId)]);
      if (!live) return;
      if (!song) return setLoad({ status: 'missing', message: 'This song is not in your library any more.' });
      const part = Number.isInteger(partIndex) ? parts.find((p) => p.index === partIndex) : undefined;
      if (!part) return setLoad({ status: 'missing', message: `${song.title} has no part ${Number.isInteger(partIndex) ? partIndex + 1 : '?'}.` });
      const data = part.isDrums ? { notes: [], durationMs: song.durationMs, bpm: 120, beatsPerBar: 4 } : await core.library.partNotes(songId, partIndex);
      if (!live) return;
      const split = part.customSplit ?? emptySplit();
      const barMs = (60000 / data.bpm) * data.beatsPerBar;
      setHist({ past: [], present: split, future: [] });
      setHand(part.hand);
      setSavedKey(keyOf(part.hand, split));
      setView({ startMs: 0, visibleMs: clamp(barMs * 8, 4000, Math.max(4000, data.durationMs)) });
      setPosMs(0);
      setFocus(null);
      setAnchor(null);
      setLoad({ status: 'ready', song, parts, part, data });
    })().catch((e: unknown) => {
      if (live) setLoad({ status: 'error', message: e instanceof Error ? e.message : 'The notes could not be loaded.' });
    });
    return () => {
      live = false;
    };
  }, [songId, partIndex, attempt]);

  const ready = load.status === 'ready' ? load : null;
  const notes = ready?.data.notes ?? [];
  const split = hist.present;
  const sides = useMemo(() => resolveSides(notes, split), [notes, split]);
  const counts = useMemo(() => countSides(notes, split), [notes, split]);
  const barMs = ready ? (60000 / ready.data.bpm) * ready.data.beatsPerBar : 2000;
  const durationMs = Math.max(ready?.data.durationMs ?? 0, notes.length ? notes[notes.length - 1]!.startMs + notes[notes.length - 1]!.durMs : 0, 1000);
  const barsMs = useMemo(() => {
    const out: number[] = [];
    for (let t = 0; t <= durationMs + 1; t += barMs) out.push(Math.round(t));
    return out;
  }, [barMs, durationMs]);

  const range = useMemo(() => {
    let lo = 127;
    let hi = 0;
    for (const n of notes) {
      if (n.pitch < lo) lo = n.pitch;
      if (n.pitch > hi) hi = n.pitch;
    }
    if (!notes.length) return { lo: 48, hi: 72 };
    lo = Math.max(0, lo - 2);
    hi = Math.min(127, hi + 2);
    while (hi - lo < 23) {
      if (lo > 0) lo--;
      if (hi - lo < 23 && hi < 127) hi++;
    }
    return { lo, hi };
  }, [notes]);

  const isCustom = hand === 'custom';
  const dirty = ready !== null && keyOf(hand, split) !== savedKey;
  const pitchHere = pitchDraft ?? linePitchAt(split, posMs);

  /* ---------------------------------------------------------------- edits and history */
  const commit = useCallback((next: CustomSplit) => {
    setHist((h) => (sameSplit(h.present, next) ? h : { past: [...h.past.slice(-(MAX_UNDO - 1)), h.present], present: next, future: [] }));
  }, []);

  const undo = useCallback(() => {
    setHist((h) => (h.past.length ? { past: h.past.slice(0, -1), present: h.past[h.past.length - 1]!, future: [h.present, ...h.future] } : h));
    announce('Undone');
  }, [announce]);
  const redo = useCallback(() => {
    setHist((h) => (h.future.length ? { past: [...h.past, h.present], present: h.future[0]!, future: h.future.slice(1) } : h));
    announce('Redone');
  }, [announce]);

  const selection = useMemo(() => {
    if (focus === null) return [] as number[];
    const a = Math.min(anchor ?? focus, focus);
    const b = Math.max(anchor ?? focus, focus);
    return Array.from({ length: b - a + 1 }, (_, i) => a + i);
  }, [focus, anchor]);

  const onFocus = useCallback((index: number | null, extend: boolean) => {
    setFocus(index);
    setAnchor((a) => (index === null ? null : extend ? (a ?? index) : index));
  }, []);

  const onAssign = (side: Side) => {
    if (!selection.length) {
      announce('Pick a note first');
      return;
    }
    commit(assignNotes(split, notes, selection, side));
    announce(`${selection.length === 1 ? 'Note' : `${selection.length} notes`} set to ${side} hand`);
  };

  const onToggle = (index: number) => {
    const group = selection.length > 1 && selection.includes(index) ? selection : [index];
    const next = toggleNotes(split, notes, group);
    commit(next);
    const first = group[0]!;
    announce(`${group.length === 1 ? 'Note' : `${group.length} notes`} now ${resolveSides(notes, next)[first]} hand`);
  };

  // A drag of the split line: preview from the state at the start, then record one undo step on release.
  const dragBase = useRef<CustomSplit | null>(null);
  const splitRef = useRef(split);
  splitRef.current = split;
  const onLine = useCallback((fromMs: number, toMs: number, pitch: number, phase: 'start' | 'move' | 'end') => {
    if (phase === 'start') {
      dragBase.current = splitRef.current;
      return;
    }
    const base = dragBase.current;
    if (!base) return;
    if (phase === 'move') {
      const next = setLine(base, fromMs, pitch, toMs);
      setHist((h) => ({ ...h, present: next }));
    } else {
      dragBase.current = null;
      setHist((h) => (sameSplit(h.present, base) ? h : { past: [...h.past.slice(-(MAX_UNDO - 1)), base], present: h.present, future: [] }));
      setPitchDraft(null);
    }
  }, []);

  const splitHere = () => {
    const from = Math.floor(posMs / barMs) * barMs;
    commit(splitFrom(split, notes, from, pitchHere));
    setPitchDraft(null);
    announce(`Split at ${pitchName(pitchHere)} from bar ${Math.floor(posMs / barMs) + 1} to the end`);
  };

  const runAuto = () => {
    commit(autoSplit(notes, { barMs }));
    setPitchDraft(null);
    announce('Auto split applied. Undo brings back what you had.');
  };

  const reset = () => {
    commit(emptySplit());
    setPitchDraft(null);
    announce('Split reset to middle C');
  };

  const moveView = (startMs: number, visibleMs = view.visibleMs) => {
    const vis = clamp(visibleMs, 1500, Math.max(1500, durationMs));
    setView({ startMs: clamp(startMs, 0, Math.max(0, durationMs - vis)), visibleMs: vis });
  };

  const seek = (ms: number) => {
    setPosMs(ms);
    setPitchDraft(null);
    moveView(ms - view.visibleMs * 0.1);
  };

  const describe = useCallback(
    (i: number) => {
      const n = notes[i];
      if (!n) return '';
      const bar = Math.floor(n.startMs / barMs) + 1;
      const more = selection.length > 1 ? `, ${selection.length} selected` : '';
      return `Note ${i + 1} of ${notes.length}, ${pitchName(n.pitch)}, bar ${bar}, ${sides[i]} hand${more}`;
    },
    [notes, barMs, sides, selection.length],
  );

  const lastSaid = useRef('');
  useEffect(() => {
    if (focus === null) return;
    const text = describe(focus);
    if (text && text !== lastSaid.current) {
      lastSaid.current = text;
      announce(text);
    }
  }, [focus, describe, announce]);

  /* ---------------------------------------------------------------- saving and leaving */
  const persist = useCallback(async () => {
    if (!ready) return;
    const next = ready.parts.map((p) =>
      p.index === ready.part.index ? { ...p, hand, customSplit: hand === 'custom' && isSplitEdited(split) ? split : null } : p,
    );
    await core.library.saveParts(songId, next);
  }, [ready, hand, split, songId]);

  const save = async () => {
    setSaving(true);
    try {
      await persist();
      setSavedKey(keyOf(hand, split));
      toasts.push({ kind: 'success', title: 'Split saved' });
    } catch (e) {
      toasts.push({ kind: 'danger', title: 'Could not save', body: e instanceof Error ? e.message : undefined });
    } finally {
      setSaving(false);
    }
  };

  const skipFlush = useRef(false);
  const latest = useRef({ dirty, persist });
  latest.current = { dirty, persist };
  // Leaving by any route other than Discard keeps the work: it is written on the way out.
  useEffect(
    () => () => {
      if (latest.current.dirty && !skipFlush.current) void latest.current.persist();
    },
    [],
  );

  const back = `/song/${encodeURIComponent(songId)}/parts`;
  const leave = useCallback(() => {
    if (latest.current.dirty) setAsking(true);
    else navigate(back);
  }, [back]);
  useLeaveGuard(dirty, leave);

  /* ---------------------------------------------------------------- states without a roll */
  const centred = (children: React.ReactNode) => <div className="flex min-h-full items-center justify-center p-6">{children}</div>;
  const backLink = (
    <Button variant="secondary" onPress={() => navigate(back)}>
      Return to parts
    </Button>
  );

  if (load.status === 'loading') {
    return (
      <div className="mx-auto flex max-w-6xl flex-col gap-4 p-6" aria-busy="true">
        <p className="sr-only" role="status">
          Loading notes
        </p>
        <Skeleton variant="row" />
        <Skeleton variant="tile" />
      </div>
    );
  }
  if (load.status === 'error') {
    return centred(
      <EmptyState
        icon={CircleAlert}
        title="Could not open this part"
        description={load.message}
        action={
          <div className="flex gap-2">
            <Button variant="secondary" onPress={() => setAttempt((n) => n + 1)}>
              Try again
            </Button>
            {backLink}
          </div>
        }
      />,
    );
  }
  if (load.status === 'missing') {
    return centred(<EmptyState icon={CircleAlert} title="Part not found" description={load.message} action={backLink} />);
  }

  const part = load.part;
  const title = partTitle(part, part.index + 1);

  if (part.isDrums) {
    return centred(
      <EmptyState
        icon={Drum}
        title="Drums play as background"
        description="Drum hits are not played with either hand, so there is nothing to split. Pick a piano part to share between your hands."
        action={backLink}
      />,
    );
  }
  if (!notes.length) {
    return centred(<EmptyState icon={Music2} title="No notes in this part" description={`${title} has nothing to split.`} action={backLink} />);
  }
  if (!isCustom) {
    return centred(
      <EmptyState
        icon={Scissors}
        title="This part is not set to Custom"
        description={`${title} plays as one hand (${hand}). Set it to Custom and you can share its ${notes.length.toLocaleString('en')} notes between both hands.`}
        action={
          <div className="flex gap-2">
            <Button
              icon={Scissors}
              onPress={() => {
                setHand('custom');
                announce('Part set to Custom');
              }}
            >
              Make this part custom
            </Button>
            {backLink}
          </div>
        }
      />,
    );
  }

  /* ---------------------------------------------------------------- the splitter */
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-4 p-6">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1 basis-64">
          <h2 className="truncate text-xl font-semibold text-text" title={title}>
            {title}
          </h2>
          <p className="text-sm text-text-muted">
            <span className="tabular-nums">{notes.length.toLocaleString('en')}</span> notes in {load.song.title}. Decide which hand plays each one.
          </p>
        </div>
        {dirty ? (
          <span role="status" className="rounded-pill border border-warning px-3 py-1 text-xs text-warning">
            Unsaved changes
          </span>
        ) : null}
        <Button icon={Save} onPress={save} loading={saving} isDisabled={!dirty}>
          Save
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button variant="secondary" icon={Wand2} onPress={runAuto}>
          Auto split
        </Button>
        <Button variant="ghost" icon={RotateCcw} onPress={reset} isDisabled={!isSplitEdited(split)}>
          Reset to middle C
        </Button>
        <IconButton icon={Undo2} aria-label="Undo" variant="toolbar" size={32} isDisabled={!hist.past.length} onPress={undo} />
        <IconButton icon={Redo2} aria-label="Redo" variant="toolbar" size={32} isDisabled={!hist.future.length} onPress={redo} />
        <span className="mx-1 h-6 w-px bg-border" aria-hidden="true" />
        <div role="group" aria-label="Split line" className="flex items-center gap-1">
          <IconButton icon={Minus} aria-label="Lower the split line" variant="toolbar" size={32} onPress={() => setPitchDraft(clamp(pitchHere - 1, range.lo, range.hi + 1))} />
          <span className="min-w-14 text-center text-sm tabular-nums text-text" aria-live="polite" aria-label={`Split line at ${pitchName(pitchHere)}`}>
            {pitchName(pitchHere)}
          </span>
          <IconButton icon={Plus} aria-label="Raise the split line" variant="toolbar" size={32} onPress={() => setPitchDraft(clamp(pitchHere + 1, range.lo, range.hi + 1))} />
          <Button variant="secondary" icon={Scissors} onPress={splitHere}>
            Split from here
          </Button>
        </div>
        <span className="flex-1" />
        <Toggle label="L and R on notes" isSelected={glyphs} onChange={setGlyphs} />
      </div>

      <div className="flex flex-col gap-2">
        <div className="relative h-4">
          <Timeline durationMs={durationMs} barsMs={barsMs} getTime={() => posRef.current} onSeek={seek} />
        </div>
        <SplitRoll
          notes={notes}
          sides={sides}
          split={split}
          barMs={barMs}
          durationMs={durationMs}
          view={view}
          onView={setView}
          posMs={posMs}
          onPos={(ms) => {
            setPosMs(ms);
            setPitchDraft(null);
          }}
          focus={focus}
          anchor={anchor}
          onFocus={onFocus}
          onToggle={onToggle}
          onAssign={onAssign}
          onLine={onLine}
          onUndo={undo}
          onRedo={redo}
          onClearSelection={() => onFocus(null, false)}
          showGlyphs={glyphs}
          lo={range.lo}
          hi={range.hi}
          describedBy="split-help"
          describe={describe}
        />
        <div className="flex flex-wrap items-center gap-2">
          <IconButton icon={ChevronLeft} aria-label="Show earlier notes" variant="toolbar" size={32} isDisabled={view.startMs <= 0} onPress={() => moveView(view.startMs - view.visibleMs * 0.75)} />
          <IconButton
            icon={ChevronRight}
            aria-label="Show later notes"
            variant="toolbar"
            size={32}
            isDisabled={view.startMs + view.visibleMs >= durationMs}
            onPress={() => moveView(view.startMs + view.visibleMs * 0.75)}
          />
          <IconButton icon={ZoomIn} aria-label="Show less time" variant="toolbar" size={32} onPress={() => moveView(view.startMs + view.visibleMs * 0.125, view.visibleMs / 1.5)} />
          <IconButton icon={ZoomOut} aria-label="Show more time" variant="toolbar" size={32} onPress={() => moveView(view.startMs - view.visibleMs * 0.25, view.visibleMs * 1.5)} />
          <span className="text-sm tabular-nums text-text-muted">
            {(view.visibleMs / 1000).toFixed(view.visibleMs < 10000 ? 1 : 0)} s in view
          </span>
          <span className="flex-1" />
          <span className="flex items-center gap-4 text-sm tabular-nums text-text" role="status" aria-label="Notes per hand">
            <span className="inline-flex items-center gap-2">
              <span aria-hidden="true" className={cn('inline-flex size-5 items-center justify-center rounded-sm bg-hand-left text-xs font-bold text-on-note')}>
                L
              </span>
              <span>Left {counts.left.toLocaleString('en')}</span>
            </span>
            <span className="inline-flex items-center gap-2">
              <span aria-hidden="true" className={cn('inline-flex size-5 items-center justify-center rounded-sm bg-hand-right text-xs font-bold text-on-note')}>
                R
              </span>
              <span>Right {counts.right.toLocaleString('en')}</span>
            </span>
          </span>
        </div>
        <p id="split-help" className="text-sm text-text-muted">
          Click or tap a note to switch its hand. Drag the amber line to move the split, or step it and press Split from here to change it for the rest of the song.
          With the roll focused: arrows move between notes, Shift extends a range, L and R assign, Page Up and Page Down zoom, Ctrl+Z undoes.
          {notes.length > LONG_PART ? ` This is a long part, so the roll shows one stretch at a time: use the position bar to jump.` : ''}
        </p>
      </div>

      <Dialog
        isOpen={asking}
        onOpenChange={setAsking}
        title="Keep your split?"
        description="You changed how this part is shared between the hands. Save it before you go back?"
        confirmLabel="Save and go back"
        cancelLabel="Keep editing"
        onConfirm={() => {
          setAsking(false);
          void persist().then(() => {
            skipFlush.current = true;
            navigate(back);
          });
        }}
      >
        <Button
          variant="ghost"
          onPress={() => {
            skipFlush.current = true;
            setAsking(false);
            navigate(back);
          }}
        >
          Discard changes
        </Button>
      </Dialog>
    </div>
  );
}
