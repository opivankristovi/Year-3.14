import { useCallback, useEffect, useState } from 'react';
import { useParams, useSearch } from 'wouter';
import { FolderPlus, SearchX } from 'lucide-react';
import { core, type SongGroup, type SongRanges, type SongSummary, type SortKey as CoreSortKey } from '../core';
import {
  Breadcrumb,
  Button,
  EmptyState,
  GroupTile,
  SearchField,
  Skeleton,
  SongList,
  SortBar,
  Toggle,
  cn,
  type Song,
  type SortDir,
  type SortKey,
} from '../components';
import { decodeParam, navigate } from '../shell/hashRouter';
import { fitLabel, fitOf, isRestricted, keyboardName, keyboardOf, type Keyboard } from '../play/fit';
import { SongDetailPanel } from './S03SongDetail';

const coreKey: Record<SortKey, CoreSortKey> = {
  points: 'points',
  title: 'title',
  lastPlayed: 'last_played',
  playCount: 'play_count',
  rating: 'rating',
  difficulty: 'difficulty',
};

const FIT_KEY = 'keystrike.fitFilter';
function loadFitOnly(): boolean {
  try {
    return window.localStorage.getItem(FIT_KEY) === '1';
  } catch {
    return false; // storage blocked: the filter just is not remembered
  }
}

function toRow(s: SongSummary, previewing: string | null, ranges: Record<string, SongRanges> | null, kb: Keyboard | null): Song {
  const fit = kb && ranges ? fitOf(ranges[s.id]?.both, kb) : null;
  return {
    fit: fit ? { fits: fit.fits, label: fitLabel(fit) } : undefined,
    id: s.id,
    title: s.title,
    composer: s.composer ?? 'Unknown composer',
    arranger: s.arranger ?? undefined,
    difficulty: s.difficulty ?? 1,
    kind: s.parseError ? 'broken' : s.source === 'built_in' ? 'catalogue' : 'user',
    bestGrade: s.bestGrade ?? undefined,
    bestScore: s.bestScore ?? undefined,
    rating: s.rating ?? undefined,
    error: s.parseError ?? undefined,
    previewing: previewing === s.id,
  };
}

/**
 * S02 song list with the S03 detail panel. Routes: /songs and /songs/:groupId. The selected song is the "?song=<id>"
 * search parameter, so a selection survives a reload and can be linked to.
 */
export default function SongsScreen() {
  const { groupId: rawGroupId } = useParams<{ groupId?: string }>();
  const groupId = decodeParam(rawGroupId) || 'all';
  const selectedId = new URLSearchParams(useSearch()).get('song');

  const [groups, setGroups] = useState<SongGroup[]>([]);
  const [songs, setSongs] = useState<SongSummary[] | null>(null);
  const [text, setText] = useState('');
  const [sort, setSort] = useState<{ key: SortKey; dir: SortDir }>({ key: 'title', dir: 'asc' });
  const [previewing, setPreviewing] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [keyboard, setKeyboard] = useState<Keyboard | null>(null); // the S14 key bounds
  const [ranges, setRanges] = useState<Record<string, SongRanges> | null>(null);
  const [fitOnly, setFitOnly] = useState(loadFitOnly);
  // Only a keyboard smaller than 88 keys makes fitting a question.
  const restricted = !!keyboard && isRestricted(keyboard);

  useEffect(() => {
    let live = true;
    void core.devices.profile().then((p) => live && setKeyboard(keyboardOf(p)));
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    let live = true;
    void core.library.groups().then((g) => live && setGroups(g));
    return () => {
      live = false;
    };
  }, [reload]);

  useEffect(() => {
    let live = true;
    void core.library
      .list({ groupId, text, sort: coreKey[sort.key], dir: sort.dir })
      .then((rows) => live && setSongs(rows));
    return () => {
      live = false;
    };
  }, [groupId, text, sort, reload]);

  // Ranges for the whole library, once: the filter and the badges then do not depend on the search text or the group.
  useEffect(() => {
    if (!restricted) {
      setRanges(null);
      return;
    }
    let live = true;
    void core.library
      .list({ sort: 'title', dir: 'asc' })
      .then((all) => core.library.songRanges(all.filter((x) => !x.parseError).map((x) => x.id)))
      .then((r) => live && setRanges(r));
    return () => {
      live = false;
    };
  }, [restricted, reload]);

  const toggleFitOnly = (on: boolean) => {
    setFitOnly(on);
    try {
      window.localStorage.setItem(FIT_KEY, on ? '1' : '0');
    } catch {
      /* not remembered */
    }
  };

  useEffect(() => {
    const off = core.preview.subscribe(setPreviewing);
    return () => {
      off();
      core.preview.stop();
    };
  }, []);

  const select = useCallback(
    (id: string | null) =>
      navigate(`/songs/${encodeURIComponent(groupId)}${id ? `?song=${encodeURIComponent(id)}` : ''}`, { replace: true }),
    [groupId],
  );

  // Capture phase runs before RouteFrame's bubble-phase Escape handler, closing the detail panel first.
  useEffect(() => {
    if (!selectedId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if ((e.target as HTMLElement | null)?.closest('input, textarea, [role="dialog"]')) return;
      e.preventDefault();
      select(null);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [selectedId, select]);

  const filtering = restricted && fitOnly;
  // Songs shown: with the filter on, only those whose every note is on the keyboard. Unreadable songs have no range, so they drop out too.
  const shown = !songs ? null : filtering && ranges && keyboard ? songs.filter((s) => fitOf(ranges[s.id]?.both, keyboard)?.fits) : songs;
  const selected = songs?.find((s) => s.id === selectedId) ?? null;
  const group = groups.find((g) => g.id === groupId);

  const open = (id: string) => {
    const s = songs?.find((x) => x.id === id);
    if (!s || s.parseError) return;
    navigate(`/song/${encodeURIComponent(id)}/setup`);
  };
  const togglePreview = (id: string) => {
    if (core.preview.playing() === id) core.preview.stop();
    else void core.preview.start(id);
  };

  return (
    <div className="flex h-full min-h-0">
      <nav aria-label="Song groups" className="flex w-70 shrink-0 flex-col gap-2 overflow-y-auto border-r border-border p-3">
        {groups.length === 0 ? (
          <>
            <Skeleton variant="tile" />
            <Skeleton variant="tile" />
          </>
        ) : (
          groups.map((g) => (
            <div key={g.id} className={cn('rounded-lg', g.id === groupId && 'ring-2 ring-accent')}>
              <GroupTile
                name={g.name}
                songCount={g.songCount}
                averageBest={g.avgBest ?? 0}
                tone={g.tone}
                onPress={() => navigate(`/songs/${encodeURIComponent(g.id)}`)}
              />
            </div>
          ))
        )}
      </nav>

      <div className="flex min-w-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
        <Breadcrumb
          items={[{ id: 'all', label: 'Library' }, ...(groupId === 'all' ? [] : [{ id: groupId, label: group?.name ?? groupId }])]}
          onNavigate={(id) => navigate(`/songs/${id}`)}
        />
        <SearchField value={text} onChange={setText} resultCount={shown?.length} tagHint="composer:" enableShortcut />
        <SortBar sortKey={sort.key} direction={sort.dir} onChange={(key, dir) => setSort({ key, dir })} />
        {restricted && keyboard ? (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <Toggle label="Fits my keyboard" isSelected={fitOnly} onChange={toggleFitOnly} />
            <span className="text-sm text-text-muted">
              {filtering
                ? `Only songs that stay inside your ${keyboardName(keyboard)}.`
                : `Marks every song against your ${keyboardName(keyboard)}.`}
            </span>
          </div>
        ) : null}

        {songs === null || (filtering && !ranges) ? (
          <div className="flex flex-col gap-1">
            <Skeleton />
            <Skeleton />
            <Skeleton />
          </div>
        ) : shown && shown.length === 0 && songs.length > 0 && filtering ? (
          <EmptyState
            icon={SearchX}
            title={`Nothing here fits your ${keyboard ? keyboardName(keyboard) : 'keyboard'} yet`}
            description="Turn the filter off, then pick Fold into my range on a song's setup page to play it anyway."
            action={<Button variant="secondary" onPress={() => toggleFitOnly(false)}>Show every song</Button>}
          />
        ) : songs.length === 0 ? (
          text ? (
            <EmptyState icon={SearchX} title="No songs match" description="Try fewer words, or clear the search." />
          ) : (
            <EmptyState
              icon={FolderPlus}
              title="No songs yet"
              description="Add a folder of MIDI files to start."
              action={<Button onPress={() => navigate('/settings/songs')}>Add songs</Button>}
            />
          )
        ) : (
          <SongList
            songs={(shown ?? songs).map((s) => toRow(s, previewing, ranges, restricted ? keyboard : null))}
            selectedId={selectedId}
            onSelect={select}
            onOpen={open}
            onTogglePreview={togglePreview}
          />
        )}
      </div>

      {selected ? (
        <aside
          className={cn(
            'w-90 shrink-0 overflow-y-auto border-l border-border bg-surface',
            'max-xl:fixed max-xl:bottom-12 max-xl:right-0 max-xl:top-14 max-xl:z-30 max-xl:shadow-pop',
          )}
        >
          <SongDetailPanel
            song={selected}
            previewing={previewing === selected.id}
            onTogglePreview={togglePreview}
            onPlay={(s) => open(s.id)}
            onRate={(id, rating) => void core.library.setMeta(id, { rating }).then(() => setReload((n) => n + 1))}
            onDelete={(id) =>
              void core.library.remove(id).then(() => {
                select(null);
                setReload((n) => n + 1);
              })
            }
            onClose={() => select(null)}
          />
        </aside>
      ) : (
        <aside className="hidden w-90 shrink-0 border-l border-border bg-surface xl:block">
          <SongDetailPanel song={null} previewing={false} onTogglePreview={() => {}} onPlay={() => {}} onRate={() => {}} onDelete={() => {}} />
        </aside>
      )}
    </div>
  );
}
