/**
 * Free song packs (screen S19): the core side. The songs themselves live in `core/songs/` (registry, MIDI writer, install
 * logic); this file connects them to the library, the platform and the synth.
 */
import type { Core, FreePack, FreePackSong } from '../types';
import { platform } from '../platform';
import { notesOf } from '../songs/midiFile';
import { bundledSource, installSongs, packErrorText, remoteSource, songsBaseUrl, type SongSource } from '../songs/packs';
import { FREE_SONGS, freeSongById, PACKS, songsOfPack, type FreeSong } from '../songs/registry';
import { getCtx, masterNode, startVoice } from './audio';
import { db, sha256Hex } from './db';
import { importGeneratedMidi, libraryApi, ready } from './library';

const toPackSong = (s: FreeSong): FreePackSong => ({
  id: s.id,
  title: s.title,
  composer: s.composer,
  years: s.years,
  difficulty: s.difficulty,
  bpm: s.bpm,
  summary: s.summary,
  publicDomain: s.publicDomain,
  builtIn: s.builtIn,
});

/** Where bytes come from, best first: GitHub through the desktop shell, then the copy inside the app. */
function sources(): SongSource[] {
  const bundled = bundledSource(`${import.meta.env.BASE_URL}songs/`);
  if (!platform.isDesktop) return [bundled];
  const base = songsBaseUrl(import.meta.env.VITE_SONGS_BASE_URL as string | undefined);
  return [remoteSource(base, (b, n) => platform.fetchSongFile(b, n)), bundled];
}

async function libraryHashes(): Promise<Map<string, string>> {
  await ready();
  const rows = await (await db()).getAll('songs');
  const out = new Map<string, string>();
  for (const r of rows) if (r.hash) out.set(r.hash, r.id);
  return out;
}

async function run(songs: FreeSong[], o?: Parameters<NonNullable<Core['store']>['installPack']>[1]) {
  let byHash = new Map<string, string>();
  return installSongs(
    songs,
    {
      sources: sources(),
      knownHashes: async () => {
        byHash = await libraryHashes();
        return new Set(byHash.keys());
      },
      sha256: (bytes) => sha256Hex(bytes as BufferSource),
      idForHash: async (h) => byHash.get(h) ?? null,
      importBytes: (song, bytes) => {
        const file = new File([bytes.slice().buffer], song.asset, { type: 'audio/midi' });
        return importGeneratedMidi(file, 'opened_file');
      },
    },
    o,
  );
}

export const storeApi: NonNullable<Core['store']> = {
  packs(): FreePack[] {
    return PACKS.map((p) => ({ id: p.id, name: p.name, blurb: p.blurb, songs: songsOfPack(p.id).map(toPackSong) }));
  },
  async installed() {
    const titles = new Set((await libraryApi.list({ sort: 'title', dir: 'asc', includeHidden: true })).map((s) => s.title.toLowerCase()));
    return new Set(FREE_SONGS.filter((s) => s.builtIn || titles.has(s.title.toLowerCase())).map((s) => s.id));
  },
  async install(songId) {
    const song = freeSongById.get(songId);
    if (!song) throw new Error('Song not found');
    if (song.builtIn) throw new Error(`${song.title} is already in the app.`);
    const r = await run([song]);
    if (r.failed[0]) throw new Error(r.failed[0].message);
    if (r.cancelled || !r.songIds[0]) throw new Error(packErrorText.cancelled);
    return { songId: r.songIds[0] };
  },
  async installPack(packId, o) {
    if (!PACKS.some((p) => p.id === packId)) throw new Error('Pack not found');
    return run(songsOfPack(PACKS.find((p) => p.id === packId)!.id), o);
  },
  async preview(songId) {
    const song = freeSongById.get(songId);
    if (!song) return;
    const { rh, lh } = notesOf(song);
    const c = getCtx();
    if (c.state !== 'running') await c.resume().catch(() => undefined);
    const secPerBeat = 60 / song.bpm;
    const t0 = c.currentTime + 0.05;
    for (const [p, s, d, v] of rh.slice(0, 8)) startVoice(masterNode(), p, v, t0 + s * secPerBeat, d * secPerBeat, 0);
    for (const [p, s, d, v] of lh.slice(0, 4)) startVoice(masterNode(), p, v, t0 + s * secPerBeat, d * secPerBeat, 0);
  },
};
