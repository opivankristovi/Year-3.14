import { GridList, GridListItem } from 'react-aria-components';
import { ArrowLeftRight, Check, FileMusic, Music2, TriangleAlert } from 'lucide-react';
import { DifficultyPips, GradeBadge } from './Difficulty';
import { StarRating } from './StarRating';
import { cn, focusRingData, ic, icSm, type Grade } from './ui';

export type SongKind = 'catalogue' | 'user' | 'broken';

export interface Song {
  id: string;
  title: string;
  composer: string;
  arranger?: string;
  difficulty: number;
  kind: SongKind;
  bestGrade?: Grade;
  bestScore?: number;
  rating?: number;
  /** Shown for kind="broken". */
  error?: string;
  previewing?: boolean;
  /** Does it fit the player's keyboard (S14)? `label` is the words shown: "Fits", "Needs 12 keys more". Absent = no badge. */
  fit?: { fits: boolean; label: string };
}

function Equaliser() {
  return (
    <span aria-hidden="true" className="flex h-4 items-end gap-0.5 text-accent">
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className="kt-eq block h-full w-1 rounded-sm bg-accent"
          style={{ animationDelay: `${i * 120}ms` }}
        />
      ))}
    </span>
  );
}

function RowContent({ song }: { song: Song }) {
  const { kind } = song;
  const Lead = kind === 'broken' ? TriangleAlert : kind === 'user' ? FileMusic : Music2;
  return (
    <>
      <span
        aria-hidden="true"
        className="absolute inset-y-0 left-0 w-1 bg-accent opacity-0 group-data-[selected]:opacity-100"
      />
      <span className="flex size-6 shrink-0 items-center justify-center">
        {song.previewing ? (
          <Equaliser />
        ) : (
          <Lead {...ic} className={cn(kind === 'broken' ? 'text-danger' : 'text-text-muted')} />
        )}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className={cn('truncate text-base font-semibold', 'text-text')}>
          {song.title}
        </span>
        {kind === 'broken' ? (
          <span className="truncate text-xs text-danger">{song.error ?? 'This file could not be read.'}</span>
        ) : (
          <span className="truncate text-xs text-text-muted">
            {song.composer}
            {song.arranger ? ` · ${song.arranger}` : ''}
            {kind === 'user' ? ' · Your file' : ''}
          </span>
        )}
      </span>
      {kind !== 'broken' ? (
        <>
          {song.fit ? (
            <span
              data-testid="fit-badge"
              data-fits={song.fit.fits}
              className={cn(
                'inline-flex shrink-0 items-center gap-1 rounded-pill border px-2 py-0.5 text-xs',
                song.fit.fits ? 'border-border text-text-muted' : 'border-warning text-warning',
              )}
            >
              {song.fit.fits ? <Check {...icSm} /> : <ArrowLeftRight {...icSm} />}
              {song.fit.label}
            </span>
          ) : null}
          <span className="hidden shrink-0 sm:block">
            <DifficultyPips value={song.difficulty} />
          </span>
          <span className="flex w-8 shrink-0 justify-center">
            {song.bestGrade ? <GradeBadge grade={song.bestGrade} /> : <span className="text-text-muted">–</span>}
          </span>
          <span className="w-16 shrink-0 text-right text-sm text-text-muted tabular-nums">
            {song.bestScore !== undefined ? `${song.bestScore} / 100` : ''}
          </span>
          <span className="hidden shrink-0 md:block">
            <StarRating value={song.rating ?? 0} />
          </span>
        </>
      ) : null}
    </>
  );
}

export interface SongListProps {
  songs: Song[];
  selectedId?: string | null;
  onSelect?: (id: string | null) => void;
  /** Enter on a row. */
  onOpen?: (id: string) => void;
  /** Space on a row starts or stops its preview. */
  onTogglePreview?: (id: string) => void;
  'aria-label'?: string;
}

/** React Aria GridList: arrows move, Enter opens, Space toggles preview. */
export function SongList({ songs, selectedId, onSelect, onOpen, onTogglePreview, ...rest }: SongListProps) {
  return (
    <div
      onKeyDownCapture={(e) => {
        if (!onTogglePreview || (e.key !== ' ' && e.key !== 'Spacebar')) return;
        const row = (e.target as HTMLElement).closest<HTMLElement>('[data-song-id]');
        // Only when the row itself has focus, so controls inside a row keep Space.
        if (!row || row !== e.target) return;
        e.preventDefault();
        e.stopPropagation();
        onTogglePreview(row.dataset.songId!);
      }}
    >
    <GridList
      aria-label={rest['aria-label'] ?? 'Songs'}
      selectionMode="single"
      selectionBehavior="replace"
      disallowEmptySelection={false}
      selectedKeys={selectedId ? [selectedId] : []}
      onSelectionChange={(keys) => {
        const k = [...keys][0];
        onSelect?.(k !== undefined ? String(k) : null);
      }}
      onAction={(key) => onOpen?.(String(key))}
      className="flex flex-col gap-1"
    >
      {songs.map((song) => (
        <SongRow key={song.id} song={song} />
      ))}
    </GridList>
    </div>
  );
}

export function SongRow({ song }: { song: Song }) {
  const label = `${song.title}, ${song.composer}${
    song.kind === 'broken' ? `, error: ${song.error ?? 'unreadable'}` : ''
  }${song.previewing ? ', previewing' : ''}${song.fit ? (song.fit.fits ? ', fits your keyboard' : `, ${song.fit.label.toLowerCase()} for your keyboard`) : ''}`;
  return (
    <GridListItem
      id={song.id}
      data-song-id={song.id}
      textValue={label}
      isDisabled={false}
      className={cn(
        'group relative flex min-h-14 items-center gap-4 rounded-md bg-transparent px-4 py-2',
        'cursor-default transition-colors duration-(--kt-motion-fast) ease-out',
        'data-[hovered]:bg-surface-raised/60 data-[selected]:bg-surface-raised',
        focusRingData,
      )}
    >
      <RowContent song={song} />
    </GridListItem>
  );
}
