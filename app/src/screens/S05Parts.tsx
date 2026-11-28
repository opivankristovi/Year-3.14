import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'wouter';
import { CircleAlert, Music2, Save, Wand2 } from 'lucide-react';
import { core, type PartHand, type SongPart, type SongSummary } from '../core';
import { Button, Dialog, EmptyState, Skeleton, useAnnounce, useToasts } from '../components';
import { GmMissingNote } from '../components/GmSoundsPanel';
import { PartBox, partTitle } from '../components/PartBox';
import { decodeParam, navigate } from '../shell/hashRouter';
import { useLeaveGuard } from '../shell/useLeaveGuard';

/** The library keeps each part's original hand next to it; the contract type does not mention it. */
type PartWithDefault = SongPart & { defaultHand?: PartHand };

const same = (a: SongPart[], b: SongPart[]) => JSON.stringify(a) === JSON.stringify(b);

const defaultsOf = (p: PartWithDefault): Partial<SongPart> => ({
  program: p.defaultProgram,
  hand: p.defaultHand ?? (p.isDrums ? 'background' : p.hand),
  colour: null,
  sounded: true,
});
const isModified = (p: PartWithDefault) => {
  const d = defaultsOf(p);
  return p.program !== d.program || p.hand !== d.hand || p.colour !== d.colour || p.sounded !== d.sounded;
};

/** Auto colours: left and right use their hand colours, background parts are hidden, custom parts follow their hand. */
const autoColour = (hand: PartHand): string | null =>
  hand === 'left' ? 'hand-left' : hand === 'right' ? 'hand-right' : hand === 'background' ? 'hidden' : null;

/** S05: map each MIDI part to a hand, a colour, an instrument and sound on/off. */
export default function PartsScreen() {
  const { songId: rawSongId } = useParams<{ songId: string }>();
  const songId = decodeParam(rawSongId);
  const toasts = useToasts();
  const announce = useAnnounce();
  const [status, setStatus] = useState<'loading' | 'error' | 'ready'>('loading');
  const [error, setError] = useState('');
  const [song, setSong] = useState<SongSummary | null>(null);
  const [parts, setParts] = useState<PartWithDefault[]>([]);
  const [saved, setSaved] = useState<PartWithDefault[]>([]);
  const [saving, setSaving] = useState(false);
  const [asking, setAsking] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    setStatus('loading');
    Promise.all([core.library.get(songId), core.library.parts(songId)])
      .then(([s, p]) => {
        if (!live) return;
        if (!s) {
          setError('This song is not in your library any more.');
          setStatus('error');
          return;
        }
        setSong(s);
        setParts(p);
        setSaved(p);
        setStatus('ready');
      })
      .catch((e: unknown) => {
        if (!live) return;
        setError(e instanceof Error ? e.message : 'The parts could not be loaded.');
        setStatus('error');
      });
    return () => {
      live = false;
    };
  }, [songId, attempt]);

  const dirty = status === 'ready' && !same(parts, saved);
  const skipFlush = useRef(false);
  const latest = useRef({ parts, dirty, songId });
  latest.current = { parts, dirty, songId };

  // Leaving by any route other than Discard keeps the work: it is written on the way out.
  useEffect(
    () => () => {
      const l = latest.current;
      if (l.dirty && !skipFlush.current) void core.library.saveParts(l.songId, l.parts);
    },
    [],
  );

  const back = `/song/${encodeURIComponent(songId)}/setup`;
  const leave = useCallback(() => {
    if (latest.current.dirty) setAsking(true);
    else navigate(back);
  }, [back]);
  useLeaveGuard(dirty, leave);

  const patch = (index: number, p: Partial<SongPart>) =>
    setParts((cur) => cur.map((x) => (x.index === index ? { ...x, ...p } : x)));

  const save = async () => {
    setSaving(true);
    try {
      await core.library.saveParts(songId, parts);
      setSaved(parts);
      toasts.push({ kind: 'success', title: 'Parts saved' });
    } catch (e) {
      toasts.push({ kind: 'danger', title: 'Could not save', body: e instanceof Error ? e.message : undefined });
    } finally {
      setSaving(false);
    }
  };

  const copy = (from: PartWithDefault, to: number | 'all') => {
    const src = { program: from.program, hand: from.hand, colour: from.colour, sounded: from.sounded };
    setParts((cur) => cur.map((x) => (x.index !== from.index && (to === 'all' || x.index === to) ? { ...x, ...src, program: x.isDrums ? x.program : src.program } : x)));
    const target = to === 'all' ? 'all other parts' : partTitle(parts.find((p) => p.index === to) ?? from, (to as number) + 1);
    announce(`Copied settings from ${partTitle(from, from.index + 1)} to ${target}`);
  };

  const autoColours = () => {
    setParts((cur) => cur.map((x) => ({ ...x, colour: autoColour(x.hand) })));
    announce('Colours set from hands');
  };

  if (status === 'loading') {
    return (
      <div className="mx-auto flex max-w-5xl flex-col gap-4 p-6" aria-busy="true">
        <p className="sr-only" role="status">
          Loading parts
        </p>
        <Skeleton variant="row" />
        <div className="grid gap-4 lg:grid-cols-2">
          <Skeleton variant="tile" />
          <Skeleton variant="tile" />
        </div>
      </div>
    );
  }
  if (status === 'error') {
    return (
      <div className="flex min-h-full items-center justify-center p-6">
        <EmptyState
          icon={CircleAlert}
          title="Could not open this song"
          description={error}
          action={
            <div className="flex gap-2">
              <Button variant="secondary" onPress={() => setAttempt((n) => n + 1)}>
                Try again
              </Button>
              <Button variant="ghost" onPress={() => navigate('/songs')}>
                Back to songs
              </Button>
            </div>
          }
        />
      </div>
    );
  }

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-5 p-6">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1 basis-64">
          <h2 className="truncate text-xl font-semibold text-text" title={song?.title}>
            {song?.title}
          </h2>
          <p className="text-sm text-text-muted">
            {parts.length === 1 ? '1 part' : `${parts.length} parts`}. Choose who plays what, how it looks and how it sounds.
          </p>
        </div>
        {dirty ? (
          <span role="status" className="rounded-pill border border-warning px-3 py-1 text-xs text-warning">
            Unsaved changes
          </span>
        ) : null}
        <Button variant="secondary" icon={Wand2} onPress={autoColours} isDisabled={!parts.length}>
          Auto colours
        </Button>
        <Button icon={Save} onPress={save} loading={saving} isDisabled={!dirty}>
          Save
        </Button>
      </div>

      <GmMissingNote />

      {parts.length === 0 ? (
        <EmptyState
          icon={Music2}
          title="This song has no parts"
          description={song?.parseError ?? 'The file did not contain any notes, so there is nothing to set up.'}
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {parts.map((p) => (
            <PartBox
              key={p.index}
              part={p}
              position={p.index + 1}
              copyTargets={parts
                .filter((o) => o.index !== p.index)
                .map((o) => ({ index: o.index, label: `Copy to ${partTitle(o, o.index + 1)}` }))}
              splitHref={`/song/${encodeURIComponent(songId)}/parts/${p.index}/split`}
              modified={isModified(p)}
              onChange={(c) => patch(p.index, c)}
              onCopyTo={(t) => copy(p, t)}
              onReset={() => {
                patch(p.index, defaultsOf(p));
                announce(`${partTitle(p, p.index + 1)} reset to defaults`);
              }}
            />
          ))}
        </div>
      )}

      <Dialog
        isOpen={asking}
        onOpenChange={setAsking}
        title="Save your changes?"
        description="You changed how some parts look or sound. Save them before you go back?"
        confirmLabel="Save and go back"
        cancelLabel="Keep editing"
        onConfirm={() => {
          setAsking(false);
          void core.library.saveParts(songId, parts).then(() => {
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
