/// <reference types="node" />
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { catalogue } from '../web/catalogue';
import { parseMidi } from '../web/midiimport';
import { pieceNotes } from '../web/notes';
import { songToMidiBytes, notesOf } from './midiFile';
import { FREE_SONGS, PACKS, assetName, freeSongById, slugify, songPath, songsOfPack } from './registry';
import { STORE_ENTRIES } from './storeData';

const songsRoot = resolve(fileURLToPath(new URL('.', import.meta.url)), '../../../../songs');
const arrayBuffer = (b: Uint8Array): ArrayBuffer => b.slice().buffer as ArrayBuffer;

/** What the app plays for a song, per hand, in ms: the built-in chart, or the pack data converted the same way. */
function expectedNotes(id: string) {
  const piece = catalogue.find((p) => p.id === id);
  if (piece) {
    const [rh, lh] = pieceNotes(piece);
    return { rh: rh!, lh: lh! };
  }
  const entry = STORE_ENTRIES.find((e) => e.id === id)!;
  const ms = 60000 / entry.bpm;
  const conv = (list: [number, number, number][], velocity: number) =>
    list
      .map(([pitch, s, d]) => ({ pitch, startMs: s * ms, durMs: d * ms, velocity, finger: null }))
      .sort((a, b) => a.startMs - b.startMs || a.pitch - b.pitch);
  return { rh: conv(entry.rh, 88), lh: conv(entry.lh, 62) };
}

describe('free songs registry', () => {
  it('lists the eight built-in arrangements and the six pack-only ones, each in exactly one pack', () => {
    expect(FREE_SONGS).toHaveLength(14);
    expect(FREE_SONGS.filter((s) => s.builtIn)).toHaveLength(catalogue.length);
    expect(new Set(FREE_SONGS.map((s) => s.id)).size).toBe(14);
    for (const p of PACKS) expect(songsOfPack(p.id).length).toBeGreaterThan(0);
    expect(PACKS.flatMap((p) => songsOfPack(p.id))).toHaveLength(14);
  });

  it('gives every song a unique ASCII asset name and path', () => {
    const assets = FREE_SONGS.map((s) => s.asset);
    expect(new Set(assets).size).toBe(assets.length);
    for (const a of assets) expect(a).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*\.mid$/);
    const paths = FREE_SONGS.map(songPath);
    expect(new Set(paths).size).toBe(paths.length);
    for (const p of paths) expect(p).toMatch(/^[A-Za-z0-9 ().,#'-]+\/[A-Za-z0-9 ().,#'-]+ - [A-Za-z0-9 ().,#'-]+\.mid$/);
    expect(assetName('Für Elise (opening)')).toBe('fur-elise-opening.mid');
    expect(slugify('  Rondo Alla Turca (Theme) ')).toBe('rondo-alla-turca-theme');
  });

  it('only offers public-domain pieces: every entry says why', () => {
    for (const s of FREE_SONGS) {
      expect(s.publicDomain).toMatch(/public domain/);
      if (s.years !== 'traditional') {
        const died = Number(/-(\d{4})$/.exec(s.years)?.[1]);
        expect(died, s.title).toBeLessThan(1955);
      }
    }
  });
});

describe('exported MIDI files re-import through the app importer', () => {
  for (const song of FREE_SONGS) {
    it(`${song.title}: same notes as the app plays (pitch, onset and length within 1 ms)`, () => {
      const parsed = parseMidi(arrayBuffer(songToMidiBytes(song)));
      const want = expectedNotes(song.id);
      expect(parsed.parts.map((p) => p.name)).toEqual(['Right hand', 'Left hand']);
      expect(parsed.parts.map((p) => p.hand)).toEqual(['right', 'left']);
      expect(parsed.title).toBe(song.title);
      expect(parsed.bpm).toBeCloseTo(song.bpm, 1);
      expect(parsed.beatsPerBar).toBe(song.beatsPerBar);
      for (const [i, list] of [want.rh, want.lh].entries()) {
        const got = parsed.notes[i]!;
        expect(got).toHaveLength(list.length);
        list.forEach((w, k) => {
          const g = got[k]!;
          expect(g.pitch).toBe(w.pitch);
          expect(Math.abs(g.startMs - w.startMs)).toBeLessThan(1);
          expect(Math.abs(g.durMs - w.durMs)).toBeLessThan(1);
          expect(g.velocity).toBe(w.velocity);
        });
      }
    });
  }

  it('carries the composer and the licence note as text in the file', () => {
    const text = Buffer.from(songToMidiBytes(freeSongById.get('ks-ode')!)).toString('latin1');
    expect(text).toContain('Composer: Ludwig van Beethoven (1770-1827)');
    expect(text).toContain('CC0 1.0');
    expect(Buffer.from(songToMidiBytes(freeSongById.get('ks-twinkle')!)).toString('latin1')).toContain('Composer: Traditional');
  });

  it('writes the same bytes every time', () => {
    for (const s of FREE_SONGS) expect(Buffer.from(songToMidiBytes(s)).equals(Buffer.from(songToMidiBytes(s)))).toBe(true);
  });

  it('keeps notes of the two hands apart even for a hand with chords', () => {
    const { rh, lh } = notesOf(freeSongById.get('ks-canon')!);
    expect(rh.length).toBeGreaterThan(100);
    expect(lh.length).toBeGreaterThan(20);
  });
});

describe('the songs/ folder in the repo', () => {
  it('has every file, byte for byte what the export writes (run `npm --prefix app run songs:export` after changing a song)', () => {
    for (const s of FREE_SONGS) {
      const file = resolve(songsRoot, songPath(s));
      expect(existsSync(file), `${songPath(s)} is missing`).toBe(true);
      expect(Buffer.from(songToMidiBytes(s)).equals(readFileSync(file)), `${songPath(s)} is out of date`).toBe(true);
    }
  });

  it('re-imports each committed file', () => {
    for (const s of FREE_SONGS) {
      const bytes = readFileSync(resolve(songsRoot, songPath(s)));
      const parsed = parseMidi(arrayBuffer(new Uint8Array(bytes)));
      expect(parsed.noteCount, s.title).toBe(notesOf(s).rh.length + notesOf(s).lh.length);
    }
  });

  it('lists every song with its release-asset name in index.json (the web build and dev server read it)', () => {
    const index = JSON.parse(readFileSync(resolve(songsRoot, 'index.json'), 'utf8')) as { songs: { id: string; file: string; asset: string }[] };
    expect(index.songs.map((s) => s.asset)).toEqual(FREE_SONGS.map((s) => s.asset));
    for (const s of index.songs) expect(existsSync(resolve(songsRoot, s.file)), s.file).toBe(true);
  });

  it('ships a CC0 licence and a README that lists every song', () => {
    expect(readFileSync(resolve(songsRoot, 'LICENSE'), 'utf8')).toContain('CC0 1.0 Universal');
    const readme = readFileSync(resolve(songsRoot, 'README.md'), 'utf8');
    for (const s of FREE_SONGS) expect(readme).toContain(s.title);
    expect(readme).toContain('CC0 1.0');
  });
});
