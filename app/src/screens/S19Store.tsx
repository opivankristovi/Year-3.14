import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Label, ProgressBar } from 'react-aria-components';
import { Check, Download, Package, Play, RotateCcw } from 'lucide-react';
import { core, isDesktop, type FreePack, type FreePackSong, type PackProgress, type PackResult } from '../core';
import { Button, DifficultyPips, EmptyState, SearchField, useToasts } from '../components';
import { navigate } from '../shell/hashRouter';

interface PackState {
  busy: boolean;
  progress: PackProgress | null;
  result: PackResult | null;
}

const idle: PackState = { busy: false, progress: null, result: null };
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** What a finished run says, in one sentence. */
function summarise(r: PackResult): string {
  if (r.cancelled) return `Stopped. ${plural(r.added, 'song')} added before you cancelled.`;
  const parts: string[] = [];
  if (r.added) parts.push(`${plural(r.added, 'song')} added to your library`);
  if (r.already) parts.push(`${r.already} already there`);
  if (r.failed.length) parts.push(`${r.failed.length} not downloaded`);
  if (!parts.length) return 'Everything in this pack is already in your library.';
  const text = `${parts.join(', ')}.`;
  return r.bundledCopies ? `${text} ${plural(r.bundledCopies, 'song')} came from the copy that ships with the app, because the download address could not be reached.` : text;
}

/** S19: Free song packs. Public-domain pieces and Year-3.14 arrangements, downloaded into the library. */
export default function StoreScreen() {
  const toasts = useToasts();
  const packs = useMemo<FreePack[]>(() => core.store?.packs() ?? [], []);
  const [query, setQuery] = useState('');
  const [installed, setInstalled] = useState<Set<string>>(() => new Set());
  const [state, setState] = useState<Record<string, PackState>>({});
  const [busySong, setBusySong] = useState<string | null>(null);
  const aborts = useRef(new Map<string, AbortController>());
  const desktop = isDesktop();

  const refresh = useCallback(async () => {
    const ids = await core.store?.installed();
    if (ids) setInstalled(ids);
  }, []);
  useEffect(() => {
    void refresh();
    const live = aborts.current;
    return () => live.forEach((a) => a.abort());
  }, [refresh]);

  const patch = (id: string, p: Partial<PackState>) => setState((cur) => ({ ...cur, [id]: { ...(cur[id] ?? idle), ...p } }));

  const getPack = async (pack: FreePack) => {
    if (!core.store || state[pack.id]?.busy) return;
    const ctl = new AbortController();
    aborts.current.set(pack.id, ctl);
    patch(pack.id, { busy: true, progress: { done: 0, total: 0, title: null }, result: null });
    try {
      const result = await core.store.installPack(pack.id, { signal: ctl.signal, onProgress: (progress) => patch(pack.id, { progress }) });
      patch(pack.id, { busy: false, progress: null, result });
      if (result.added) toasts.push({ kind: 'success', title: `${pack.name}: ${plural(result.added, 'song')} added`, body: 'Ready to play in your library.' });
    } catch (e) {
      patch(pack.id, { busy: false, progress: null, result: { added: 0, already: 0, included: 0, bundledCopies: 0, cancelled: false, songIds: [], failed: [{ id: pack.id, title: pack.name, message: e instanceof Error ? e.message : 'Something went wrong.' }] } });
    } finally {
      aborts.current.delete(pack.id);
      void refresh();
    }
  };

  const addSong = async (song: FreePackSong) => {
    if (!core.store) return;
    setBusySong(song.id);
    try {
      await core.store.install(song.id);
      toasts.push({ kind: 'success', title: `Added ${song.title}`, body: 'Ready to play in your library.' });
      await refresh();
    } catch (e) {
      toasts.push({ kind: 'danger', title: 'Could not add song', body: e instanceof Error ? e.message : undefined });
    } finally {
      setBusySong(null);
    }
  };

  const q = query.trim().toLowerCase();
  const visible = packs
    .map((p) => ({ ...p, songs: p.songs.filter((s) => !q || s.title.toLowerCase().includes(q) || s.composer.toLowerCase().includes(q) || p.name.toLowerCase().includes(q)) }))
    .filter((p) => p.songs.length > 0);

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6 p-6">
      <header className="flex flex-col gap-1">
        <h2 className="flex items-center gap-2 text-lg font-semibold text-text">
          <Package className="size-5 text-accent" aria-hidden="true" />
          Free song packs
        </h2>
        <p className="text-sm text-text-muted">
          Every song here is free. Public-domain pieces, arranged for this app and given away (CC0).{' '}
          {desktop
            ? 'A pack downloads once from GitHub into your library. If GitHub cannot be reached, the copy that ships with the app is used.'
            : 'The songs come with this web app, so nothing is downloaded from anywhere else. Your library stays in this browser.'}{' '}
          Songs marked "In the app" are already built in.
        </p>
      </header>

      <div className="max-w-sm">
        <SearchField value={query} onChange={setQuery} resultCount={visible.reduce((n, p) => n + p.songs.length, 0)} />
      </div>

      {visible.length === 0 ? (
        <EmptyState icon={Package} title="No songs match" description="Try another search term." />
      ) : (
        visible.map((pack) => {
          const st = state[pack.id] ?? idle;
          const full = packs.find((p) => p.id === pack.id)!;
          const missing = full.songs.filter((s) => !installed.has(s.id)).length;
          const pct = st.progress && st.progress.total > 0 ? Math.round((st.progress.done / st.progress.total) * 100) : 0;
          return (
            <section key={pack.id} aria-label={pack.name} className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="text-base font-semibold text-text">{pack.name}</h3>
                  <p className="text-sm text-text-muted">
                    {pack.blurb} {plural(full.songs.length, 'song')}
                    {missing > 0 ? `, ${missing} to add` : ', all in your library'}.
                  </p>
                </div>
                {st.busy ? (
                  <Button variant="secondary" onPress={() => aborts.current.get(pack.id)?.abort()}>
                    Cancel
                  </Button>
                ) : missing > 0 ? (
                  <Button icon={Download} aria-label={`Get pack ${pack.name}`} onPress={() => void getPack(full)}>
                    Get pack
                  </Button>
                ) : (
                  <Button variant="secondary" icon={Check} onPress={() => navigate('/songs')}>
                    Open library
                  </Button>
                )}
              </div>

              {st.busy && st.progress ? (
                <ProgressBar value={pct} valueLabel={`${st.progress.done} of ${st.progress.total}`} className="flex flex-col gap-1">
                  {({ valueText }) => (
                    <>
                      <div className="flex justify-between gap-4 text-sm">
                        <Label className="text-text">{st.progress?.title ? `Adding ${st.progress.title}` : 'Starting'}</Label>
                        <span className="text-text-muted tabular-nums">{valueText}</span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-surface-raised">
                        <div className="h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />
                      </div>
                    </>
                  )}
                </ProgressBar>
              ) : null}

              {st.result ? (
                <div className="flex flex-col gap-2" role="status">
                  <p className="text-sm text-text">{summarise(st.result)}</p>
                  {st.result.failed.length ? (
                    <div role="alert" className="flex flex-col gap-2 rounded-md border border-border bg-surface-raised p-3 text-sm">
                      <p className="text-danger">{st.result.failed[0]!.message}</p>
                      {st.result.failed.length > 1 || st.result.failed[0]!.id !== pack.id ? (
                        <p className="text-text-muted">Not added: {st.result.failed.map((f) => f.title).join(', ')}.</p>
                      ) : null}
                      <div>
                        <Button size="sm" variant="secondary" icon={RotateCcw} onPress={() => void getPack(full)}>
                          Try again
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}

              <ul className="grid gap-3 md:grid-cols-2">
                {pack.songs.map((it) => {
                  const added = installed.has(it.id);
                  return (
                    <li key={it.id} aria-label={it.title} className="flex flex-col justify-between gap-3 rounded-md border border-border p-3">
                      <div className="flex flex-col gap-1">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h4 className="text-sm font-semibold text-text">{it.title}</h4>
                            <p className="text-xs text-text-muted">
                              {it.composer}
                              {it.years === 'traditional' ? ' · traditional' : ` · ${it.years}`}
                            </p>
                          </div>
                          {it.builtIn ? (
                            <span className="rounded-pill border border-border px-2.5 py-0.5 text-xs text-text-muted">In the app</span>
                          ) : added ? (
                            <span className="rounded-pill border border-border px-2.5 py-0.5 text-xs text-text-muted">In your library</span>
                          ) : null}
                        </div>
                        <p className="text-sm text-text-muted">{it.summary}</p>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-3 text-xs text-text-muted">
                          <DifficultyPips value={it.difficulty} />
                          <span className="tabular-nums">{it.bpm} BPM</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <Button size="sm" variant="secondary" icon={Play} aria-label={`Preview ${it.title}`} onPress={() => void core.store?.preview(it.id)}>
                            Preview
                          </Button>
                          {added ? null : (
                            <Button size="sm" icon={Download} loading={busySong === it.id} aria-label={`Add ${it.title}`} onPress={() => void addSong(it)}>
                              Add
                            </Button>
                          )}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })
      )}

      <p className="text-xs text-text-muted">
        The arrangements are original work of this project, released under CC0 1.0. The compositions are public domain: the composers died more than 70 years ago, or the tunes are traditional.
      </p>
    </div>
  );
}
