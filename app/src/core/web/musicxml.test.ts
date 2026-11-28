import { describe, expect, it } from 'vitest';
import { parseMusicXml, parsedToMidiBytes } from './musicxml';
import { parseMidi } from './midiimport';

const SAMPLE_XML = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1">
  <work><work-title>Crystal Prelude</work-title></work>
  <part-list>
    <score-part id="P1">
      <part-name>Piano</part-name>
      <midi-instrument id="P1-I1"><midi-channel>1</midi-channel><midi-program>1</midi-program></midi-instrument>
    </score-part>
  </part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>2</divisions>
        <key><fifths>1</fifths><mode>major</mode></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
      </attributes>
      <sound tempo="120"/>
      <note>
        <pitch><step>G</step><octave>4</octave></pitch>
        <duration>2</duration>
        <staff>1</staff>
        <notations><technical><fingering>2</fingering></technical></notations>
      </note>
      <note>
        <pitch><step>B</step><octave>4</octave></pitch>
        <duration>2</duration>
        <tie type="start"/>
        <staff>1</staff>
      </note>
      <note>
        <pitch><step>B</step><octave>4</octave></pitch>
        <duration>2</duration>
        <tie type="stop"/>
        <staff>1</staff>
      </note>
      <backup><duration>6</duration></backup>
      <note>
        <pitch><step>G</step><octave>2</octave></pitch>
        <duration>4</duration>
        <staff>2</staff>
      </note>
      <note>
        <chord/>
        <pitch><step>D</step><octave>3</octave></pitch>
        <duration>4</duration>
        <staff>2</staff>
      </note>
    </measure>
  </part>
</score-partwise>`;

describe('parseMusicXml', () => {
  it('parses title, tempo, key tonic, two piano staves, ties, chords, and fingering', () => {
    const p = parseMusicXml(SAMPLE_XML);
    expect(p.title).toBe('Crystal Prelude');
    expect(p.bpm).toBe(120);
    expect(p.tonic).toBe(7); // G major (1 sharp)
    expect(p.parts).toHaveLength(2);
    expect(p.parts[0]!.hand).toBe('right');
    expect(p.parts[1]!.hand).toBe('left');
    // Tied B4 notes merge into 1000 ms
    expect(p.notes[0]).toHaveLength(2);
    expect(p.notes[0]![0]).toMatchObject({ pitch: 67, startMs: 0, durMs: 500, finger: 2 });
    expect(p.notes[0]![1]).toMatchObject({ pitch: 71, startMs: 500, durMs: 1000 });
    // Bass chord shares startMs 0
    expect(p.notes[1]).toHaveLength(2);
    expect(p.notes[1]![0]!.startMs).toBe(0);
    expect(p.notes[1]![1]!.startMs).toBe(0);
  });

  it('round-trips cleanly to standard MIDI bytes', () => {
    const p = parseMusicXml(SAMPLE_XML);
    const bytes = parsedToMidiBytes(p);
    const reparsed = parseMidi(bytes.slice().buffer);
    expect(reparsed.title).toBe('Crystal Prelude');
    expect(reparsed.noteCount).toBe(4);
  });

  it('rejects non-score XML with a readable error', () => {
    expect(() => parseMusicXml('<hello/>')).toThrow(/not a readable musicxml/i);
  });
});
