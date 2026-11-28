import { useCallback, useEffect, useRef, useState } from 'react';
import { CircleAlert, Keyboard as KeyboardIcon, Timer, TriangleAlert } from 'lucide-react';
import { core, type DeviceProfile, type MidiPort } from '../core';
import { Button, DeviceList, EmptyState, Keyboard, Skeleton, noteName, useAnnounce, useToasts, cn, icSm } from '../components';
import type { Device, KeyMark } from '../components';
import { computerKeyLabels, useComputerKeys } from '../components/computerKeys';
import { SelectField } from '../components/SelectField';
import { navigate } from '../shell/hashRouter';

const PRESETS = [
  { keys: 88, low: 21, high: 108 },
  { keys: 76, low: 28, high: 103 },
  { keys: 61, low: 36, high: 96 },
  { keys: 49, low: 36, high: 84 },
];
const MIN_SPAN = 12; // at least an octave
const NONE = '__none__';

const pitchOptions = (from: number, to: number) => {
  const out = [];
  for (let m = from; m <= to; m++) out.push({ id: String(m), label: `${noteName(m)} (${m})` });
  return out;
};

const when = (t: number) => new Date(t).toLocaleString('en', { dateStyle: 'medium', timeStyle: 'short' });

/** S14: pick the MIDI input and output, the keyboard size and key lights, check latency, and try the keys. */
export default function DevicesScreen() {
  const toasts = useToasts();
  const announce = useAnnounce();
  const [status, setStatus] = useState<'loading' | 'error' | 'ready'>('loading');
  const [profile, setProfile] = useState<DeviceProfile | null>(null);
  const [ports, setPorts] = useState<MidiPort[]>([]);
  const [active, setActive] = useState(false);
  const [pressed, setPressed] = useState<Record<number, KeyMark>>({});
  const [attempt, setAttempt] = useState(0);
  const midi = core.devices.midiAvailable();

  const profileRef = useRef<DeviceProfile | null>(null);
  profileRef.current = profile;

  useEffect(() => {
    let live = true;
    setStatus('loading');
    core.devices
      .profile()
      .then((p) => {
        if (!live) return;
        setProfile(p);
        setStatus('ready');
      })
      .catch(() => live && setStatus('error'));
    return () => {
      live = false;
    };
  }, [attempt]);

  // Hot-plug: the port list follows the browser. A selected keyboard that disappears gets a toast.
  const lastConnected = useRef<Set<string> | null>(null);
  useEffect(() => {
    const off = core.devices.subscribe((next) => {
      setPorts(next);
      const now = new Set(next.filter((p) => p.kind === 'input' && p.connected).map((p) => p.name));
      const before = lastConnected.current;
      const sel = profileRef.current?.inputName;
      if (before && sel) {
        if (before.has(sel) && !now.has(sel)) toasts.push({ kind: 'warning', title: `${sel} was unplugged`, body: 'Reconnect it, or play with your computer keys.' });
        else if (!before.has(sel) && now.has(sel)) toasts.push({ kind: 'success', title: `${sel} is connected again` });
      }
      lastConnected.current = now;
    });
    return off;
    // toasts.push is stable enough for this subscription; resubscribing would reset the hot-plug baseline.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pulse = useRef<number | undefined>(undefined);
  const press = useCallback((pitch: number, down: boolean) => {
    setPressed((cur) => {
      const next = { ...cur };
      if (down) next[pitch] = { state: 'pressed' };
      else delete next[pitch];
      return next;
    });
    if (down) {
      void core.audio.resume().then(() => core.audio.noteOn(pitch, 90));
    } else core.audio.noteOff(pitch);
  }, []);

  useEffect(() => {
    const off = core.devices.onInput((e) => {
      press(e.pitch, e.down);
      if (e.down) {
        setActive(true);
        window.clearTimeout(pulse.current);
        pulse.current = window.setTimeout(() => setActive(false), 300);
      }
    });
    return () => {
      off();
      window.clearTimeout(pulse.current);
    };
  }, [press]);

  useComputerKeys(press);

  const save = async (patch: Partial<DeviceProfile>, say?: string) => {
    try {
      const next = await core.devices.saveProfile(patch);
      setProfile(next);
      if (say) announce(say);
    } catch {
      toasts.push({ kind: 'danger', title: 'Could not save the device settings' });
    }
  };

  if (status === 'loading') {
    return (
      <div className="mx-auto flex max-w-3xl flex-col gap-4 p-6" aria-busy="true">
        <p className="sr-only" role="status">
          Loading device settings
        </p>
        <Skeleton variant="row" />
        <Skeleton variant="tile" />
        <Skeleton variant="tile" />
      </div>
    );
  }
  if (status === 'error' || !profile) {
    return (
      <div className="flex min-h-full items-center justify-center p-6">
        <EmptyState
          icon={CircleAlert}
          title="Could not load device settings"
          action={
            <Button variant="secondary" onPress={() => setAttempt((n) => n + 1)}>
              Try again
            </Button>
          }
        />
      </div>
    );
  }

  const inputs = ports.filter((p) => p.kind === 'input');
  const outputs = ports.filter((p) => p.kind === 'output');
  const selIn = profile.inputName;
  const selOut = profile.outputName;
  const inMissing = !!selIn && !inputs.some((p) => p.name === selIn && p.connected);
  const outMissing = !!selOut && !outputs.some((p) => p.name === selOut && p.connected);

  const devices: Device[] = ports.map((p) => ({
    id: `${p.kind}:${p.id}`,
    name: p.name,
    direction: p.kind,
    disconnected: !p.connected,
    active: p.kind === 'input' && p.connected && p.name === selIn && active,
  }));
  for (const [name, dir, missing] of [
    [selIn, 'input', inMissing],
    [selOut, 'output', outMissing],
  ] as const) {
    if (name && missing && !ports.some((p) => p.name === name && p.kind === dir)) {
      devices.push({ id: `gone:${dir}:${name}`, name, direction: dir, disconnected: true });
    }
  }

  const inputOptions = [
    { id: NONE, label: 'Computer keyboard and mouse only' },
    ...inputs.filter((p) => p.connected).map((p) => ({ id: p.name, label: p.name })),
    ...(inMissing && selIn ? [{ id: selIn, label: `${selIn} (not connected)` }] : []),
  ];
  const outputOptions = [
    { id: NONE, label: 'Built-in sound' },
    ...outputs.filter((p) => p.connected).map((p) => ({ id: p.name, label: p.name })),
    ...(outMissing && selOut ? [{ id: selOut, label: `${selOut} (not connected)` }] : []),
  ];

  const { lowKey, highKey } = profile;
  const preset = PRESETS.find((p) => p.low === lowKey && p.high === highKey);
  const lightsNeedOutput = !selOut;

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-8 p-6">
      {!midi ? (
        <div role="note" className="flex items-start gap-3 rounded-lg border border-warning p-4 text-sm text-text">
          <TriangleAlert {...icSm} className="mt-0.5 shrink-0 text-warning" />
          <p>
            <span className="font-semibold">This browser cannot talk to MIDI devices.</span> You can still play: use the home row of your
            computer keyboard (A, S, D, F and so on, with W, E, T, Y, U above for the black keys) or click the keys below. To plug in a MIDI
            keyboard, open Year-3.14 in a Web MIDI browser like Chrome or Edge, or use the desktop app.
          </p>
        </div>
      ) : null}

      <section aria-labelledby="dev-list" className="flex flex-col gap-3">
        <h2 id="dev-list" className="text-lg font-semibold text-text">
          Connected devices
        </h2>
        {midi ? (
          <>
            <DeviceList devices={devices} />
            <div className="grid gap-4 sm:grid-cols-2">
              <SelectField
                label="Play with (input)"
                value={selIn ?? NONE}
                options={inputOptions}
                onChange={(id) => void save({ inputName: id === NONE ? null : id }, id === NONE ? 'Using the computer keyboard only' : `Input set to ${id}`)}
              />
              <SelectField
                label="Sound goes to (output)"
                value={selOut ?? NONE}
                options={outputOptions}
                onChange={(id) =>
                  void save(
                    id === NONE ? { outputName: null, keyLights: 'off' } : { outputName: id },
                    id === NONE ? 'Output set to the built-in sound' : `Output set to ${id}`,
                  )
                }
              />
            </div>
            {inMissing ? (
              <p role="status" className="flex items-center gap-2 text-sm text-warning">
                <TriangleAlert {...icSm} /> {selIn} is not connected. Plug it in, or choose another input.
              </p>
            ) : null}
          </>
        ) : (
          <EmptyState
            icon={KeyboardIcon}
            title="Play with your computer keys"
            description="Web MIDI is not available here, so there are no devices to list."
          />
        )}
      </section>

      <section aria-labelledby="dev-keys" className="flex flex-col gap-3">
        <h2 id="dev-keys" className="text-lg font-semibold text-text">
          Keyboard size
        </h2>
        <div role="group" aria-label="Keyboard size presets" className="flex flex-wrap gap-2">
          {PRESETS.map((p) => (
            <Button
              key={p.keys}
              size="sm"
              variant={preset?.keys === p.keys ? 'primary' : 'secondary'}
              aria-pressed={preset?.keys === p.keys}
              onPress={() => void save({ lowKey: p.low, highKey: p.high }, `${p.keys} keys`)}
            >
              {p.keys} keys
            </Button>
          ))}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField
            label="Lowest key"
            value={String(lowKey)}
            options={pitchOptions(0, highKey - MIN_SPAN)}
            onChange={(id) => void save({ lowKey: Number(id) })}
          />
          <SelectField
            label="Highest key"
            value={String(highKey)}
            options={pitchOptions(lowKey + MIN_SPAN, 127)}
            onChange={(id) => void save({ highKey: Number(id) })}
          />
        </div>
        <SelectField
          className="sm:max-w-sm"
          label="Key lights"
          value={profile.keyLights}
          isDisabled={lightsNeedOutput}
          options={[
            { id: 'off', label: 'Off' },
            { id: 'note_out', label: 'Send notes to keyboard' },
          ]}
          onChange={(id) => void save({ keyLights: id === 'note_out' ? 'note_out' : 'off' })}
        />
        {lightsNeedOutput ? <p className="text-xs text-text-muted">Choose your keyboard as the output to use key lights.</p> : null}
      </section>

      <section aria-labelledby="dev-lat" className="flex flex-col gap-3">
        <h2 id="dev-lat" className="text-lg font-semibold text-text">
          Timing
        </h2>
        <div className="flex flex-wrap items-center gap-4 rounded-lg border border-border bg-surface p-4">
          <dl className="min-w-0 flex-1 basis-48">
            <dt className="text-xs text-text-muted">Latency offset</dt>
            <dd className="text-lg tabular-nums text-text">{profile.latencyOffsetMs} ms</dd>
            <dd className="text-xs text-text-muted">
              {profile.calibratedAt ? `Calibrated ${when(profile.calibratedAt)}` : 'Not calibrated yet'}
            </dd>
          </dl>
          <Button variant="secondary" icon={Timer} onPress={() => navigate('/calibrate')}>
            Calibrate
          </Button>
        </div>
      </section>

      <section aria-labelledby="dev-test" className="flex flex-col gap-3">
        <h2 id="dev-test" className="text-lg font-semibold text-text">
          Test your keys
        </h2>
        <p className="text-sm text-text-muted">
          {selIn ? `Play a few keys on ${selIn}` : 'Play a few keys'}; they light up here. Computer keys and the mouse work too.
          {midi && !selIn ? ' Pick an input above to hear your piano.' : ''}
        </p>
        <div className={cn('overflow-hidden rounded-lg border border-border')}>
          <Keyboard from={lowKey} to={highKey} height={110} states={pressed} onNote={press} computerKeys={computerKeyLabels} />
        </div>
      </section>
    </div>
  );
}
