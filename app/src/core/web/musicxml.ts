/**
 * Pure MusicXML (.musicxml, .xml, .mxl) parser -> ParsedMidi + standard MIDI bytes.
 * Runs in both browser and Node/Vitest without DOMParser, and unpacks compressed .mxl archives via Zip + DecompressionStream.
 */
import { Midi } from '@tonejs/midi';
import type { SongPart } from '../types';
import { parseKeyTonic, type RawNote } from './chart';
import { assignHands, type ParsedMidi } from './midiimport';

interface XmlNode {
  tag: string;
  attrs: Record<string, string>;
  text: string;
  children: XmlNode[];
}

function decodeEntities(s: string): string {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

/** Tiny self-contained XML tree parser (ignores comments, processing instructions, DOCTYPE, CDATA). */
function parseXml(xml: string): XmlNode {
  const cleaned = xml
    .replace(/^\uFEFF/, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<\?[\s\S]*?\?>/g, '')
    .replace(/<!DOCTYPE[\s\S]*?>/gi, '');
  const root: XmlNode = { tag: '#root', attrs: {}, text: '', children: [] };
  const stack: XmlNode[] = [root];
  const tagRe = /<(\/?)([A-Za-z0-9_:-]+)([^>]*?)(\/?)>/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = tagRe.exec(cleaned)) !== null) {
    const cur = stack[stack.length - 1]!;
    if (m.index > last) {
      const txt = decodeEntities(cleaned.slice(last, m.index));
      if (txt.trim()) cur.text += txt;
    }
    last = tagRe.lastIndex;
    const closing = m[1] === '/';
    const tag = m[2]!;
    const attrStr = m[3] ?? '';
    const selfClose = m[4] === '/';
    if (closing) {
      while (stack.length > 1 && stack[stack.length - 1]!.tag !== tag) stack.pop();
      if (stack.length > 1) stack.pop();
      continue;
    }
    const attrs: Record<string, string> = {};
    const attrRe = /([A-Za-z0-9_:-]+)\s*=\s*["']([^"']*)["']/g;
    let am: RegExpExecArray | null;
    while ((am = attrRe.exec(attrStr)) !== null) attrs[am[1]!] = decodeEntities(am[2]!);
    const node: XmlNode = { tag, attrs, text: '', children: [] };
    cur.children.push(node);
    if (!selfClose) stack.push(node);
  }
  return root.children[0] ?? root;
}

const child = (n: XmlNode, tag: string) => n.children.find((c) => c.tag === tag);
const children = (n: XmlNode, tag: string) => n.children.filter((c) => c.tag === tag);
const childText = (n: XmlNode, tag: string) => child(n, tag)?.text.trim() ?? '';

const STEP_PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const FIFTHS_TO_PC = [0, 7, 2, 9, 4, 11, 6, 1]; // C, G, D, A, E, B, F#, C#

function fifthsToTonic(fifths: number): number {
  const idx = ((fifths % 12) + 12) % 12;
  return (FIFTHS_TO_PC[idx] ?? ((fifths * 7) % 12 + 12) % 12) % 12;
}

async function inflateRaw(compressed: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream !== 'function') {
    throw new Error('Compressed .mxl files are not supported in this runtime');
  }
  const ds = new DecompressionStream('deflate-raw');
  const stream = new Blob([compressed.slice().buffer]).stream().pipeThrough(ds);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Extracts the primary MusicXML document text from a compressed .mxl (ZIP) buffer. */
export async function extractMxlXml(buffer: ArrayBuffer): Promise<string> {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const entries = new Map<string, Uint8Array>();
  let off = 0;
  while (off + 30 <= bytes.length) {
    const sig = view.getUint32(off, true);
    if (sig !== 0x04034b50) break;
    const method = view.getUint16(off + 8, true);
    const compSize = view.getUint32(off + 18, true);
    const nameLen = view.getUint16(off + 26, true);
    const extraLen = view.getUint16(off + 28, true);
    const name = new TextDecoder().decode(bytes.subarray(off + 30, off + 30 + nameLen));
    const dataStart = off + 30 + nameLen + extraLen;
    const raw = bytes.subarray(dataStart, dataStart + compSize);
    off = dataStart + compSize;
    if (name.endsWith('/')) continue;
    const data = method === 0 ? raw : method === 8 ? await inflateRaw(raw) : null;
    if (data) entries.set(name, data);
  }
  const container = entries.get('META-INF/container.xml');
  if (container) {
    const doc = parseXml(new TextDecoder().decode(container));
    const rootfiles = child(doc, 'rootfiles');
    const rootfile = rootfiles ? child(rootfiles, 'rootfile') : undefined;
    const fullPath = rootfile?.attrs['full-path'];
    if (fullPath && entries.has(fullPath)) return new TextDecoder().decode(entries.get(fullPath)!);
  }
  for (const [name, data] of entries) {
    if (!name.startsWith('META-INF/') && /\.(musicxml|xml)$/i.test(name)) {
      return new TextDecoder().decode(data);
    }
  }
  throw new Error('Could not find a MusicXML score inside this .mxl archive');
}

export function isMusicXmlFilename(name: string): boolean {
  return /\.(musicxml|xml|mxl)$/i.test(name);
}

/** Parses MusicXML (`<score-partwise>`) text into ParsedMidi. Throws a readable Error on invalid/empty scores. */
export function parseMusicXml(xmlText: string): ParsedMidi {
  const doc = parseXml(xmlText);
  if (doc.tag !== 'score-partwise') {
    throw new Error('Not a readable MusicXML file (expected score-partwise)');
  }

  const title =
    childText(child(doc, 'work') ?? doc, 'work-title') ||
    childText(doc, 'movement-title') ||
    null;

  // Read part metadata (names & MIDI programs) from <part-list>.
  const metaById = new Map<string, { name: string; program: number; isDrums: boolean }>();
  const partList = child(doc, 'part-list');
  if (partList) {
    for (const sp of children(partList, 'score-part')) {
      const id = sp.attrs.id ?? '';
      const name = childText(sp, 'part-name') || `Part ${metaById.size + 1}`;
      const midiInst = child(sp, 'midi-instrument');
      const progRaw = midiInst ? Number(childText(midiInst, 'midi-program')) : 1;
      const chRaw = midiInst ? Number(childText(midiInst, 'midi-channel')) : 1;
      const isDrums = chRaw === 10 || /drum|percussion/i.test(name);
      const program = Number.isFinite(progRaw) && progRaw >= 1 && progRaw <= 128 ? progRaw - 1 : 0;
      metaById.set(id, { name, program, isDrums });
    }
  }

  let bpm = 120;
  let beatsPerBar = 4;
  let tonic: number | null = null;
  let foundTempo = false;
  let foundTime = false;
  let foundKey = false;

  const partElements = children(doc, 'part');
  const parts: SongPart[] = [];
  const notes: RawNote[][] = [];
  let totalNotes = 0;

  for (const partEl of partElements) {
    const id = partEl.attrs.id ?? '';
    const meta = metaById.get(id) ?? { name: `Part ${parts.length + 1}`, program: 0, isDrums: false };
    let divisions = 1;
    let cursorMs = 0;
    let prevStartMs = 0;
    const byStaff = new Map<number, RawNote[]>();
    const openTies = new Map<string, RawNote>();

    for (const measure of children(partEl, 'measure')) {
      const attrs = child(measure, 'attributes');
      if (attrs) {
        const div = Number(childText(attrs, 'divisions'));
        if (div > 0) divisions = div;
        const time = child(attrs, 'time');
        if (time && !foundTime) {
          const b = Number(childText(time, 'beats'));
          const bt = Number(childText(time, 'beat-type'));
          if (b > 0 && bt > 0) {
            beatsPerBar = (b * 4) / bt;
            foundTime = true;
          }
        }
        const key = child(attrs, 'key');
        if (key && !foundKey) {
          const fifths = Number(childText(key, 'fifths'));
          if (Number.isFinite(fifths)) {
            const mode = childText(key, 'mode').toLowerCase();
            tonic = mode === 'minor' ? (fifthsToTonic(fifths) + 9) % 12 : fifthsToTonic(fifths);
            foundKey = true;
          }
        }
      }
      const sound = child(measure, 'sound');
      if (sound?.attrs.tempo && !foundTempo) {
        const t = Number(sound.attrs.tempo);
        if (t > 0) {
          bpm = Math.round(t * 100) / 100;
          foundTempo = true;
        }
      }
      for (const dir of children(measure, 'direction')) {
        const s = child(dir, 'sound');
        if (s?.attrs.tempo && !foundTempo) {
          const t = Number(s.attrs.tempo);
          if (t > 0) {
            bpm = Math.round(t * 100) / 100;
            foundTempo = true;
          }
        }
      }

      const msPerDiv = (60000 / bpm) / divisions;
      for (const el of measure.children) {
        if (el.tag === 'backup') {
          const d = Number(childText(el, 'duration')) || 0;
          cursorMs = Math.max(0, cursorMs - d * msPerDiv);
          continue;
        }
        if (el.tag === 'forward') {
          const d = Number(childText(el, 'duration')) || 0;
          cursorMs += d * msPerDiv;
          continue;
        }
        if (el.tag !== 'note') continue;

        const isChord = !!child(el, 'chord');
        const isRest = !!child(el, 'rest');
        const durDiv = Number(childText(el, 'duration')) || 0;
        const durMs = Math.max(20, durDiv * msPerDiv);
        const startMs = isChord ? prevStartMs : cursorMs;
        if (!isChord) {
          prevStartMs = cursorMs;
          cursorMs += durDiv * msPerDiv;
        }
        if (isRest) continue;

        const pitchNode = child(el, 'pitch');
        if (!pitchNode) continue;
        const step = childText(pitchNode, 'step').toUpperCase();
        const oct = Number(childText(pitchNode, 'octave'));
        const alter = Number(childText(pitchNode, 'alter')) || 0;
        const pc = STEP_PC[step];
        if (pc === undefined || !Number.isFinite(oct)) continue;
        const midi = Math.max(0, Math.min(127, 12 * (oct + 1) + pc + alter));

        const staff = Number(childText(el, 'staff')) || 1;
        const notations = child(el, 'notations');
        const technical = notations ? child(notations, 'technical') : undefined;
        const fingRaw = technical ? Number(childText(technical, 'fingering')) : NaN;
        const finger = fingRaw >= 1 && fingRaw <= 5 ? Math.round(fingRaw) : null;

        const ties = children(el, 'tie').map((t) => t.attrs.type);
        const tieKey = `${staff}:${midi}`;
        if (ties.includes('stop') && openTies.has(tieKey)) {
          const prevNote = openTies.get(tieKey)!;
          prevNote.durMs += durMs;
          if (!ties.includes('start')) openTies.delete(tieKey);
          continue;
        }

        const list = byStaff.get(staff) ?? [];
        const rawNote: RawNote = { pitch: midi, startMs, durMs, velocity: staff === 2 ? 72 : 88, finger };
        list.push(rawNote);
        byStaff.set(staff, list);
        if (ties.includes('start')) openTies.set(tieKey, rawNote);
      }
    }

    const staves = [...byStaff.keys()].sort((a, b) => a - b);
    for (const st of staves) {
      const list = byStaff.get(st)!.sort((a, b) => a.startMs - b.startMs || a.pitch - b.pitch);
      if (!list.length) continue;
      totalNotes += list.length;
      const index = parts.length;
      const hand = staves.length >= 2 ? (st === 1 ? 'right' : st === 2 ? 'left' : 'background') : 'background';
      parts.push({
        index,
        name: staves.length >= 2 ? `${meta.name} (${st === 1 ? 'Right' : st === 2 ? 'Left' : `Staff ${st}`})` : meta.name,
        program: meta.program,
        defaultProgram: meta.program,
        isDrums: meta.isDrums,
        noteCount: list.length,
        hand,
        colour: null,
        sounded: true,
      });
      notes.push(list);
    }
  }

  if (!parts.length) throw new Error('No notes found in this MusicXML file');
  // Run automatic hand assignment when staves did not explicitly separate L/R.
  if (parts.every((p) => p.hand === 'background')) assignHands(parts, notes);

  let end = 0;
  for (const list of notes) for (const n of list) end = Math.max(end, n.startMs + n.durMs);
  return {
    title,
    bpm,
    beatsPerBar,
    durationMs: Math.ceil(end),
    parts,
    notes,
    noteCount: totalNotes,
    pedals: [],
    tonic: tonic ?? parseKeyTonic(undefined),
  };
}

/** Converts a ParsedMidi (from MusicXML) into a standard SMF binary so the stored `files` blob replays identically. */
export function parsedToMidiBytes(parsed: ParsedMidi): Uint8Array {
  const midi = new Midi();
  midi.header.setTempo(parsed.bpm);
  if (parsed.title) midi.name = parsed.title;
  parsed.parts.forEach((p, idx) => {
    const track = midi.addTrack();
    track.name = p.name ?? `Part ${idx + 1}`;
    track.instrument.number = p.program;
    if (p.isDrums) track.channel = 9;
    for (const n of parsed.notes[idx] ?? []) {
      track.addNote({
        midi: n.pitch,
        time: n.startMs / 1000,
        duration: n.durMs / 1000,
        velocity: n.velocity / 127,
      });
    }
  });
  return midi.toArray();
}

export async function parseMusicXmlBuffer(buffer: ArrayBuffer, fileName = ''): Promise<{ parsed: ParsedMidi; midiBytes: Uint8Array }> {
  const bytes = new Uint8Array(buffer);
  const isZip = fileName.toLowerCase().endsWith('.mxl') || (bytes[0] === 0x50 && bytes[1] === 0x4b);
  const xml = isZip ? await extractMxlXml(buffer) : new TextDecoder().decode(bytes);
  const parsed = parseMusicXml(xml);
  return { parsed, midiBytes: parsedToMidiBytes(parsed) };
}
