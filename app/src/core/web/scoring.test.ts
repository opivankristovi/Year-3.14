import { describe, expect, it } from 'vitest';
import {
  Judge,
  SCORING_VERSION,
  WINDOW_MS,
  effectiveInputTime,
  gradeFor,
  judgmentFor,
  multiplierFor,
  scoreReplay,
  summarize,
  timingLabel,
  type ReplayLog,
  type ScoringNote,
} from './scoring';

const note = (id: number, pitch: number, startMs: number, durMs = 200): ScoringNote => ({ id, pitch, startMs, durMs });
const line = (n: number, gap = 500): ScoringNote[] => Array.from({ length: n }, (_, i) => note(i, 60, 1000 + i * gap));

describe('constants', () => {
  it('has scoring version 1 and the spec windows', () => {
    expect(SCORING_VERSION).toBe(1);
    expect(WINDOW_MS).toEqual({ perfect: 35, great: 70, good: 120 });
  });
});

describe('windows', () => {
  it.each([
    [0, 'perfect'],
    [35, 'perfect'],
    [35.01, 'great'],
    [70, 'great'],
    [70.01, 'good'],
    [120, 'good'],
    [120.01, null],
  ])('offset %d at 100%% is %s', (d, want) => {
    expect(judgmentFor(d, 100)).toBe(want);
  });

  it('scales by speed so real-time windows stay the same', () => {
    expect(judgmentFor(17.5, 50)).toBe('perfect');
    expect(judgmentFor(17.6, 50)).toBe('great');
    expect(judgmentFor(60, 50)).toBe('good');
    expect(judgmentFor(60.1, 50)).toBe(null);
    expect(judgmentFor(52.5, 150)).toBe('perfect');
  });

  it('judges a press early and late symmetrically through the judge', () => {
    for (const [off, want] of [[-35, 'perfect'], [-70, 'great'], [120, 'good']] as const) {
      const j = new Judge([note(0, 60, 1000)], 'rhythm', 100);
      const out = j.press(60, 1000 + off);
      const e = out.events.find((x) => x.type === 'judged');
      expect(e && e.type === 'judged' && e.judgment).toBe(want);
    }
  });

  it('a press outside the Good window is a wrong note and the note later misses', () => {
    const j = new Judge([note(0, 60, 1000)], 'rhythm', 100);
    expect(j.press(60, 1121).kind).toBe('wrong');
    j.finalize();
    const s = j.stats();
    expect(s.wrongNotes).toBe(1);
    expect(s.counts.miss).toBe(1);
  });

  it('sweeps a Miss only after the Good window closes', () => {
    const j = new Judge([note(0, 60, 1000)], 'rhythm', 100);
    expect(j.advance(1120)).toHaveLength(0);
    const out = j.advance(1120.5);
    expect(out[0]).toMatchObject({ type: 'judged', judgment: 'miss' });
  });

  it('applies the latency offset as wall ms scaled by speed', () => {
    expect(effectiveInputTime(1030, 30, 100)).toBe(1000);
    expect(effectiveInputTime(1015, 30, 50)).toBe(1000);
  });
});

describe('matching', () => {
  it('takes the closest candidate and judges each note once', () => {
    const j = new Judge([note(0, 60, 1000), note(1, 60, 1100)], 'rhythm', 100);
    const a = j.press(60, 1090).events[0]!;
    expect(a).toMatchObject({ noteId: 1 });
    const b = j.press(60, 1090).events[0]!;
    expect(b).toMatchObject({ noteId: 0 });
    expect(j.press(60, 1090).kind).toBe('wrong');
  });

  it('only matches the same pitch', () => {
    const j = new Judge([note(0, 60, 1000)], 'rhythm', 100);
    expect(j.press(61, 1000).kind).toBe('wrong');
  });

  it('count-in presses that hit nothing are free', () => {
    const j = new Judge([note(0, 60, 3000)], 'rhythm', 100);
    expect(j.press(60, -500).kind).toBe('ignored');
    expect(j.stats().wrongNotes).toBe(0);
  });

  it('wrong notes are counted but do not break the combo', () => {
    const notes = line(30);
    const j = new Judge(notes, 'rhythm', 100);
    for (let i = 0; i < 12; i++) j.press(60, notes[i]!.startMs);
    expect(j.stats().combo).toBe(12);
    j.press(70, notes[12]!.startMs - 200);
    expect(j.stats().combo).toBe(12);
    expect(j.stats().wrongNotes).toBe(1);
  });
});

describe('combo, chords and multiplier', () => {
  it('multiplier steps at 25, 50 and 75 and caps at 4', () => {
    expect([0, 24, 25, 49, 50, 74, 75, 500].map(multiplierFor)).toEqual([1, 1, 2, 2, 3, 3, 4, 4]);
  });

  it('points use the multiplier the combo had when the note was judged', () => {
    const notes = line(30);
    const j = new Judge(notes, 'rhythm', 100);
    const mults: number[] = [];
    for (const n of notes) {
      const e = j.press(60, n.startMs).events[0]!;
      if (e.type === 'judged') mults.push(e.multiplier);
    }
    expect(mults[24]).toBe(1);
    expect(mults[25]).toBe(2);
    expect(j.stats().points).toBe(25 * 300 + 5 * 600);
  });

  it('a chord is one combo step and its notes share a multiplier', () => {
    const chord = [note(0, 60, 1000), note(1, 64, 1004), note(2, 67, 1010)];
    const j = new Judge(chord, 'rhythm', 100);
    j.press(60, 1000);
    expect(j.stats().combo).toBe(0);
    j.press(64, 1004);
    expect(j.stats().combo).toBe(0);
    const out = j.press(67, 1010).events[0]!;
    expect(out).toMatchObject({ combo: 1, multiplier: 1 });
    expect(j.stats().maxCombo).toBe(1);
  });

  it('notes more than 10 ms apart are separate chords', () => {
    const j = new Judge([note(0, 60, 1000), note(1, 64, 1011)], 'rhythm', 100);
    j.press(60, 1000);
    expect(j.stats().combo).toBe(1);
  });

  it('a miss on any note of a chord breaks the combo and stops the chord counting', () => {
    const notes = [...line(12), note(100, 60, 8000), note(101, 64, 8000)];
    const j = new Judge(notes, 'rhythm', 100);
    for (const n of notes.slice(0, 12)) j.press(60, n.startMs);
    expect(j.stats().combo).toBe(12);
    j.press(60, 8000);
    const out = j.advance(8200);
    expect(out.map((e) => e.type)).toContain('comboBroken');
    expect(j.stats().combo).toBe(0);
    j.press(64, 8100); // too late: already missed
    expect(j.stats().combo).toBe(0);
  });

  it('emits comboBroken only for combos of 10 or more', () => {
    const j = new Judge(line(5), 'rhythm', 100);
    for (const n of line(3)) j.press(60, n.startMs);
    const out = j.advance(1000 + 3 * 500 + 200);
    expect(out.some((e) => e.type === 'comboBroken')).toBe(false);
  });
});

describe('accuracy, score, grade', () => {
  it('all Perfect gives 100 and S', () => {
    const notes = line(20);
    const j = new Judge(notes, 'rhythm', 100);
    for (const n of notes) j.press(60, n.startMs);
    j.finalize();
    expect(summarize('rhythm', j.stats())).toMatchObject({ score: 100, accuracy: 100, grade: 'S', maxCombo: 20 });
  });

  it('credits Great 80% and Good 50%', () => {
    const notes = line(4);
    const j = new Judge(notes, 'rhythm', 100);
    j.press(60, notes[0]!.startMs); // perfect
    j.press(60, notes[1]!.startMs + 60); // great
    j.press(60, notes[2]!.startMs + 100); // good
    j.press(60, notes[3]!.startMs - 100); // good
    j.finalize();
    expect(summarize('rhythm', j.stats()).accuracy).toBe((100 + 80 + 50 + 50) / 4);
  });

  it('wrong notes cost up to 10 points in Rhythm and Performance', () => {
    const notes = line(10);
    const j = new Judge(notes, 'performance', 100);
    for (const n of notes) j.press(60, n.startMs);
    for (let i = 0; i < 3; i++) j.press(70, 7000 + i * 10);
    j.finalize();
    // 3 wrong over 10 notes = 6 point penalty
    expect(summarize('performance', j.stats()).score).toBe(94);
    const k = new Judge(notes, 'performance', 100);
    for (const n of notes) k.press(60, n.startMs);
    for (let i = 0; i < 40; i++) k.press(70, 7000 + i * 10);
    k.finalize();
    expect(summarize('performance', k.stats()).score).toBe(90); // capped at 10
  });

  it('S needs a score of 95 and no Miss', () => {
    expect(gradeFor('rhythm', 100, 0)).toBe('S');
    expect(gradeFor('rhythm', 95, 0)).toBe('S');
    expect(gradeFor('rhythm', 99, 1)).toBe('A');
    expect(gradeFor('performance', 94, 0)).toBe('A');
    expect(gradeFor('rhythm', 90, 0)).toBe('A');
    expect(gradeFor('rhythm', 89, 0)).toBe('B');
    expect(gradeFor('rhythm', 80, 0)).toBe('B');
    expect(gradeFor('rhythm', 70, 3)).toBe('C');
    expect(gradeFor('rhythm', 69, 3)).toBe('D');
  });

  it('a 99 with one Miss is an A in a real run', () => {
    const notes = line(100);
    const j = new Judge(notes, 'rhythm', 100);
    for (const n of notes.slice(1)) j.press(60, n.startMs);
    j.finalize();
    const s = summarize('rhythm', j.stats());
    expect(s.score).toBe(99);
    expect(s.grade).toBe('A');
  });

  it('unplayed notes count as Misses at the end', () => {
    const j = new Judge(line(4), 'rhythm', 100);
    j.finalize();
    expect(summarize('rhythm', j.stats())).toMatchObject({ score: 0, grade: 'D' });
    expect(j.stats().counts.miss).toBe(4);
  });
});

describe('Practice', () => {
  const notes = [note(0, 60, 1000), note(1, 64, 1000), note(2, 62, 2000)];

  it('judges any matching pitch of the waiting chord Perfect, with no combo or multiplier', () => {
    const j = new Judge(notes, 'melody', 100);
    expect(j.pendingChord()).toEqual({ startMs: 1000, pitches: [60, 64] });
    const e = j.press(60, 1000).events[0]!;
    expect(e).toMatchObject({ judgment: 'perfect', combo: 0, multiplier: 1 });
    expect(j.pendingChord()).toEqual({ startMs: 1000, pitches: [64] });
    j.press(64, 1000);
    expect(j.pendingChord()).toEqual({ startMs: 2000, pitches: [62] });
    expect(j.stats().maxCombo).toBe(0);
  });

  it('only the waiting chord can be matched', () => {
    const j = new Judge(notes, 'melody', 100);
    expect(j.press(62, 1000).kind).toBe('wrong');
    expect(j.stats().wrongNotes).toBe(1);
  });

  it('never sweeps Misses', () => {
    const j = new Judge(notes, 'melody', 100);
    expect(j.advance(99999)).toHaveLength(0);
  });

  it('score is hits minus a wrong-note penalty capped at 20, and the grade caps at A', () => {
    const j = new Judge(notes, 'melody', 100);
    for (const n of notes) j.press(n.pitch, n.startMs);
    j.finalize();
    const clean = summarize('melody', j.stats());
    expect(clean.score).toBe(100);
    expect(clean.grade).toBe('A');

    const k = new Judge(notes, 'melody', 100);
    for (let i = 0; i < 2; i++) k.press(90, 500 + i);
    for (const n of notes) k.press(n.pitch, n.startMs);
    k.finalize();
    // 2 wrong / 3 notes * 40 = 26.7, capped at 20
    expect(summarize('melody', k.stats()).score).toBe(80);
  });

  it('half the notes played scores about half', () => {
    const j = new Judge(notes, 'melody', 100);
    j.press(60, 1000);
    j.finalize();
    expect(summarize('melody', j.stats()).score).toBe(33);
  });
});

describe('hold rule (Performance)', () => {
  const long = note(0, 60, 1000, 1000);

  it('releasing before 75% of a long note halves its points', () => {
    const j = new Judge([long], 'performance', 100);
    j.press(60, 1000);
    const out = j.release(60, 1000 + 700);
    expect(out[0]).toMatchObject({ type: 'hold', short: true });
    expect(j.stats().points).toBe(150);
  });

  it('holding for 75% or more keeps full points', () => {
    const j = new Judge([long], 'performance', 100);
    j.press(60, 1000);
    expect(j.release(60, 1000 + 750)).toHaveLength(0);
    expect(j.stats().points).toBe(300);
  });

  it('notes shorter than 400 ms have no hold rule', () => {
    const j = new Judge([note(0, 60, 1000, 399)], 'performance', 100);
    j.press(60, 1000);
    expect(j.release(60, 1010)).toHaveLength(0);
    expect(j.stats().points).toBe(300);
  });

  it('Rhythm ignores held length', () => {
    const j = new Judge([long], 'rhythm', 100);
    j.press(60, 1000);
    expect(j.release(60, 1010)).toHaveLength(0);
    expect(j.stats().points).toBe(300);
  });
});

describe('seek and re-arm', () => {
  it('clears judgments at and after the target so they can be played again', () => {
    const notes = line(6);
    const j = new Judge(notes, 'rhythm', 100);
    for (const n of notes) j.press(60, n.startMs);
    j.seek(notes[3]!.startMs);
    expect(j.stats().counts.perfect).toBe(3);
    for (const n of notes.slice(3)) j.press(60, n.startMs + 50);
    j.finalize();
    expect(j.stats().counts).toEqual({ perfect: 3, great: 3, good: 0, miss: 0 });
  });

  it('notes skipped by a forward seek are not missed live but count as Misses at the end', () => {
    const notes = line(6);
    const j = new Judge(notes, 'rhythm', 100);
    j.seek(notes[4]!.startMs);
    expect(j.advance(99999).filter((e) => e.type === 'judged').length).toBe(2);
    j.finalize();
    expect(j.stats().counts.miss).toBe(6);
  });
});

describe('scoreReplay', () => {
  it('re-scores a log to the same numbers as the live judge', () => {
    const notes = line(20);
    const log: ReplayLog = {
      chartHash: 'x',
      mode: 'rhythm',
      hand: 'right',
      speedPct: 100,
      latencyOffsetMs: 10,
      scoringVersion: SCORING_VERSION,
      events: notes.map((n, i) => ({ t: n.startMs + 10 + (i % 3) * 20, pitch: 60, down: true, vel: 90 })),
      controls: [],
    };
    const live = new Judge(notes, 'rhythm', 100);
    for (const e of log.events) live.press(e.pitch, effectiveInputTime(e.t, 10, 100));
    live.finalize();
    expect(scoreReplay({ playable: notes }, log)).toEqual(summarize('rhythm', live.stats()));
  });

  it('timing labels: Early below -15, Late above +15, never for Perfect', () => {
    expect(timingLabel('great', -16)).toBe('early');
    expect(timingLabel('great', 16)).toBe('late');
    expect(timingLabel('good', 15)).toBe(null);
    expect(timingLabel('perfect', -30)).toBe(null);
  });
});
