import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Mic, Piano } from 'lucide-react';
import { core, type DeviceProfile } from '../core';
import { Button, Keyboard, Toggle, type KeyMark } from '../components';
import { InstrumentPicker } from '../components/InstrumentPicker';
import { SelectField } from '../components/SelectField';
import { computerKeyLabels, useComputerKeys } from '../components/computerKeys';
import { KEY_SIGNATURES, detectChord } from '../play/chords';
import { isRestricted, keyboardOf } from '../play/fit';
import { navigate } from '../shell/hashRouter';

const PC_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

/** S12: Free Play with GM instrument picker, key-signature scale guide, live chord detector, sustain pedal, and Recorder entry. */
export default function FreePlayScreen() {
  const [program, setProgram] = useState(0);
  const [keyId, setKeyId] = useState(KEY_SIGNATURES[0]!.id);
  const [pedal, setPedal] = useState(false);
  const [span, setSpan] = useState<'compact' | 'device' | 'full'>('compact');
  const [profile, setProfile] = useState<DeviceProfile | null>(null);
  const [pressedPitches, setPressedPitches] = useState<number[]>([]);
  const programRef = useRef(program);
  programRef.current = program;

  useEffect(() => {
    let live = true;
    void core.devices.profile().then((p) => live && setProfile(p));
    return () => {
      live = false;
    };
  }, []);

  const press = useCallback((pitch: number, down: boolean) => {
    setPressedPitches((cur) => {
      if (down) return cur.includes(pitch) ? cur : [...cur, pitch];
      return cur.filter((p) => p !== pitch);
    });
    if (down) {
      void core.audio.resume().then(() => core.audio.noteOn(pitch, 92, programRef.current));
    } else {
      core.audio.noteOff(pitch);
    }
  }, []);

  useEffect(() => {
    const offIn = core.devices.onInput((e) => press(e.pitch, e.down));
    const offPed = core.devices.onPedal?.((e) => {
      setPedal(e.down);
      core.audio.setPedal?.(e.down);
    });
    return () => {
      offIn();
      offPed?.();
      core.audio.setPedal?.(false);
    };
  }, [press]);

  useComputerKeys(press);

  const keyDef = useMemo(() => KEY_SIGNATURES.find((k) => k.id === keyId) ?? KEY_SIGNATURES[0]!, [keyId]);
  const chord = useMemo(() => detectChord(pressedPitches, keyDef), [pressedPitches, keyDef]);

  const hasDeviceRange = !!profile && isRestricted(keyboardOf(profile));
  const range = useMemo(() => {
    if (span === 'full') return { from: 21, to: 108 };
    if (span === 'device' && profile) return { from: profile.lowKey, to: profile.highKey };
    return { from: 48, to: 72 };
  }, [span, profile]);

  const keyStates = useMemo(() => {
    const out: Record<number, KeyMark> = {};
    const scaleSet = new Set(keyDef.scalePcs);
    for (let m = range.from; m <= range.to; m++) {
      if (scaleSet.has(m % 12)) out[m] = { state: 'target', hand: 'right' };
    }
    for (const p of pressedPitches) out[p] = { state: 'pressed', hand: 'right' };
    return out;
  }, [keyDef.scalePcs, pressedPitches, range.from, range.to]);

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6 p-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h2 className="flex items-center gap-2 text-lg font-semibold text-text">
            <Piano className="size-5 text-accent" aria-hidden="true" />
            Free play (S12)
          </h2>
          <p className="text-sm text-text-muted">Play freely with any General MIDI voice, inspect chords in key, or open the multi-track recorder.</p>
        </div>
        <Button icon={Mic} onPress={() => navigate('/free-play/record')}>
          Open recorder
        </Button>
      </header>

      <div className="grid gap-4 md:grid-cols-3">
        <div className="rounded-lg border border-border bg-surface p-4">
          <InstrumentPicker label="Instrument" value={program} onChange={setProgram} />
        </div>
        <div className="rounded-lg border border-border bg-surface p-4">
          <SelectField
            label="Key signature"
            value={keyId}
            options={KEY_SIGNATURES.map((k) => ({ id: k.id, label: k.label }))}
            onChange={setKeyId}
          />
          <p className="mt-2 text-xs text-text-muted">
            Scale: {keyDef.scalePcs.map((pc) => PC_NAMES[pc]).join(' · ')}
          </p>
        </div>
        <div className="flex flex-col justify-between gap-2 rounded-lg border border-border bg-surface p-4">
          <SelectField
            label="Keyboard span"
            value={span}
            options={[
              { id: 'compact', label: '2 octaves (C3–C5)' },
              ...(hasDeviceRange ? [{ id: 'device', label: `My keyboard (${profile!.highKey - profile!.lowKey + 1} keys)` }] : []),
              { id: 'full', label: 'Full 88 keys' },
            ]}
            onChange={(v) => setSpan(v as 'compact' | 'device' | 'full')}
          />
          <Toggle
            label="Sustain pedal"
            isSelected={pedal}
            onChange={(down) => {
              setPedal(down);
              core.audio.setPedal?.(down);
            }}
          />
        </div>
      </div>

      <section aria-label="Chord info" className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-border bg-surface p-4">
        <div className="flex flex-col gap-0.5">
          <span className="text-xs uppercase tracking-wide text-text-muted">Detected chord</span>
          <p data-testid="freeplay-chord" className="text-xl font-semibold text-text">
            {chord.chordName ?? 'Play keys to detect a chord'}
          </p>
        </div>
        <div className="flex items-center gap-6">
          <div className="flex flex-col items-end">
            <span className="text-xs text-text-muted">In {keyDef.label}</span>
            <span className="text-lg font-semibold text-accent tabular-nums">{chord.roman ?? '—'}</span>
          </div>
          <div className="flex flex-col items-end">
            <span className="text-xs text-text-muted">Held notes</span>
            <span className="text-sm text-text tabular-nums">{chord.notes.length ? chord.notes.join(' ') : 'None'}</span>
          </div>
        </div>
      </section>

      <div className="overflow-hidden rounded-lg border border-border bg-highway-bg">
        <Keyboard
          from={range.from}
          to={range.to}
          height={180}
          labels="note"
          states={keyStates}
          computerKeys={computerKeyLabels}
          onNote={press}
        />
      </div>
    </div>
  );
}
