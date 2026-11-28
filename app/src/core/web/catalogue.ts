/**
 * Seed catalogue: eight short, original two-hand arrangements of public-domain melodies.
 * Written as note data (pitch, start beat, length in beats, hand, finger) through a tiny text notation:
 *
 *   "C4/1:1 E4:.5 r:.5 C3+G3:2"
 *   token = (note | note+note... | r) [/finger] : lengthInBeats       (r = rest; "#" sharp, "b" flat; C4 = MIDI 60)
 *
 * One beat is one quarter note. Each piece is validated at load time: both hands must fill exactly
 * bars * beatsPerBar beats, so a typo in a bar length fails loudly instead of drifting.
 */

export interface CatNote {
  pitch: number;
  startBeat: number;
  lenBeats: number;
  hand: 'left' | 'right';
  finger: number | null;
  velocity: number;
}

export interface CatPiece {
  id: string;
  title: string;
  composer: string;
  arranger: string;
  groupId: string;
  tags: string[];
  key: string;
  bpm: number;
  beatsPerBar: number;
  bars: number;
  notes: CatNote[];
}

export interface CatGroup {
  id: string;
  name: string;
  tone: 'one' | 'two' | 'three';
}

/** Bump when the note data changes so the seed re-imports the pieces. */
export const CATALOGUE_VERSION = 2;

export const catalogueGroups: CatGroup[] = [
  { id: 'warmup', name: 'Warm-up', tone: 'one' },
  { id: 'classics', name: 'Classics', tone: 'two' },
  { id: 'challenge', name: 'Challenge', tone: 'three' },
];

const PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

function pitchOf(name: string): number {
  const m = /^([A-G])([#b]?)(-?\d)$/.exec(name);
  if (!m) throw new Error(`Bad note name "${name}"`);
  const pc = PC[m[1]!]! + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
  return 12 * (Number(m[3]) + 1) + pc;
}

/** Parse a hand's notation into notes starting at beat 0. Returns the notes and the total length in beats. */
function line(src: string, hand: 'left' | 'right', velocity: number): { notes: CatNote[]; beats: number } {
  const notes: CatNote[] = [];
  let t = 0;
  for (const tok of src.trim().split(/\s+/)) {
    const colon = tok.lastIndexOf(':');
    if (colon < 0) throw new Error(`Missing length in "${tok}"`);
    const len = Number(tok.slice(colon + 1));
    if (!(len > 0)) throw new Error(`Bad length in "${tok}"`);
    const [head, fingerStr] = tok.slice(0, colon).split('/');
    if (head !== 'r') {
      const finger = fingerStr ? Number(fingerStr) : null;
      for (const n of head!.split('+')) {
        notes.push({ pitch: pitchOf(n), startBeat: t, lenBeats: len, hand, finger, velocity });
      }
    }
    t += len;
  }
  return { notes, beats: t };
}

const join = (...parts: string[]) => parts.join(' ');

function piece(meta: Omit<CatPiece, 'notes' | 'arranger'>, rh: string, lh: string): CatPiece {
  const r = line(rh, 'right', 88);
  const l = line(lh, 'left', 62);
  const want = meta.bars * meta.beatsPerBar;
  if (Math.abs(r.beats - want) > 1e-9 || Math.abs(l.beats - want) > 1e-9) {
    throw new Error(`${meta.title}: bars do not add up (RH ${r.beats}, LH ${l.beats}, expected ${want})`);
  }
  return { ...meta, arranger: 'Year-3.14', notes: [...r.notes, ...l.notes] };
}

/* ------------------------------------------------------------------ Warm-up */

// Twinkle Twinkle Little Star: C major, 2/4, 24 bars (six 4-bar lines: A B C C A B). Five-finger position.
const twL1 = 'C4/1:1 C4/1:1 G4/4:1 G4/4:1 A4/5:1 A4/5:1 G4/4:2';
const twL2 = 'F4/4:1 F4/4:1 E4/3:1 E4/3:1 D4/2:1 D4/2:1 C4/1:2';
const twL3 = 'G4/5:1 G4/5:1 F4/4:1 F4/4:1 E4/3:1 E4/3:1 D4/2:2';
const twC = 'C3+G3:2';
const twF = 'F2+C3:2';
const twG = 'G2+D3:2';
const twinkle = piece(
  {
    id: 'ks-twinkle',
    title: 'Twinkle Twinkle Little Star',
    composer: 'Traditional',
    groupId: 'warmup',
    tags: ['nursery', 'beginner', 'c major'],
    key: 'C major',
    bpm: 96,
    beatsPerBar: 2,
    bars: 24,
  },
  join(twL1, twL2, twL3, twL3, twL1, twL2),
  join(
    twC, twC, twF, twC, // line 1: C C F C
    twF, twC, twG, twC, // line 2: F C G C
    twC, twF, twC, twG, // line 3: C F C G
    twC, twF, twC, twG, // line 3 again
    twC, twC, twF, twC,
    twF, twC, twG, twC,
  ),
);

// Mary Had a Little Lamb: C major, 4/4, 16 bars (8-bar tune, twice; the second time the left hand breaks the chords).
const maryA =
  'E4/3:1 D4/2:1 C4/1:1 D4/2:1  E4/3:1 E4/3:1 E4/3:2  D4/2:1 D4/2:1 D4/2:2  E4/3:1 G4/5:1 G4/5:2 ' +
  'E4/3:1 D4/2:1 C4/1:1 D4/2:1  E4/3:1 E4/3:1 E4/3:1 E4/3:1  D4/2:1 D4/2:1 E4/3:1 D4/2:1  C4/1:4';
const mC = 'C3+G3:4';
const mG = 'G2+D3:4';
const mCb = 'C3:1 G3:1 E3:1 G3:1';
const mGb = 'G2:1 D3:1 B2:1 D3:1';
const mary = piece(
  {
    id: 'ks-mary',
    title: 'Mary Had a Little Lamb',
    composer: 'Traditional',
    groupId: 'warmup',
    tags: ['nursery', 'beginner', 'c major'],
    key: 'C major',
    bpm: 100,
    beatsPerBar: 4,
    bars: 16,
  },
  join(maryA, maryA),
  join(mC, mC, mG, mC, mC, mC, mG, mC, mCb, mCb, mGb, mCb, mCb, mCb, mGb, mC),
);

// Ode to Joy (Beethoven, Symphony no. 9, theme): C major, 4/4, 16 bars (A A' B A').
const odeA1 = 'E4/3:1 E4/3:1 F4/4:1 G4/5:1';
const odeA2 = 'G4/5:1 F4/4:1 E4/3:1 D4/2:1';
const odeA3 = 'C4/1:1 C4/1:1 D4/2:1 E4/3:1';
const ode = piece(
  {
    id: 'ks-ode',
    title: 'Ode to Joy',
    composer: 'Ludwig van Beethoven',
    groupId: 'warmup',
    tags: ['beethoven', 'symphony', 'c major'],
    key: 'C major',
    bpm: 100,
    beatsPerBar: 4,
    bars: 16,
  },
  join(
    odeA1, odeA2, odeA3, 'E4/3:1.5 D4/2:.5 D4/2:2',
    odeA1, odeA2, odeA3, 'D4/2:1.5 C4/1:.5 C4/1:2',
    'D4/2:1 D4/2:1 E4/3:1 C4/1:1',
    'D4/2:1 E4/3:.5 F4/4:.5 E4/3:1 C4/1:1',
    'D4/2:1 E4/3:.5 F4/4:.5 E4/3:1 D4/2:1',
    'C4/1:1 D4/2:1 G3:2',
    odeA1, odeA2, odeA3, 'D4/2:1.5 C4/1:.5 C4/1:2',
  ),
  join(
    mC, mG, mC, mG,
    mC, mG, mC, 'G2+D3:2 C3+G3:2',
    mG, 'G2+D3:2 C3+G3:2', mG, 'C3+G3:2 G2+D3:2',
    mC, mG, mC, 'G2+D3:2 C3+G3:2',
  ),
);

/* ------------------------------------------------------------------ Classics */

// Minuet in G (Christian Petzold, long credited to J. S. Bach): G major, 3/4, 16 bars (the 8-bar opening strain, twice).
const minA =
  'D5:1 G4:.5 A4:.5 B4:.5 C5:.5  D5:1 G4:1 G4:1  E5:1 C5:.5 D5:.5 E5:.5 F#5:.5  G5:1 G4:1 G4:1 ' +
  'C5:1 D5:.5 C5:.5 B4:.5 A4:.5  B4:1 C5:.5 B4:.5 A4:.5 G4:.5  A4:1 B4:.5 A4:.5 G4:.5 F#4:.5  G4:3';
const miG = 'G2+D3:3';
const miC = 'C3+G3:3';
const miD = 'D3+A3:3';
const miGb = 'G2:1 B2+D3:2';
const miCb = 'C3:1 E3+G3:2';
const miDb = 'D3:1 F#3+A3:2';
const minuet = piece(
  {
    id: 'ks-minuet',
    title: 'Minuet in G',
    composer: 'Christian Petzold',
    groupId: 'classics',
    tags: ['baroque', 'dance', 'g major', 'notebook'],
    key: 'G major',
    bpm: 112,
    beatsPerBar: 3,
    bars: 16,
  },
  join(minA, minA),
  join(miG, miG, miC, miG, miC, miG, miD, miG, miGb, miGb, miCb, miGb, miCb, miGb, miDb, miG),
);

// Fur Elise, opening (Beethoven, Bagatelle in A minor, WoO 59): 3/8, one beat = one quarter note, so a bar is 1.5 beats
// and a sixteenth is .25. Bar 1 is a lead-in holding the two-note pick-up. Form A A' B A, 29 bars.
const feRun = 'E5:.25 D#5:.25 E5:.25 B4:.25 D5:.25 C5:.25';
const fe2 = 'A4:.75 C4:.25 E4:.25 A4:.25';
const fe3 = 'B4:.75 E4:.25 G#4:.25 B4:.25';
const fe4 = 'C5:.75 E4:.25 E5:.25 D#5:.25';
const fe7 = 'B4:.75 E4:.25 C5:.25 B4:.25';
const fe8a = 'A4:.75 r:.25 E5:.25 D#5:.25'; // first ending: leads back to the top
const fe8b = 'A4:.75 B4:.25 C5:.25 D5:.25'; // second ending: leads into the B part
const fe8z = 'A4:1.5'; // final
const feB1 = 'E5:.75 G4:.25 F5:.25 E5:.25';
const feB2 = 'D5:.75 F4:.25 E5:.25 D5:.25';
const feB3 = 'C5:.75 E4:.25 D5:.25 C5:.25';
const feB4 = 'B4:.75 E4:.25 E5:.25 D#5:.25';
const feRest = 'r:1.5';
const lhA = 'A2:.25 E3:.25 A3:.25 r:.75';
const lhE = 'E2:.25 E3:.25 G#3:.25 r:.75';
const lhC = 'C3:.25 G3:.25 C4:.25 r:.75';
const lhG = 'G2:.25 G3:.25 B3:.25 r:.75';
const feBars = (end: string) => join(feRun, fe2, fe3, fe4, feRun, fe2, fe7, end);
const feLh = join(feRest, lhA, lhE, lhA, feRest, lhA, lhE, lhA);
const furElise = piece(
  {
    id: 'ks-furelise',
    title: 'Für Elise (opening)',
    composer: 'Ludwig van Beethoven',
    groupId: 'classics',
    tags: ['beethoven', 'bagatelle', 'a minor', 'romantic'],
    key: 'A minor',
    bpm: 72,
    beatsPerBar: 1.5,
    bars: 29,
  },
  join('r:1 E5:.25 D#5:.25', feBars(fe8a), feBars(fe8b), feB1, feB2, feB3, feB4, feBars(fe8z)),
  join(feRest, feLh, feLh, lhC, lhG, lhA, lhE, feRest, lhA, lhE, lhA, feRest, lhA, lhE, 'A2+E3+A3:1.5'),
);

// Greensleeves (traditional English): A minor, 3/4, 17 bars: a lead-in bar with the pick-up, then the first strain twice.
// The tune's pitch contour is traditional; the rhythm here is simplified to plain 3/4.
const grA = 'A4:2 C5:1  D5:2 E5:1  F5:1.5 E5:.5 D5:1  B4:2 G4:1  A4:1 B4:1 C5:1  A4:2 G#4:1  A4:1 B4:1 G#4:1';
const grAm = 'A2:1 C3+E3:1 C3+E3:1';
const grG = 'G2:1 B2+D3:1 B2+D3:1';
const grE = 'E2:1 B2+G#3:1 B2+G#3:1';
const greensleeves = piece(
  {
    id: 'ks-greensleeves',
    title: 'Greensleeves',
    composer: 'Traditional',
    groupId: 'classics',
    tags: ['english', 'folk', 'renaissance', 'a minor'],
    key: 'A minor',
    bpm: 100,
    beatsPerBar: 3,
    bars: 17,
  },
  join('r:2 E4:1', grA, 'E4:3', grA, 'A4:3'),
  join('r:3', grAm, grAm, grG, grG, grAm, grE, grE, grE, grAm, grAm, grG, grG, grAm, grE, grE, grAm),
);

/* ------------------------------------------------------------------ Challenge */

// Pachelbel's Canon (simplified): D major, 4/4, 25 bars. The eight-chord ground (D A Bm F#m G D G A) three times:
// whole-note melody, quarter-note arpeggios, sixteenth-note arpeggios, plus a closing chord. Written for this app.
const canonChords = [
  { bass: 'D3', fifth: 'A3', arp: ['D4', 'F#4', 'A4', 'D5'] },
  { bass: 'A2', fifth: 'E3', arp: ['A3', 'C#4', 'E4', 'A4'] },
  { bass: 'B2', fifth: 'F#3', arp: ['B3', 'D4', 'F#4', 'B4'] },
  { bass: 'F#2', fifth: 'C#3', arp: ['A3', 'C#4', 'F#4', 'A4'] },
  { bass: 'G2', fifth: 'D3', arp: ['B3', 'D4', 'G4', 'B4'] },
  { bass: 'D3', fifth: 'A3', arp: ['D4', 'F#4', 'A4', 'D5'] },
  { bass: 'G2', fifth: 'D3', arp: ['B3', 'D4', 'G4', 'B4'] },
  { bass: 'A2', fifth: 'E3', arp: ['A3', 'C#4', 'E4', 'A4'] },
];
const canonTune = ['F#5', 'E5', 'D5', 'C#5', 'B4', 'A4', 'B4', 'C#5'];
const cRh1 = canonTune.map((n) => `${n}:4`).join(' ');
const cRh2 = canonChords.map((c) => `${c.arp[0]}:1 ${c.arp[1]}:1 ${c.arp[2]}:1 ${c.arp[1]}:1`).join(' ');
const cRh3 = canonChords.map((c) => [0, 1, 2, 3, 2, 1, 2, 1, 0, 1, 2, 3, 2, 1, 2, 1].map((i) => `${c.arp[i]}:.25`).join(' ')).join(' ');
const cLh1 = canonChords.map((c) => `${c.bass}:4`).join(' ');
const cLh2 = canonChords.map((c) => `${c.bass}:2 ${c.fifth}:2`).join(' ');
const cLh3 = canonChords.map((c) => `${c.bass}:1 ${c.fifth}:1 ${c.bass}:1 ${c.fifth}:1`).join(' ');
const canon = piece(
  {
    id: 'ks-canon',
    title: 'Canon in D (simplified)',
    composer: 'Johann Pachelbel',
    groupId: 'challenge',
    tags: ['baroque', 'canon', 'd major', 'wedding'],
    key: 'D major',
    bpm: 72,
    beatsPerBar: 4,
    bars: 25,
  },
  join(cRh1, cRh2, cRh3, 'D4+F#4+A4+D5:4'),
  join(cLh1, cLh2, cLh3, 'D2+A2+D3:4'),
);

// Gymnopedie no. 1, opening (Erik Satie): D major, 3/4, 20 bars. Four bars of the Gmaj7 / Dmaj7 rocking accompaniment, then
// the theme twice over it (G G D D G G D D). Bass on beat 1, chord on beats 2-3.
const gyG = 'G2:1 B3+D4+F#4:2';
const gyD = 'D2:1 A3+C#4+F#4:2';
const gyPhrase1 = 'F#5:3  A5:2 G5:1  F#5:2 C#5:1  B4:2 C#5:1  D5:3  E5:2 D5:1  C#5:2 B4:1  A4:3';
const gyPhrase2 = 'F#5:3  A5:1.5 G5:.5 B5:1  F#5:2 C#5:1  B4:2 C#5:1  D5:3  E5:2 D5:1  C#5:2 B4:1  D5:3';
const gyLh = join(gyG, gyG, gyD, gyD);
const gymnopedie = piece(
  {
    id: 'ks-gymnopedie',
    title: 'Gymnopédie No. 1 (opening)',
    composer: 'Erik Satie',
    groupId: 'challenge',
    tags: ['satie', 'impressionist', 'slow', 'd major'],
    key: 'D major',
    bpm: 66,
    beatsPerBar: 3,
    bars: 20,
  },
  join('r:12', gyPhrase1, gyPhrase2),
  join(gyLh, gyLh, gyLh, gyLh, gyLh),
);

export const catalogue: CatPiece[] = [twinkle, mary, ode, minuet, furElise, greensleeves, canon, gymnopedie];

export const catalogueById = new Map(catalogue.map((p) => [p.id, p]));

export function pieceDurationMs(p: CatPiece): number {
  return Math.round(p.bars * p.beatsPerBar * (60000 / p.bpm));
}
