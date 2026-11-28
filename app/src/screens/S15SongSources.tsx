import { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, CircleAlert, Eye, FileMusic, FolderOpen, FolderPlus, FolderSearch, RefreshCw, Trash2, XCircle } from 'lucide-react';
import { core, isDesktop, type ScannedFolder, type SongSummary } from '../core';
import { Button, Dialog, EmptyState, Skeleton, useAnnounce, useToasts, icSm } from '../components';
import { ListRow, ListRows } from '../components/ListRow';

interface ImportLine {
  name: string;
  error: string | null;
}

const pickerSupported = () => isDesktop() || (typeof window !== 'undefined' && 'showDirectoryPicker' in window);

function ago(t: number | null): string {
  if (t === null) return 'Not scanned yet';
  const s = Math.max(0, Math.round((Date.now() - t) / 1000));
  if (s < 45) return 'Scanned just now';
  const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
  if (s < 3600) return `Scanned ${rtf.format(-Math.round(s / 60), 'minute')}`;
  if (s < 86400) return `Scanned ${rtf.format(-Math.round(s / 3600), 'hour')}`;
  return `Scanned ${rtf.format(-Math.round(s / 86400), 'day')}`;
}

const songsLabel = (n: number) => (n === 1 ? '1 song' : `${n.toLocaleString('en')} songs`);

/** S15: where your songs come from: scanned folders, imported files and the built-in songs you hid. */
export default function SongSourcesScreen() {
  const toasts = useToasts();
  const announce = useAnnounce();
  const [status, setStatus] = useState<'loading' | 'error' | 'ready'>('loading');
  const [folders, setFolders] = useState<ScannedFolder[]>([]);
  const [hidden, setHidden] = useState<SongSummary[]>([]);
  const [busy, setBusy] = useState<null | 'add' | 'import' | 'rescan'>(null);
  const [results, setResults] = useState<ImportLine[] | null>(null);
  const [removing, setRemoving] = useState<ScannedFolder | null>(null);
  const [attempt, setAttempt] = useState(0);
  const fileInput = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => {
    const [f, songs] = await Promise.all([
      core.library.folders(),
      core.library.list({ sort: 'title', dir: 'asc', includeHidden: true }),
    ]);
    setFolders(f);
    setHidden(songs.filter((s) => s.hidden && s.source === 'built_in'));
  }, []);

  useEffect(() => {
    let live = true;
    setStatus('loading');
    refresh()
      .then(() => live && setStatus('ready'))
      .catch(() => live && setStatus('error'));
    return () => {
      live = false;
    };
  }, [refresh, attempt]);

  const fail = (title: string, e: unknown) =>
    toasts.push({ kind: 'danger', title, body: e instanceof Error ? e.message : undefined });

  const addFolder = async () => {
    // Without a folder picker the only way in is a file input, and it must open inside this click.
    if (!pickerSupported()) {
      fileInput.current?.click();
      return;
    }
    setBusy('add');
    try {
      const f = await core.library.addFolder();
      if (f) {
        toasts.push({ kind: 'success', title: `Added ${f.path}`, body: songsLabel(f.songCount) + ' found' });
        await refresh();
      } else announce('No folder was chosen');
    } catch (e) {
      fail('Could not add the folder', e);
    } finally {
      setBusy(null);
    }
  };

  const importFiles = async (files: File[]) => {
    if (!files.length) return;
    setBusy('import');
    try {
      const r = await core.library.importFiles(files);
      const bad = new Map(r.failed.map((x) => [x.name, x.error]));
      setResults(files.map((f) => ({ name: f.name, error: bad.get(f.name) ?? null })));
      toasts.push(
        r.failed.length
          ? { kind: r.added ? 'warning' : 'danger', title: `${r.added} added, ${r.failed.length} could not be added`, body: 'See the import results below.' }
          : { kind: 'success', title: r.added === 1 ? '1 song added' : `${r.added} songs added` },
      );
      await refresh();
    } catch (e) {
      fail('Could not import the files', e);
    } finally {
      setBusy(null);
    }
  };

  const rescan = async () => {
    setBusy('rescan');
    try {
      const r = await core.library.rescan();
      const parts = [`${r.added} added`, `${r.updated} updated`, `${r.failed} failed`];
      toasts.push({ kind: r.failed ? 'warning' : 'success', title: 'Rescan finished', body: parts.join(', ') });
      await refresh();
    } catch (e) {
      fail('Rescan failed', e);
    } finally {
      setBusy(null);
    }
  };

  const locate = async (old: ScannedFolder) => {
    setBusy('add');
    try {
      const f = await core.library.addFolder();
      if (f) {
        if (f.id !== old.id) await core.library.removeFolder(old.id); // choosing the same folder again just rescans it
        toasts.push({ kind: 'success', title: `${old.path} found again`, body: songsLabel(f.songCount) });
        await refresh();
      }
    } catch (e) {
      fail('Could not locate the folder', e);
    } finally {
      setBusy(null);
    }
  };

  const remove = async (f: ScannedFolder) => {
    setRemoving(null);
    try {
      await core.library.removeFolder(f.id);
      announce(`${f.path} removed`);
      await refresh();
    } catch (e) {
      fail('Could not remove the folder', e);
    }
  };

  const showAgain = async (s: SongSummary) => {
    try {
      await core.library.setMeta(s.id, { hidden: false });
      announce(`${s.title} is back in your songs`);
      await refresh();
    } catch (e) {
      fail('Could not show the song', e);
    }
  };

  if (status === 'loading') {
    return (
      <div className="mx-auto flex max-w-3xl flex-col gap-4 p-6" aria-busy="true">
        <p className="sr-only" role="status">
          Loading song sources
        </p>
        <Skeleton variant="row" />
        <Skeleton variant="row" />
        <Skeleton variant="tile" />
      </div>
    );
  }
  if (status === 'error') {
    return (
      <div className="flex min-h-full items-center justify-center p-6">
        <EmptyState
          icon={CircleAlert}
          title="Could not load your song sources"
          action={
            <Button variant="secondary" onPress={() => setAttempt((n) => n + 1)}>
              Try again
            </Button>
          }
        />
      </div>
    );
  }

  const failed = results?.filter((r) => r.error) ?? [];
  const added = results ? results.length - failed.length : 0;

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-8 p-6">
      <input
        ref={fileInput}
        type="file"
        multiple
        accept=".mid,.midi,.musicxml,.xml,.mxl"
        aria-label="Choose MIDI files to import"
        className="sr-only"
        tabIndex={-1}
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = '';
          void importFiles(files);
        }}
      />

      <section aria-labelledby="src-folders" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 id="src-folders" className="min-w-0 flex-1 basis-40 text-lg font-semibold text-text">
            Song folders
          </h2>
          <Button variant="secondary" icon={RefreshCw} loading={busy === 'rescan'} isDisabled={!folders.length || busy !== null} onPress={rescan}>
            Rescan
          </Button>
          <Button variant="secondary" icon={FileMusic} loading={busy === 'import'} isDisabled={busy !== null} onPress={() => fileInput.current?.click()}>
            Import files
          </Button>
          <Button icon={FolderPlus} loading={busy === 'add'} isDisabled={busy !== null} onPress={addFolder}>
            Add folder
          </Button>
        </div>
        {!pickerSupported() ? (
          <p className="text-xs text-text-muted">
            This browser cannot watch folders, so Add folder lets you pick MIDI files instead. They are stored locally in Year-3.14.
          </p>
        ) : null}

        {folders.length === 0 ? (
          <div className="rounded-lg border border-border bg-surface">
            <EmptyState
              icon={FolderOpen}
              title="No song folders yet"
              description="Point at a folder of .mid files to keep your library synced, or drop in individual files."
            />
          </div>
        ) : (
          <ListRows label="Song folders">
            {folders.map((f) => (
              <ListRow
                key={f.id}
                icon={FolderOpen}
                title={f.path}
                error={f.missing ? 'This folder cannot be found or read.' : undefined}
                detail={`${songsLabel(f.songCount)} · ${ago(f.lastScanAt)}`}
                actions={
                  <>
                    {f.missing && pickerSupported() ? (
                      <Button size="sm" variant="secondary" icon={FolderSearch} isDisabled={busy !== null} onPress={() => void locate(f)}>
                        Locate…
                      </Button>
                    ) : null}
                    <Button size="sm" variant="ghost" icon={Trash2} aria-label={`Remove ${f.path}`} onPress={() => setRemoving(f)}>
                      Remove
                    </Button>
                  </>
                }
              />
            ))}
          </ListRows>
        )}
      </section>

      {results ? (
        <section aria-labelledby="src-results" className="flex flex-col gap-3">
          <h2 id="src-results" className="text-lg font-semibold text-text">
            Import results
          </h2>
          <p role="status" className="text-sm text-text-muted">
            {added} added{failed.length ? `, ${failed.length} failed` : ''}.
          </p>
          <ul aria-label="Imported files" className="flex flex-col divide-y divide-border rounded-lg border border-border bg-surface">
            {results.map((r, i) => (
              <li key={`${r.name}:${i}`} className="flex items-start gap-3 px-4 py-2 text-sm">
                {r.error ? (
                  <XCircle {...icSm} className="mt-0.5 shrink-0 text-danger" />
                ) : (
                  <CheckCircle2 {...icSm} className="mt-0.5 shrink-0 text-success" />
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-text" title={r.name}>
                    {r.name}
                  </span>
                  <span className={r.error ? 'block text-xs text-danger' : 'block text-xs text-text-muted'}>{r.error ?? 'Added'}</span>
                </span>
              </li>
            ))}
          </ul>
          <div>
            <Button size="sm" variant="ghost" onPress={() => setResults(null)}>
              Clear results
            </Button>
          </div>
        </section>
      ) : null}

      <section aria-labelledby="src-hidden" className="flex flex-col gap-3">
        <h2 id="src-hidden" className="text-lg font-semibold text-text">
          Hidden built-in songs
        </h2>
        {hidden.length === 0 ? (
          <p className="text-sm text-text-muted">Nothing is hidden. Songs you remove from the built-in list show up here.</p>
        ) : (
          <ListRows label="Hidden built-in songs">
            {hidden.map((s) => (
              <ListRow
                key={s.id}
                title={s.title}
                detail={s.composer ?? undefined}
                actions={
                  <Button size="sm" variant="secondary" icon={Eye} aria-label={`Show again, ${s.title}`} onPress={() => void showAgain(s)}>
                    Show again
                  </Button>
                }
              />
            ))}
          </ListRows>
        )}
      </section>

      <Dialog
        variant="destructive"
        isOpen={!!removing}
        onOpenChange={(o) => !o && setRemoving(null)}
        title="Remove this folder?"
        description={
          removing
            ? `"${removing.path}" and its ${songsLabel(removing.songCount)} will leave your library. The files on your computer are not touched.`
            : undefined
        }
        confirmLabel="Remove"
        onConfirm={() => removing && void remove(removing)}
      />
    </div>
  );
}
