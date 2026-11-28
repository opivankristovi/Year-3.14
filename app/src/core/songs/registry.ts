/**
 * The free songs: the eight arrangements built into the app plus the six that only ship in the packs, with the facts
 * the packs screen, the export script and songs/README.md all share (who wrote it, when they lived, why it is free to use).
 *
 * Pure data and functions, no browser or Node APIs, so the app, the unit tests and `npm run songs:export` can all import it.
 */
import { catalogue, type CatPiece } from '../web/catalogue';
import { STORE_ENTRIES, type StoreEntry } from './storeData';

export type PackId = 'warmups' | 'classics' | 'arcade';

export interface FreePackDef {
  id: PackId;
  name: string;
  /** Folder under songs/. */
  folder: string;
  blurb: string;
}

export const PACKS: FreePackDef[] = [
  { id: 'warmups', name: 'Warm-ups', folder: 'warm-ups', blurb: 'Five-finger tunes you already know. Start here.' },
  { id: 'classics', name: 'Classics', folder: 'classics', blurb: 'Bach, Beethoven, Debussy and friends, cut down to play.' },
  { id: 'arcade', name: 'Arcade-ready', folder: 'arcade-ready', blurb: 'Fast, rhythmic pieces that reward a steady clock.' },
];

export interface FreeSong {
  id: string;
  title: string;
  composer: string;
  /** For example "1770-1827", or "traditional". */
  years: string;
  /** One line: why this composition is free to use. */
  publicDomain: string;
  pack: PackId;
  difficulty: number;
  bpm: number;
  beatsPerBar: number;
  key: string;
  summary: string;
  /** True when the app already contains it (no download needed). */
  builtIn: boolean;
  /** `<slug>.mid`: the name of the release asset and of the file the app fetches. ASCII only. */
  asset: string;
}

interface Facts {
  pack: PackId;
  years: string;
  publicDomain: string;
  difficulty: number;
  summary: string;
}

const died = (name: string, y: number) => `Composition by ${name} (died ${y}), public domain.`;
const folk = (extra: string) => `Traditional tune, centuries old, public domain. ${extra}`;

/** Facts per song id, in the order songs are listed inside a pack. The notes come from catalogue.ts or storeData.ts. */
const FACTS: Record<string, Facts> = {
  'ks-twinkle': { pack: 'warmups', years: 'traditional', publicDomain: folk('French melody, first printed 1761.'), difficulty: 1, summary: 'Five fingers, no black keys. The first song.' },
  'ks-mary': { pack: 'warmups', years: 'traditional', publicDomain: folk('Nursery tune, first published 1830.'), difficulty: 1, summary: 'Three notes at a time, then the left hand breaks its chords.' },
  'ks-ode': { pack: 'warmups', years: '1770-1827', publicDomain: died('Ludwig van Beethoven', 1827), difficulty: 2, summary: 'The Ninth Symphony theme: steps and repeats.' },
  'store-scarborough': { pack: 'warmups', years: 'traditional', publicDomain: folk('This is the old ballad tune, not the 1966 Simon and Garfunkel arrangement.'), difficulty: 2, summary: 'A dorian-mode ballad over a slow, steady bass.' },
  'ks-minuet': { pack: 'classics', years: '1677-1733', publicDomain: died('Christian Petzold', 1733), difficulty: 3, summary: 'The notebook minuet, long credited to Bach. Waltz time, two hands.' },
  'ks-furelise': { pack: 'classics', years: '1770-1827', publicDomain: died('Ludwig van Beethoven', 1827), difficulty: 4, summary: 'The famous opening, with its rocking left hand.' },
  'ks-greensleeves': { pack: 'classics', years: 'traditional', publicDomain: folk('English, sixteenth century.'), difficulty: 3, summary: 'A minor and slow, with a long singing line.' },
  'store-prelude-c': { pack: 'classics', years: '1685-1750', publicDomain: died('Johann Sebastian Bach', 1750), difficulty: 3, summary: 'Broken C-major arpeggios, great for even finger spacing.' },
  'store-moonlight': { pack: 'classics', years: '1770-1827', publicDomain: died('Ludwig van Beethoven', 1827), difficulty: 5, summary: 'Sustained C#-minor triplets with a singing top note.' },
  'store-clair': { pack: 'classics', years: '1862-1918', publicDomain: died('Claude Debussy', 1918), difficulty: 6, summary: 'Gentle Db-major thirds, played with space.' },
  'ks-gymnopedie': { pack: 'classics', years: '1866-1925', publicDomain: died('Erik Satie', 1925), difficulty: 4, summary: 'Slow and exposed: every wrong note shows.' },
  'store-turkish-march': { pack: 'arcade', years: '1756-1791', publicDomain: died('Wolfgang Amadeus Mozart', 1791), difficulty: 5, summary: 'Crisp A-minor turns and a lively left hand.' },
  'store-korobeiniki': { pack: 'arcade', years: 'traditional', publicDomain: folk('Russian folk tune (words by Nikolay Nekrasov, 1861). This is not the Tetris arrangement or recording.'), difficulty: 4, summary: 'A fast A-minor folk tune made for rhythm drills.' },
  'ks-canon': { pack: 'arcade', years: '1653-1706', publicDomain: died('Johann Pachelbel', 1706), difficulty: 5, summary: 'The eight-chord ground three times, speeding up to sixteenths.' },
};

/** Lower-case ASCII with dashes: "Für Elise (opening)" -> "fur-elise-opening". */
export function slugify(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export const assetName = (title: string): string => `${slugify(title)}.mid`;

function fromPiece(p: CatPiece): FreeSong {
  const f = FACTS[p.id]!;
  return {
    id: p.id, title: p.title, composer: p.composer, years: f.years, publicDomain: f.publicDomain, pack: f.pack,
    difficulty: f.difficulty, bpm: p.bpm, beatsPerBar: p.beatsPerBar, key: p.key, summary: f.summary, builtIn: true, asset: assetName(p.title),
  };
}

function fromEntry(e: StoreEntry): FreeSong {
  const f = FACTS[e.id]!;
  return {
    id: e.id, title: e.title, composer: e.composer, years: f.years, publicDomain: f.publicDomain, pack: f.pack,
    difficulty: f.difficulty, bpm: e.bpm, beatsPerBar: e.beatsPerBar, key: e.key, summary: f.summary, builtIn: false, asset: assetName(e.title),
  };
}

/** Every free song, grouped by pack, in the order of FACTS inside a pack. */
export const FREE_SONGS: FreeSong[] = (() => {
  const all = [...catalogue.map(fromPiece), ...STORE_ENTRIES.map(fromEntry)];
  const order = Object.keys(FACTS);
  const packIndex = (id: PackId) => PACKS.findIndex((p) => p.id === id);
  return all.sort((a, b) => packIndex(a.pack) - packIndex(b.pack) || order.indexOf(a.id) - order.indexOf(b.id));
})();

export const freeSongById = new Map(FREE_SONGS.map((s) => [s.id, s]));

export const songsOfPack = (pack: PackId): FreeSong[] => FREE_SONGS.filter((s) => s.pack === pack);

/** Accents are dropped and characters Windows forbids are removed, so a file has the same name on every system. */
const fileSafe = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[<>:"/\\|?*]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

/** Path of a song inside songs/: `<pack folder>/<Composer> - <Title>.mid`. */
export function songPath(s: FreeSong): string {
  const folder = PACKS.find((p) => p.id === s.pack)!.folder;
  return `${folder}/${fileSafe(s.composer)} - ${fileSafe(s.title)}.mid`;
}
