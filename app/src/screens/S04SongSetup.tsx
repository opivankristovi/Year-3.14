import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'wouter';
import { Music2, Play, Settings2, TriangleAlert } from 'lucide-react';
import { core, type Mode, type ProgressEntry, type SongPart, type SongRanges, type SongSummary } from '../core';
import {
  Button,
  DifficultyPips,
  EmptyState,
  FitSummary,
  GradeBadge,
  HandPicker,
  ModePicker,
  Skeleton,
  SpeedStepper,
  Toggle,
  cn,
  focusRing,
  icSm,
  type HandChoice,
  type PlayMode,
} from '../components';
import { fitOf, isRestricted, keyboardOf, type Keyboard } from '../play/fit';
import { decodeParam, navigate } from '../shell/hashRouter';

const toCore: Record<PlayMode, Mode> = { practice: 'melody', rhythm: 'rhythm', performance: 'performance' };
const modeName: Record<Mode, string> = { melody: 'Practice', rhythm: 'Rhythm', performance: 'Performance' };

interface Choice {
  mode: PlayMode;
  hand: HandChoice;
  speed: number;
  /** Fold the notes the keyboard cannot reach into its range (octave shifts). Remembered per song. */
  fold: boolean;
}

const storeKey = (songId: string) => `keystrike.setup.${songId}`;

/** Last choices per song live in localStorage; it can be missing or blocked, so every access is guarded. */
function loadChoice(songId: string): Partial<Choice> {
  try {
    const raw = window.localStorage.getItem(storeKey(songId));
    return raw ? (JSON.parse(raw) as Partial<Choice>) : {};
  } catch {
    return {};
  }
}
function saveChoice(songId: string, c: Choice) {
  try {
    window.localStorage.setItem(storeKey(songId), JSON.stringify(c));
  } catch {
    /* storage unavailable: choices just are not remembered */
  }
}

const minutes = (ms: number) => {
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** A hand has a part when some drawn, non-drum part with notes is assigned to it (a custom split covers both). */
function handParts(parts: SongPart[], hand: 'left' | 'right'): boolean {
  return parts.some((p) => !p.isDrums && p.noteCount > 0 && p.colour !== 'hidden' && (p.hand === hand || p.hand === 'custom'));
}

function unavailableHands(parts: SongPart[]): Partial<Record<HandChoice, string>> {
  const left = handParts(parts, 'left');
  const right = handParts(parts, 'right');
  const out: Partial<Record<HandChoice, string>> = {};
  if (!left) out.left = 'No part on this hand';
  if (!right) out.right = 'No part on this hand';
  if (!left || !right) out.both = 'Needs a part for each hand';
  if (!parts.some((p) => p.noteCount > 0 && p.colour !== 'hidden')) out.watch = 'No notes to play';
  return out;
}

function bestPerMode(progress: ProgressEntry[]) {
  const best = new Map<Mode, ProgressEntry>();
  for (const p of progress) {
    const cur = best.get(p.mode);
    if (!cur || p.bestScore > cur.bestScore) best.set(p.mode, p);
  }
  return best;
}

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <div>
        <h2 className="text-base font-semibold text-text">{title}</h2>
        {hint ? <p className="text-sm text-text-muted">{hint}</p> : null}
      </div>
      {children}
    </section>
  );
}

/** S04: how do you want to play this song. Route /song/:songId/setup; Play goes to /play/:songId?mode=&hand=&speed=. */
export default function SetupScreen() {
  const { songId: rawSongId } = useParams<{ songId: string }>();
  const songId = decodeParam(rawSongId);
  const [song, setSong] = useState<SongSummary | null | undefined>(undefined); // undefined = loading, null = not found
  const [parts, setParts] = useState<SongPart[]>([]);
  const [progress, setProgress] = useState<ProgressEntry[]>([]);
  const [choice, setChoice] = useState<Choice | null>(null);
  const [ranges, setRanges] = useState<SongRanges | null>(null);
  const [keyboard, setKeyboard] = useState<Keyboard | null>(null);
  const [hasInput, setHasInput] = useState(false);

  useEffect(() => {
    let live = true;
    setSong(undefined);
    setChoice(null);
    void Promise.all([
      core.library.get(songId),
      core.library.parts(songId),
      core.library.progress(songId),
      core.library.songRanges([songId]),
      core.devices.profile(),
    ]).then(([s, p, pr, r, prof]) => {
      if (!live) return;
      setSong(s);
      setParts(p);
      setProgress(pr);
      setRanges(r[songId] ?? null);
      setKeyboard(keyboardOf(prof));
      setHasInput(!!prof.inputName);
      const unavailable = unavailableHands(p);
      const saved = loadChoice(songId);
      const fallback: HandChoice = !unavailable.both ? 'both' : !unavailable.right ? 'right' : !unavailable.left ? 'left' : 'watch';
      // "?preset=ranked" (the daily challenge, a leaderboard link) starts on Performance, both hands, full speed.
      const ranked = new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('preset') === 'ranked';
      if (ranked) saved.mode = 'performance', saved.hand = 'both', saved.speed = 100;
      const hand = saved.hand && !unavailable[saved.hand] ? saved.hand : fallback;
      const mode = saved.mode && ['practice', 'rhythm', 'performance'].includes(saved.mode) ? saved.mode : 'practice';
      const speed = typeof saved.speed === 'number' && saved.speed >= 25 && saved.speed <= 150 ? saved.speed : 100;
      setChoice({ mode, hand, speed, fold: saved.fold === true });
    });
    return () => {
      live = false;
    };
  }, [songId]);

  const unavailable = useMemo(() => unavailableHands(parts), [parts]);
  const bests = useMemo(() => bestPerMode(progress), [progress]);

  if (song === undefined) {
    return (
      <div className="mx-auto flex max-w-3xl flex-col gap-4 p-6" aria-busy="true" aria-label="Loading song">
        <Skeleton variant="table-row" />
        <Skeleton variant="tile" />
        <Skeleton variant="tile" />
        <Skeleton variant="row" />
      </div>
    );
  }
  if (song === null) {
    return (
      <div className="flex min-h-full items-center justify-center p-6">
        <EmptyState
          icon={Music2}
          title="That song is not in your library"
          description="It may have been removed, or the link is out of date."
          action={<Button onPress={() => navigate('/songs')}>Back to songs</Button>}
        />
      </div>
    );
  }
  if (song.parseError) {
    return (
      <div className="flex min-h-full items-center justify-center p-6">
        <EmptyState
          icon={TriangleAlert}
          title={`${song.title} could not be read`}
          description={song.parseError}
          action={<Button onPress={() => navigate(`/songs?song=${encodeURIComponent(song.id)}`)}>Back to songs</Button>}
        />
      </div>
    );
  }
  if (!choice) return null;

  const update = (patch: Partial<Choice>) => setChoice({ ...choice, ...patch });
  const watching = choice.hand === 'watch';
  const ranked = choice.mode !== 'practice' && !watching;

  // The range of the notes you will play (Watch plays them all), against the keyboard saved on the Devices screen.
  const handRange = ranges ? (choice.hand === 'left' ? ranges.left : choice.hand === 'right' ? ranges.right : ranges.both) : null;
  const fit = keyboard ? fitOf(handRange, keyboard) : null;
  const folding = choice.fold && !!fit && !fit.fits;
  const handLabel = choice.hand === 'left' ? 'your left hand' : choice.hand === 'right' ? 'your right hand' : 'both hands';

  const play = () => {
    saveChoice(song.id, choice);
    const q = new URLSearchParams({ mode: toCore[choice.mode], hand: choice.hand, speed: String(choice.speed) });
    if (folding) q.set('fold', '1');
    navigate(`/play/${encodeURIComponent(song.id)}?${q}`);
  };

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-8 p-6">
      <header className="flex flex-col gap-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-xl font-semibold text-text">{song.title}</h2>
            <p className="text-sm text-text-muted">
              {song.composer ?? 'Unknown composer'}
              {song.arranger ? ` · arr. ${song.arranger}` : ''}
            </p>
          </div>
          <dl className="flex items-center gap-4 text-sm">
            <div className="flex items-center gap-2">
              <dt className="text-text-muted">Difficulty</dt>
              <dd>{song.difficulty ? <DifficultyPips value={song.difficulty} /> : '–'}</dd>
            </div>
            <div className="flex items-center gap-2">
              <dt className="text-text-muted">Length</dt>
              <dd className="tabular-nums text-text">{minutes(song.durationMs)}</dd>
            </div>
          </dl>
        </div>
        <ul aria-label="Your best grades" className="flex flex-wrap gap-2">
          {(['melody', 'rhythm', 'performance'] as const).map((m) => {
            const b = bests.get(m);
            return (
              <li key={m} className="flex items-center gap-2 rounded-pill border border-border bg-surface px-3 py-1 text-sm">
                <span className="text-text-muted">{modeName[m]}</span>
                {b?.bestGrade ? <GradeBadge grade={b.bestGrade} /> : null}
                <span className="tabular-nums text-text">{b ? `${b.bestScore} / 100` : 'Not played'}</span>
              </li>
            );
          })}
        </ul>
      </header>

      <Section title="Mode" hint={watching ? 'Watch just plays the song, so the mode does not change anything.' : undefined}>
        <ModePicker value={choice.mode} onChange={(mode) => update({ mode })} />
      </Section>

      <Section title="Which hand">
        <HandPicker value={choice.hand} onChange={(hand) => update({ hand })} unavailable={unavailable} />
        <Link href={`/song/${encodeURIComponent(song.id)}/parts`} className={cn('inline-flex w-fit items-center gap-2 text-sm text-accent underline underline-offset-2', focusRing)}>
          <Settings2 {...icSm} />
          Hands, colours and instruments
        </Link>
      </Section>

      {keyboard && ranges ? (
        <Section
          title="Your keyboard"
          hint={isRestricted(keyboard) || hasInput ? undefined : 'Songs are checked against the key range saved in Devices.'}
        >
          <FitSummary range={handRange} keyboard={keyboard} hasProfile={hasInput || isRestricted(keyboard)} handLabel={handLabel} />
          {fit && !fit.fits ? (
            <div className="flex flex-col gap-1">
              <Toggle label="Fold into my range" isSelected={choice.fold} onChange={(fold) => update({ fold })} />
              <p className="text-sm text-text-muted">
                Moves every note you cannot reach up or down by whole octaves, each hand on its own, and keeps the order. Notes that land on
                the same key merge into one.
              </p>
              <p className="text-sm text-text-muted">Folded charts are ranked separately.</p>
            </div>
          ) : null}
        </Section>
      ) : null}

      <Section title="Speed" hint="Slowing the tempo widens the song clock while keeping your real-time hit windows crisp.">
        <SpeedStepper value={choice.speed} onChange={(speed) => update({ speed })} ranked={ranked} />
      </Section>

      <div className="flex flex-wrap items-center gap-3">
        <Button size="lg" icon={Play} onPress={play}>
          Play
        </Button>
        {ranked && choice.speed === 100 ? (
          <p className="text-sm text-text-muted">{folding ? 'This run can be ranked, on the folded board.' : 'This run can be ranked.'}</p>
        ) : null}
      </div>
    </div>
  );
}
