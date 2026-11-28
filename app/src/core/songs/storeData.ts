/**
 * Note data for the six short arrangements that are not built into the app (they ship in the free song packs).
 * Pure data, no imports: the export script and the app both read it. All six are original arrangements written for
 * this project of public-domain tunes. Each is a short excerpt, not the whole piece.
 *
 * rh / lh: [midi pitch, start beat, length in beats]. One beat is one quarter note.
 */
export interface StoreEntry {
  id: string;
  title: string;
  composer: string;
  bpm: number;
  beatsPerBar: number;
  /** Key signature for the MIDI file, e.g. 'C major'. */
  key: string;
  rh: [number, number, number][];
  lh: [number, number, number][];
}

export const STORE_ENTRIES: StoreEntry[] = [
  {
    id: 'store-prelude-c',
    title: 'Prelude in C Major (BWV 846)',
    composer: 'Johann Sebastian Bach',
    bpm: 80,
    beatsPerBar: 4,
    key: 'C major',
    rh: [
      [64, 0.5, 0.5], [67, 1, 0.5], [72, 1.5, 0.5], [67, 2, 0.5], [72, 2.5, 0.5], [64, 3, 0.5], [67, 3.5, 0.5],
      [62, 4.5, 0.5], [69, 5, 0.5], [74, 5.5, 0.5], [69, 6, 0.5], [74, 6.5, 0.5], [62, 7, 0.5], [69, 7.5, 0.5],
    ],
    lh: [
      [48, 0, 2], [60, 0.25, 1.75],
      [48, 4, 2], [62, 4.25, 1.75],
    ],
  },
  {
    id: 'store-turkish-march',
    title: 'Rondo Alla Turca (Theme)',
    composer: 'Wolfgang Amadeus Mozart',
    bpm: 132,
    beatsPerBar: 4,
    key: 'A minor',
    rh: [
      [71, 0, 0.5], [69, 0.5, 0.5], [68, 1, 0.5], [69, 1.5, 0.5], [72, 2, 1.5],
      [74, 4, 0.5], [72, 4.5, 0.5], [71, 5, 0.5], [72, 5.5, 0.5], [76, 6, 1.5],
    ],
    lh: [
      [45, 2, 1], [52, 2.5, 0.5], [57, 3, 0.5],
      [45, 6, 1], [52, 6.5, 0.5], [57, 7, 0.5],
    ],
  },
  {
    id: 'store-korobeiniki',
    title: 'Korobeiniki (Folk Dance)',
    composer: 'Traditional',
    bpm: 140,
    beatsPerBar: 4,
    key: 'A minor',
    rh: [
      [76, 0, 1], [71, 1, 0.5], [72, 1.5, 0.5], [74, 2, 1], [72, 3, 0.5], [71, 3.5, 0.5],
      [69, 4, 1], [69, 5, 0.5], [72, 5.5, 0.5], [76, 6, 1], [74, 7, 0.5], [72, 7.5, 0.5],
    ],
    lh: [
      [40, 0, 1], [52, 1, 1], [40, 2, 1], [52, 3, 1],
      [45, 4, 1], [57, 5, 1], [45, 6, 1], [57, 7, 1],
    ],
  },
  {
    id: 'store-scarborough',
    title: 'Scarborough Fair',
    composer: 'Traditional',
    bpm: 92,
    beatsPerBar: 3,
    key: 'D minor',
    rh: [
      [62, 0, 2], [62, 2, 1], [69, 3, 1], [69, 4, 2], [64, 6, 1], [65, 7, 1], [64, 8, 2], [62, 10, 2],
    ],
    lh: [
      [50, 0, 3], [57, 3, 3], [48, 6, 3], [50, 9, 3],
    ],
  },
  {
    id: 'store-moonlight',
    title: 'Moonlight Sonata (Op. 27 No. 2)',
    composer: 'Ludwig van Beethoven',
    bpm: 64,
    beatsPerBar: 4,
    key: 'C# minor',
    rh: [
      [56, 0, 0.5], [61, 0.5, 0.5], [64, 1, 0.5], [56, 1.5, 0.5], [61, 2, 0.5], [64, 2.5, 0.5],
      [68, 3, 1], [56, 3, 0.5], [61, 3.5, 0.5], [64, 4, 0.5], [68, 4.5, 0.5],
    ],
    lh: [
      [37, 0, 4], [49, 0, 4],
    ],
  },
  {
    id: 'store-clair',
    title: 'Clair de Lune (Opening)',
    composer: 'Claude Debussy',
    bpm: 68,
    beatsPerBar: 4,
    key: 'Db major',
    rh: [
      [77, 0.5, 1.5], [73, 2, 1], [77, 3, 1], [75, 4, 2], [72, 6, 2],
    ],
    lh: [
      [53, 0, 3], [56, 0, 3], [51, 4, 4], [55, 4, 4],
    ],
  },
];
