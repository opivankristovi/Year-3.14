import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, Mic, Play, RotateCcw, Save, Square, Trash2, Volume2, VolumeX } from 'lucide-react';
import { core, type RecordingDraft, type RecordingTrack } from '../core';
import { Button, Dialog, IconButton, Keyboard, Skeleton, TextField, Toggle, useAnnounce, useToasts, type KeyMark } from '../components';
import { gmName } from '../components/gm';
import { SelectField } from '../components/SelectField';
import { computerKeyLabels, useComputerKeys } from '../components/computerKeys';
import { navigate } from '../shell/hashRouter';

const COLOURS = ['hand-right', 'hand-left', 'accent', 'judge-perfect', 'xp', 'judge-great'];
const POPULAR_PROGRAMS = [0, 4, 11, 16, 24, 33, 40, 48, 56, 73, 80, 89];

function blankDraft(): RecordingDraft {
  return {
    id: crypto.randomUUID(),
    name: 'Untitled recording',
    bpm: 110,
    beatsPerBar: 4,
    snap: 'off',
    updatedAt: Date.now(),
    tracks: Array.from({ length: 6 }, (_, i): RecordingTrack => ({
      index: i,
      name: `Track ${i + 1}`,
      program: 0,
      colour: COLOURS[i] ?? 'accent',
      hand: i % 2 === 0 ? 'right' : 'left',
      muted: false,
      notes: [],
    })),
  };
}

/** S13: 6-track multi-track recorder with overdub playback, quantise snap, crash recovery, and Save/Export as song. */
export default function RecorderScreen() {
  const toasts = useToasts();
  const announce = useAnnounce();
  const [loaded, setLoaded] = useState(false);
  const [restored, setRestored] = useState(false);
  const [draft, setDraft] = useState<RecordingDraft>(blankDraft);
  const [armed, setArmed] = useState(0);
  const [mode, setMode] = useState<'idle' | 'recording' | 'playing'>('idle');
  const [metronome, setMetronome] = useState(true);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [pressed, setPressed] = useState<Record<number, KeyMark>>({});
  const [saveOpen, setSaveOpen] = useState(false);
  const [saveTitle, setSaveTitle] = useState('');
  const [saving, setSaving] = useState(false);
  const [savedSongId, setSavedSongId] = useState<string | null>(null);

  const draftRef = useRef(draft);
  draftRef.current = draft;
  const armedRef = useRef(armed);
  armedRef.current = armed;
  const modeRef = useRef(mode);
  modeRef.current = mode;

  const startWallRef = useRef(0);
  const openNotesRef = useRef(new Map<number, { startMs: number; velocity: number }>());
  const playbackTimersRef = useRef<number[]>([]);

  const persistDraft = useCallback((next: RecordingDraft) => {
    setDraft(next);
    void core.recorder?.saveDraft(next);
  }, []);

  useEffect(() => {
    let live = true;
    void (async () => {
      const existing = await core.recorder?.loadDraft();
      if (!live) return;
      if (existing) {
        setDraft(existing);
        setRestored(true);
      }
      setLoaded(true);
    })();
    return () => {
      live = false;
      playbackTimersRef.current.forEach((id) => window.clearTimeout(id));
    };
  }, []);

  const stopTransport = useCallback(() => {
    playbackTimersRef.current.forEach((id) => window.clearTimeout(id));
    playbackTimersRef.current = [];
    if (modeRef.current === 'recording' && openNotesRef.current.size) {
      const endMs = Math.max(0, Math.round(performance.now() - startWallRef.current));
      const added = [...openNotesRef.current.entries()].map(([pitch, n]) => ({
        pitch,
        startMs: n.startMs,
        durMs: Math.max(80, endMs - n.startMs),
        velocity: n.velocity,
      }));
      openNotesRef.current.clear();
      const idx = armedRef.current;
      const cur = draftRef.current;
      const next: RecordingDraft = {
        ...cur,
        updatedAt: Date.now(),
        tracks: cur.tracks.map((t) => (t.index === idx ? { ...t, notes: [...t.notes, ...added] } : t)),
      };
      persistDraft(next);
    }
    setMode('idle');
    setPressed({});
  }, [persistDraft]);

  const startPlaybackOrRecord = useCallback(
    (nextMode: 'recording' | 'playing') => {
      stopTransport();
      void core.audio.resume();
      const t0 = performance.now();
      startWallRef.current = t0;
      setElapsedMs(0);
      setMode(nextMode);

      const cur = draftRef.current;
      // Schedule unmuted backing tracks (in recording mode, exclude armed track so overdubbing is clean).
      let maxEnd = 0;
      for (const trk of cur.tracks) {
        if (trk.muted) continue;
        if (nextMode === 'recording' && trk.index === armedRef.current) continue;
        for (const n of trk.notes) {
          maxEnd = Math.max(maxEnd, n.startMs + n.durMs);
          const onId = window.setTimeout(() => {
            core.audio.noteOn(n.pitch, n.velocity, trk.program);
            setPressed((p) => ({ ...p, [n.pitch]: { state: 'pressed', hand: trk.hand } }));
          }, n.startMs);
          const offId = window.setTimeout(() => {
            core.audio.noteOff(n.pitch);
            setPressed((p) => {
              const copy = { ...p };
              delete copy[n.pitch];
              return copy;
            });
          }, n.startMs + n.durMs);
          playbackTimersRef.current.push(onId, offId);
        }
      }
      if (nextMode === 'playing') {
        const stopId = window.setTimeout(() => stopTransport(), Math.max(500, maxEnd + 200));
        playbackTimersRef.current.push(stopId);
      }
    },
    [stopTransport],
  );

  // Elapsed clock & metronome beat loop while recording or playing.
  useEffect(() => {
    if (mode === 'idle') return;
    const beatMs = 60000 / Math.max(40, draft.bpm);
    let lastBeat = -1;
    const id = window.setInterval(() => {
      const ms = performance.now() - startWallRef.current;
      setElapsedMs(ms);
      if (mode === 'recording' && metronome) {
        const b = Math.floor(ms / beatMs);
        if (b > lastBeat) {
          lastBeat = b;
          core.audio.click(b % draft.beatsPerBar === 0);
        }
      }
    }, 30);
    return () => window.clearInterval(id);
  }, [mode, metronome, draft.bpm, draft.beatsPerBar]);

  const handleNote = useCallback(
    (pitch: number, down: boolean) => {
      const trk = draftRef.current.tracks[armedRef.current]!;
      setPressed((cur) => {
        const next = { ...cur };
        if (down) next[pitch] = { state: 'pressed', hand: trk.hand };
        else delete next[pitch];
        return next;
      });
      if (down) {
        void core.audio.resume().then(() => core.audio.noteOn(pitch, 92, trk.program));
        if (modeRef.current === 'recording' && !openNotesRef.current.has(pitch)) {
          openNotesRef.current.set(pitch, {
            startMs: Math.max(0, Math.round(performance.now() - startWallRef.current)),
            velocity: 92,
          });
        }
      } else {
        core.audio.noteOff(pitch);
        if (modeRef.current === 'recording') {
          const started = openNotesRef.current.get(pitch);
          if (started) {
            openNotesRef.current.delete(pitch);
            const endMs = Math.max(started.startMs + 60, Math.round(performance.now() - startWallRef.current));
            const cur = draftRef.current;
            const next: RecordingDraft = {
              ...cur,
              updatedAt: Date.now(),
              tracks: cur.tracks.map((t) =>
                t.index === armedRef.current
                  ? { ...t, notes: [...t.notes, { pitch, startMs: started.startMs, durMs: endMs - started.startMs, velocity: started.velocity }] }
                  : t,
              ),
            };
            persistDraft(next);
          }
        }
      }
    },
    [persistDraft],
  );

  useEffect(() => core.devices.onInput((e) => handleNote(e.pitch, e.down)), [handleNote]);
  useComputerKeys(handleNote);

  const totalNotes = useMemo(() => draft.tracks.reduce((s, t) => s + t.notes.length, 0), [draft.tracks]);

  const updateTrack = (index: number, patch: Partial<RecordingTrack>) => {
    const next: RecordingDraft = {
      ...draft,
      updatedAt: Date.now(),
      tracks: draft.tracks.map((t) => (t.index === index ? { ...t, ...patch } : t)),
    };
    persistDraft(next);
  };

  const resetDraft = async () => {
    stopTransport();
    const fresh = blankDraft();
    setDraft(fresh);
    setRestored(false);
    setSavedSongId(null);
    await core.recorder?.clearDraft();
    announce('Started a new blank recording');
  };

  const saveAsSong = async () => {
    if (!core.recorder) return;
    setSaving(true);
    try {
      const next = { ...draft, name: saveTitle.trim() || draft.name || 'Untitled recording' };
      const { songId } = await core.recorder.saveSong(next);
      setSaveOpen(false);
      setRestored(false);
      setSavedSongId(songId);
      toasts.push({ kind: 'success', title: 'Saved to your library', body: next.name });
    } catch (e) {
      toasts.push({ kind: 'danger', title: 'Could not save recording', body: e instanceof Error ? e.message : undefined });
    } finally {
      setSaving(false);
    }
  };

  const exportMid = () => {
    if (!core.recorder) return;
    try {
      const bytes = core.recorder.exportMidiBytes(draft);
      const blob = new Blob([bytes.slice().buffer], { type: 'audio/midi' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${(draft.name.trim() || 'recording').replace(/[^A-Za-z0-9 _.-]/g, '_')}.mid`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      toasts.push({ kind: 'danger', title: 'Could not export MIDI', body: e instanceof Error ? e.message : undefined });
    }
  };

  if (!loaded) {
    return (
      <div className="mx-auto flex max-w-5xl flex-col gap-4 p-6" aria-busy="true">
        <Skeleton variant="row" />
        <Skeleton variant="tile" />
      </div>
    );
  }

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-5 p-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h2 className="flex items-center gap-2 text-lg font-semibold text-text">
            <Mic className="size-5 text-accent" aria-hidden="true" />
            Recorder (S13)
          </h2>
          <p className="text-sm text-text-muted">Record up to 6 tracks, overdub with playback, and save into your song library.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="ghost" icon={RotateCcw} onPress={() => void resetDraft()} isDisabled={mode !== 'idle'}>
            New blank
          </Button>
          <Button variant="secondary" icon={Download} onPress={exportMid} isDisabled={totalNotes === 0 || mode !== 'idle'}>
            Export .mid
          </Button>
          <Button
            icon={Save}
            isDisabled={totalNotes === 0 || mode !== 'idle'}
            onPress={() => {
              setSaveTitle(draft.name);
              setSaveOpen(true);
            }}
          >
            Save song
          </Button>
        </div>
      </header>

      {restored ? (
        <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-accent bg-surface px-4 py-2 text-sm text-text">
          <span>Restored unsaved recording ({totalNotes} notes).</span>
          <Button size="sm" variant="ghost" onPress={() => void resetDraft()}>
            Discard draft
          </Button>
        </div>
      ) : null}

      {savedSongId ? (
        <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-success bg-surface px-4 py-2 text-sm text-text">
          <span>Recording saved to your song library.</span>
          <Button size="sm" onPress={() => navigate(`/song/${encodeURIComponent(savedSongId)}/setup`)}>
            Practice this recording
          </Button>
        </div>
      ) : null}

      <section aria-label="Transport" className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-surface p-4">
        <Button
          variant={mode === 'recording' ? 'danger' : 'primary'}
          icon={mode === 'recording' ? Square : Mic}
          onPress={() => (mode === 'recording' ? stopTransport() : startPlaybackOrRecord('recording'))}
        >
          {mode === 'recording' ? 'Stop recording' : 'Record'}
        </Button>
        <Button
          variant="secondary"
          icon={mode === 'playing' ? Square : Play}
          isDisabled={totalNotes === 0 || mode === 'recording'}
          onPress={() => (mode === 'playing' ? stopTransport() : startPlaybackOrRecord('playing'))}
        >
          {mode === 'playing' ? 'Stop playback' : 'Play'}
        </Button>
        <span className="min-w-20 text-sm font-semibold tabular-nums text-text">
          {(elapsedMs / 1000).toFixed(1)}s
        </span>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            isDisabled={mode === 'recording' || draft.bpm <= 40}
            onPress={() => persistDraft({ ...draft, bpm: Math.max(40, draft.bpm - 5) })}
          >
            -5 BPM
          </Button>
          <span className="text-sm tabular-nums text-text">{draft.bpm} BPM</span>
          <Button
            size="sm"
            variant="secondary"
            isDisabled={mode === 'recording' || draft.bpm >= 240}
            onPress={() => persistDraft({ ...draft, bpm: Math.min(240, draft.bpm + 5) })}
          >
            +5 BPM
          </Button>
        </div>
        <SelectField
          className="w-36"
          label="Snap"
          value={draft.snap}
          options={[
            { id: 'off', label: 'Off' },
            { id: '8th', label: 'Nearest 1/8' },
            { id: '16th', label: 'Nearest 1/16' },
          ]}
          onChange={(v) => persistDraft({ ...draft, snap: v as RecordingDraft['snap'] })}
        />
        <Toggle label="Metronome" isSelected={metronome} onChange={setMetronome} />
      </section>

      <section aria-label="Tracks" className="grid gap-2">
        {draft.tracks.map((t) => {
          const isArmed = armed === t.index;
          return (
            <div
              key={t.index}
              className={`flex flex-wrap items-center gap-3 rounded-lg border p-3 ${isArmed ? 'border-accent bg-surface-raised' : 'border-border bg-surface'}`}
            >
              <Button
                size="sm"
                variant={isArmed ? 'primary' : 'secondary'}
                aria-pressed={isArmed}
                onPress={() => setArmed(t.index)}
              >
                {isArmed ? `Armed: ${t.name}` : `Arm ${t.name}`}
              </Button>
              <SelectField
                className="w-48"
                label={`Instrument for ${t.name}`}
                value={String(t.program)}
                options={POPULAR_PROGRAMS.map((p) => ({ id: String(p), label: gmName(p) }))}
                onChange={(v) => updateTrack(t.index, { program: Number(v) })}
              />
              <Button
                size="sm"
                variant="secondary"
                onPress={() => updateTrack(t.index, { hand: t.hand === 'right' ? 'left' : 'right' })}
              >
                {t.hand === 'right' ? 'Right hand' : 'Left hand'}
              </Button>
              <span className="ml-auto text-xs tabular-nums text-text-muted">
                {t.notes.length} {t.notes.length === 1 ? 'note' : 'notes'}
              </span>
              <IconButton
                icon={t.muted ? VolumeX : Volume2}
                variant="toggle"
                aria-label={t.muted ? `Unmute ${t.name}` : `Mute ${t.name}`}
                pressed={!t.muted}
                onPressedChange={(on) => updateTrack(t.index, { muted: !on })}
              />
              <IconButton
                icon={Trash2}
                aria-label={`Clear ${t.name}`}
                isDisabled={t.notes.length === 0 || mode !== 'idle'}
                onPress={() => updateTrack(t.index, { notes: [] })}
              />
            </div>
          );
        })}
      </section>

      <div className="overflow-hidden rounded-lg border border-border bg-highway-bg">
        <Keyboard from={48} to={72} height={140} labels="note" states={pressed} computerKeys={computerKeyLabels} onNote={handleNote} />
      </div>

      <Dialog
        isOpen={saveOpen}
        onOpenChange={setSaveOpen}
        title="Save recording as song"
        description="Adds your multi-track recording to your song library so you can practice and score it."
        confirmLabel={saving ? 'Saving…' : 'Save song'}
        onConfirm={() => void saveAsSong()}
      >
        <div className="pt-2">
          <TextField label="Song title" value={saveTitle} onChange={setSaveTitle} autoFocus />
        </div>
      </Dialog>
    </div>
  );
}
