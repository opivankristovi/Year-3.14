import { useEffect, useState } from 'react';
import { Medal, Music2, Pause, Play, Trash2, X } from 'lucide-react';
import { core, type PitchRange, type SongSummary } from '../core';
import { navigate } from '../shell/hashRouter';
import { Button, DifficultyPips, Dialog, EmptyState, FitSummary, GradeBadge, IconButton, StarRating } from '../components';
import { isRestricted, keyboardOf, type Keyboard } from '../play/fit';

export interface SongDetailPanelProps {
  song: SongSummary | null;
  previewing: boolean;
  onTogglePreview: (id: string) => void;
  onPlay: (song: SongSummary) => void;
  onRate: (id: string, rating: number) => void;
  onDelete: (id: string) => void;
  /** Shown as a close button in the overlay layout. */
  onClose?: () => void;
}

const minutes = (ms: number) => {
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** S03: detail panel for the selected song. Docked beside the list on wide windows, a sheet over it on narrow ones. */
export function SongDetailPanel({ song, previewing, onTogglePreview, onPlay, onRate, onDelete, onClose }: SongDetailPanelProps) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [boardHash, setBoardHash] = useState<string | null>(null);
  const songId = song?.id;
  const hasBoard = !!song && !song.parseError;
  const [range, setRange] = useState<PitchRange | null | undefined>(undefined); // undefined = loading
  const [keyboard, setKeyboard] = useState<Keyboard | null>(null);
  const [hasInput, setHasInput] = useState(false);

  // The range both hands play, against the key bounds saved on the Devices screen.
  useEffect(() => {
    setRange(undefined);
    if (!songId || !hasBoard) return;
    let live = true;
    void Promise.all([core.library.songRanges([songId]), core.devices.profile()]).then(([r, p]) => {
      if (!live) return;
      setRange(r[songId]?.both ?? null);
      setKeyboard(keyboardOf(p));
      setHasInput(!!p.inputName);
    });
    return () => {
      live = false;
    };
  }, [songId, hasBoard]);

  // The leaderboard identity of this song with both hands (the default of the setup screen and of the daily challenge).
  useEffect(() => {
    setBoardHash(null);
    if (!songId || !hasBoard) return;
    let live = true;
    void core.library.chartHash(songId, 'both').then((h) => live && setBoardHash(h));
    return () => {
      live = false;
    };
  }, [songId, hasBoard]);

  if (!song) {
    return <EmptyState icon={Music2} title="Pick a song to see details" />;
  }
  const broken = !!song.parseError;
  const mine = song.source !== 'built_in';

  return (
    <section aria-label={song.title} className="flex flex-col gap-4 p-4">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <h2 className="text-xl font-semibold text-text">{song.title}</h2>
          <p className="text-sm text-text-muted">
            {song.composer ?? 'Unknown composer'}
            {song.arranger ? ` · arr. ${song.arranger}` : ''}
          </p>
        </div>
        {onClose ? <IconButton icon={X} aria-label="Close details" onPress={onClose} /> : null}
      </div>

      {broken ? (
        <p role="alert" className="rounded-md border border-danger p-3 text-sm text-danger">
          {song.parseError}
        </p>
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
            <div>
              <dt className="text-text-muted">Difficulty</dt>
              <dd className="pt-1">{song.difficulty ? <DifficultyPips value={song.difficulty} /> : '–'}</dd>
            </div>
            <div>
              <dt className="text-text-muted">Length</dt>
              <dd className="tabular-nums text-text">{minutes(song.durationMs)}</dd>
            </div>
            <div>
              <dt className="text-text-muted">Best score</dt>
              <dd className="flex items-center gap-2 tabular-nums text-text">
                {song.bestGrade ? <GradeBadge grade={song.bestGrade} /> : null}
                {song.bestScore !== null ? `${song.bestScore} / 100` : 'Not played yet'}
              </dd>
            </div>
            <div>
              <dt className="text-text-muted">Played</dt>
              <dd className="tabular-nums text-text">{song.playCount === 1 ? 'Once' : `${song.playCount} times`}</dd>
            </div>
          </dl>

          {range !== undefined && keyboard ? (
            <section aria-label="Range and your keyboard" className="flex flex-col gap-2 rounded-md border border-border p-3">
              <FitSummary range={range} keyboard={keyboard} hasProfile={hasInput || isRestricted(keyboard)} />
            </section>
          ) : null}

          {song.tags.length ? (
            <ul aria-label="Tags" className="flex flex-wrap gap-1">
              {song.tags.map((t) => (
                <li key={t} className="rounded-pill border border-border px-2 py-0.5 text-xs text-text-muted">
                  {t}
                </li>
              ))}
            </ul>
          ) : null}

          <div className="flex items-center gap-3">
            <Button variant="secondary" icon={previewing ? Pause : Play} onPress={() => onTogglePreview(song.id)}>
              {previewing ? 'Stop preview' : 'Preview'}
            </Button>
          </div>

          <StarRating value={song.rating ?? 0} onChange={(r) => onRate(song.id, r)} />
        </>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {!broken ? (
          <Button size="lg" icon={Play} onPress={() => onPlay(song)}>
            Continue
          </Button>
        ) : null}
        {mine ? (
          <Button variant="ghost" icon={Trash2} onPress={() => setConfirmDelete(true)}>
            Remove
          </Button>
        ) : null}
      </div>

      {!broken ? (
        <div className="flex flex-col gap-1">
          <Button
            variant="secondary"
            icon={Medal}
            isDisabled={!core.online.configured() || !boardHash}
            onPress={() => boardHash && navigate(`/leaderboard/${boardHash}?mode=performance`)}
          >
            Leaderboard
          </Button>
          {!core.online.configured() ? (
            <p className="text-xs text-text-muted">Leaderboards are off in this build.</p>
          ) : !boardHash ? (
            <p className="text-xs text-text-muted">This song has no board for both hands.</p>
          ) : null}
        </div>
      ) : null}

      <Dialog
        variant="destructive"
        isOpen={confirmDelete}
        onOpenChange={setConfirmDelete}
        title="Remove this song?"
        description={`"${song.title}" will be removed from your library. Your original file is not touched.`}
        confirmLabel="Remove"
        onConfirm={() => {
          setConfirmDelete(false);
          onDelete(song.id);
        }}
      />
    </section>
  );
}
