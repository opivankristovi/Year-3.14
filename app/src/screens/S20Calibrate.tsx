import { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, CircleAlert, Play, RotateCcw, Save, TriangleAlert, X } from 'lucide-react';
import { core, type CalibrationResult, type DeviceProfile } from '../core';
import { Button, Slider, useAnnounce, useToasts, icSm } from '../components';
import { CalibrationStage } from '../components/CalibrationStage';
import { navigate } from '../shell/hashRouter';

const BPM = 100;
const BEAT_MS = 60000 / BPM;
const COUNT_IN = 4;
const BEATS = 16;
const LEAD_MS = 600; // quiet lead before the first click, so the first click is never cut off
const MIN_TAPS = 8;
const HIGH_JITTER_MS = 30;
const LARGE_OFFSET_MS = 150;

type Phase = 'intro' | 'running' | 'result' | 'tooFew';

const isTapKey = (e: KeyboardEvent) =>
  !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && (e.key === ' ' || (e.key.length === 1 && /[a-z0-9;,./']/i.test(e.key)));

const signed = (ms: number) => `${ms > 0 ? '+' : ''}${ms} ms`;

/** S20: tap along with a steady beat to measure how late (or early) your keyboard input arrives. */
export default function CalibrateScreen() {
  const toasts = useToasts();
  const announce = useAnnounce();
  const [phase, setPhase] = useState<Phase>('intro');
  const [startMs, setStartMs] = useState<number | null>(null);
  const [tapCount, setTapCount] = useState(0);
  const [result, setResult] = useState<CalibrationResult | null>(null);
  const [nudge, setNudge] = useState(0);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [profile, setProfile] = useState<DeviceProfile | null>(null);

  const taps = useRef<number[]>([]);
  const beats = useRef<number[]>([]);
  const run = useRef({ active: false, timers: [] as number[] });

  useEffect(() => {
    let live = true;
    void core.devices.profile().then((p) => live && setProfile(p));
    return () => {
      live = false;
    };
  }, []);

  const stop = useCallback(() => {
    run.current.active = false;
    run.current.timers.forEach((t) => window.clearInterval(t));
    run.current.timers = [];
  }, []);
  useEffect(() => stop, [stop]);

  const record = useCallback((t: number) => {
    if (!run.current.active) return;
    taps.current.push(t);
    setTapCount(taps.current.length);
  }, []);

  const cancel = useCallback(() => {
    stop();
    setStartMs(null);
    setPhase('intro');
  }, [stop]);

  // Taps: the selected MIDI keyboard (event time), the computer keyboard, or a click on the circle.
  useEffect(() => {
    if (phase !== 'running') return;
    const offMidi = core.devices.onInput((e) => e.down && record(e.t));
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) {
        e.preventDefault();
        cancel();
        return;
      }
      if (e.key === ' ' && e.target instanceof Element && e.target.closest('button, a, input, textarea, select, [role="button"], [role="slider"]')) {
        return;
      }
      if (!isTapKey(e)) return;
      e.preventDefault();
      record(e.timeStamp);
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      offMidi();
      window.removeEventListener('keydown', onKey, true);
    };
  }, [phase, record, cancel]);

  const finish = useCallback(() => {
    stop();
    // Beats are when clicks were scheduled; the player hears them one output latency later.
    const heard = core.audio.outputLatencyMs();
    const r = core.devices.calibrate(taps.current, beats.current.map((b) => b + heard));
    setResult(r);
    setNudge(0);
    setSaved(false);
    if (r.taps < MIN_TAPS) {
      setPhase('tooFew');
      announce(`Only ${r.taps} of ${BEATS} taps were heard. Try again.`, 'assertive');
    } else {
      setPhase('result');
      announce(`Done. Offset ${r.offsetMs} milliseconds, jitter ${r.jitterMs} milliseconds.`);
    }
  }, [stop, announce]);

  const start = async () => {
    await core.audio.resume();
    stop();
    taps.current = [];
    const t0 = performance.now() + LEAD_MS;
    // The clicks are scheduled just ahead of time, so Cancel and leaving the screen really stop them.
    const total = COUNT_IN + BEATS;
    beats.current = Array.from({ length: BEATS }, (_, k) => t0 + (COUNT_IN + k) * BEAT_MS);
    let next = 0;
    const pump = () => {
      const horizon = performance.now() + 400;
      while (next < total && t0 + next * BEAT_MS < horizon) {
        core.audio.click(next % 4 === 0, t0 + next * BEAT_MS);
        next++;
      }
    };
    run.current.active = true;
    pump();
    run.current.timers.push(window.setInterval(pump, 100));
    run.current.timers.push(window.setTimeout(finish, t0 + total * BEAT_MS + 500 - performance.now()));
    setTapCount(0);
    setStartMs(t0);
    setPhase('running');
    announce('Four count-in clicks, then tap along on every beat.');
  };

  const verdict = (() => {
    if (!result) return null;
    if (result.jitterMs > HIGH_JITTER_MS) return 'jitter' as const;
    if (Math.abs(result.offsetMs) > LARGE_OFFSET_MS) return 'large' as const;
    return 'good' as const;
  })();

  const finalOffset = result ? Math.round(result.offsetMs + nudge) : 0;

  const save = async () => {
    setSaving(true);
    try {
      await core.devices.saveProfile({ latencyOffsetMs: finalOffset, calibratedAt: Date.now() });
      setSaved(true);
      toasts.push({ kind: 'success', title: 'Calibration saved', body: `Latency offset ${signed(finalOffset)}` });
    } catch {
      toasts.push({ kind: 'danger', title: 'Could not save the calibration' });
    } finally {
      setSaving(false);
    }
  };

  const retry = () => {
    stop();
    setStartMs(null);
    setResult(null);
    setPhase('intro');
  };

  const hint = profile?.inputName
    ? `Tap any key on ${profile.inputName}, or press Space or a letter key.`
    : 'Press Space or any letter key, click the circle, or tap any key on a connected keyboard.';

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-6 p-6">
      <div className="flex flex-col gap-2">
        <h2 className="text-xl font-semibold text-text">Calibrate your timing</h2>
        <p className="text-sm text-text-muted">
          Every keyboard, cable and sound card adds a small delay. Year-3.14 plays 4 count-in clicks and then 16 beats at {BPM} BPM. Tap along
          on each beat to measure your exact offset so hit judgments stay fair.
        </p>
      </div>

      <div className="flex flex-col items-center gap-4 rounded-lg border border-border bg-surface p-6">
        <CalibrationStage
          startMs={phase === 'running' || phase === 'result' || phase === 'tooFew' ? startMs : null}
          beatMs={BEAT_MS}
          countIn={COUNT_IN}
          beats={BEATS}
          onTap={phase === 'running' ? record : undefined}
          idleLabel={phase === 'intro' ? 'Ready' : 'Done'}
          finished={phase === 'result' || phase === 'tooFew'}
        />

        {phase === 'intro' ? (
          <>
            <p className="text-center text-sm text-text">{hint}</p>
            <Button size="lg" icon={Play} onPress={() => void start()}>
              Start
            </Button>
          </>
        ) : null}

        {phase === 'running' ? (
          <>
            <p role="status" className="text-center text-base text-text">
              Tap along on every beat
            </p>
            <p className="text-sm tabular-nums text-text-muted" aria-live="off">
              {tapCount} {tapCount === 1 ? 'tap' : 'taps'} so far
            </p>
            <p className="text-center text-xs text-text-muted">{hint}</p>
            <Button variant="ghost" icon={X} onPress={cancel}>
              Cancel
            </Button>
          </>
        ) : null}

        {phase === 'tooFew' && result ? (
          <>
            <p role="alert" className="flex items-start gap-2 rounded-md border border-warning p-3 text-sm text-warning">
              <TriangleAlert {...icSm} className="mt-0.5 shrink-0" />
              Only {result.taps} of {BEATS} taps landed near a beat. Try again and tap on each click.
            </p>
            <Button icon={RotateCcw} onPress={retry}>
              Try again
            </Button>
          </>
        ) : null}

        {phase === 'result' && result ? (
          <>
            <dl className="grid w-full grid-cols-3 gap-3 text-center">
              <div className="rounded-md bg-surface-raised p-3">
                <dt className="text-xs text-text-muted">Offset</dt>
                <dd className="text-lg tabular-nums text-text">{signed(result.offsetMs)}</dd>
              </div>
              <div className="rounded-md bg-surface-raised p-3">
                <dt className="text-xs text-text-muted">Jitter</dt>
                <dd className="text-lg tabular-nums text-text">{result.jitterMs} ms</dd>
              </div>
              <div className="rounded-md bg-surface-raised p-3">
                <dt className="text-xs text-text-muted">Taps used</dt>
                <dd className="text-lg tabular-nums text-text">{result.taps}</dd>
              </div>
            </dl>

            {verdict === 'good' ? (
              <p role="status" className="flex items-start gap-2 text-sm text-success">
                <CheckCircle2 {...icSm} className="mt-0.5 shrink-0" />
                Good result. Your taps were steady.
              </p>
            ) : verdict === 'jitter' ? (
              <p role="status" className="flex items-start gap-2 rounded-md border border-warning p-3 text-sm text-warning">
                <TriangleAlert {...icSm} className="mt-0.5 shrink-0" />
                High jitter. Wireless keyboards add delay, try USB. You can also retry, tapping a little more evenly.
              </p>
            ) : (
              <p role="status" className="flex items-start gap-2 rounded-md border border-warning p-3 text-sm text-warning">
                <CircleAlert {...icSm} className="mt-0.5 shrink-0" />
                That offset is unusually large. Check that you tapped on the clicks, or retry.
              </p>
            )}

            <Slider
              label="Fine-tune"
              value={nudge}
              onChange={setNudge}
              minValue={-200}
              maxValue={200}
              step={1}
              isDisabled={saved}
              formatOptions={{ style: 'unit', unit: 'millisecond', unitDisplay: 'long', signDisplay: 'exceptZero' }}
            />
            <p className="text-sm text-text-muted">
              Latency offset to save: <span className="tabular-nums text-text">{signed(finalOffset)}</span>
            </p>

            <div className="flex flex-wrap items-center justify-center gap-2">
              {saved ? (
                <>
                  <p role="status" className="flex items-center gap-2 text-sm text-success">
                    <CheckCircle2 {...icSm} /> Saved
                  </p>
                  <Button variant="secondary" onPress={() => navigate('/settings/devices')}>
                    Back to devices
                  </Button>
                </>
              ) : (
                <Button icon={Save} loading={saving} onPress={() => void save()}>
                  Save
                </Button>
              )}
              <Button variant="ghost" icon={RotateCcw} onPress={retry}>
                Retry
              </Button>
            </div>
          </>
        ) : null}
      </div>

      {profile && phase === 'intro' ? (
        <p className="text-xs text-text-muted">
          Current latency offset: {signed(profile.latencyOffsetMs)}
          {profile.calibratedAt ? '' : ' (not calibrated yet)'}
        </p>
      ) : null}
    </div>
  );
}
