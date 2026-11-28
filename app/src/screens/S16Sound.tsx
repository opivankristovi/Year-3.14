import { useEffect, useState } from 'react';
import { CircleAlert, Play, Volume2 } from 'lucide-react';
import { core, gmSounds, type Settings, type SoundSet } from '../core';
import { Button, EmptyState, Skeleton, Slider, Toggle, useAnnounce, useToasts } from '../components';
import { GmConsentDialog, GmRemoveDialog, GmSoundsPanel, useGmStatus } from '../components/GmSoundsPanel';
import { SelectField } from '../components/SelectField';

const TEST_CHORD = [60, 64, 67, 72];

/** S16: sound set, master volume, room reverb, default metronome, and audio preview. */
export default function SoundScreen() {
  const toasts = useToasts();
  const announce = useAnnounce();
  const [status, setStatus] = useState<'loading' | 'error' | 'ready'>('loading');
  const [settings, setSettings] = useState<Settings | null>(null);
  const [soundSets, setSoundSets] = useState<SoundSet[]>([]);
  const [attempt, setAttempt] = useState(0);
  const [testing, setTesting] = useState(false);
  const gm = useGmStatus();
  // Why the download dialog is open: the player picked the General MIDI set, or pressed Download.
  const [asking, setAsking] = useState<null | 'select' | 'button'>(null);
  const [removing, setRemoving] = useState(false);

  useEffect(() => {
    let live = true;
    setStatus('loading');
    Promise.all([core.settings.get(), core.audio.soundSets()])
      .then(([s, sets]) => {
        if (!live) return;
        setSettings(s);
        setSoundSets(sets);
        setStatus('ready');
      })
      .catch(() => live && setStatus('error'));
    return () => {
      live = false;
    };
  }, [attempt]);

  const updateAudio = async (patch: Partial<Settings['audio']>, msg?: string) => {
    if (!settings) return;
    const nextAudio = { ...settings.audio, ...patch };
    setSettings({ ...settings, audio: nextAudio });
    try {
      const saved = await core.settings.set({ audio: nextAudio });
      setSettings(saved);
      if (msg) announce(msg);
    } catch {
      toasts.push({ kind: 'danger', title: 'Could not save sound settings' });
    }
  };

  const gmBytes = gm.kind === 'absent' || gm.kind === 'ready' ? gm.bytes : gm.kind === 'downloading' ? gm.total : 0;

  const startGmDownload = async (thenUse: boolean) => {
    const result = await gmSounds.download();
    if (result === 'ready') {
      if (thenUse) await updateAudio({ soundSetId: 'gm' }, 'General MIDI sounds downloaded and selected');
      else announce('General MIDI sounds downloaded');
    } else if (result === 'failed') {
      announce('General MIDI download failed. The built-in sounds are used.');
    }
  };

  const removeGm = async () => {
    setRemoving(false);
    // Without the files the set cannot play: go back to the built-in piano rather than leave a dead selection.
    if (settings?.audio.soundSetId === 'gm') await updateAudio({ soundSetId: 'salamander' });
    await gmSounds.remove();
    announce('General MIDI sounds removed');
  };

  const testSound = async () => {
    setTesting(true);
    try {
      await core.audio.resume();
      for (let i = 0; i < TEST_CHORD.length; i++) {
        const pitch = TEST_CHORD[i]!;
        core.audio.noteOn(pitch, 88, 0);
        await new Promise((r) => window.setTimeout(r, 140));
        core.audio.noteOff(pitch);
      }
    } finally {
      setTesting(false);
    }
  };

  if (status === 'loading') {
    return (
      <div className="mx-auto flex max-w-3xl flex-col gap-4 p-6" aria-busy="true">
        <p className="sr-only" role="status">
          Loading sound settings
        </p>
        <Skeleton variant="row" />
        <Skeleton variant="tile" />
      </div>
    );
  }
  if (status === 'error' || !settings) {
    return (
      <div className="flex min-h-full items-center justify-center p-6">
        <EmptyState
          icon={CircleAlert}
          title="Could not load sound settings"
          action={
            <Button variant="secondary" onPress={() => setAttempt((n) => n + 1)}>
              Try again
            </Button>
          }
        />
      </div>
    );
  }

  const audio = settings.audio;
  const selectedSet = soundSets.some((s) => s.id === audio.soundSetId) ? audio.soundSetId : (soundSets[0]?.id ?? 'salamander');

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-8 p-6">
      <header className="flex items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h2 className="flex items-center gap-2 text-lg font-semibold text-text">
            <Volume2 className="size-5 text-accent" aria-hidden="true" />
            Sound (S16)
          </h2>
          <p className="text-sm text-text-muted">Choose your piano sound, master volume, reverb, and click defaults.</p>
        </div>
        <Button variant="secondary" icon={Play} loading={testing} onPress={() => void testSound()}>
          Test sound
        </Button>
      </header>

      <section aria-labelledby="snd-voice" className="flex flex-col gap-4">
        <h3 id="snd-voice" className="text-base font-semibold text-text">
          Piano & instrument bank
        </h3>
        <SelectField
          className="sm:max-w-md"
          label="Sound set"
          value={selectedSet}
          options={soundSets.map((s) => ({
            id: s.id,
            label: s.id === 'gm' && gm.kind !== 'ready' ? `${s.name}: not downloaded` : s.name,
          }))}
          onChange={(id) => {
            // The General MIDI set is not inside the app: choosing it asks before it downloads anything.
            if (id === 'gm' && gm.kind !== 'ready') {
              if (gm.kind === 'absent') setAsking('select');
              else announce('General MIDI sounds are not available right now');
              return;
            }
            void updateAudio({ soundSetId: id }, `Sound set changed`);
          }}
        />
        <p className="text-xs text-text-muted">
          Salamander Grand Piano plays multi-velocity sampled acoustic piano for piano parts and built-in synth voices for other instruments. The
          General MIDI set (downloaded below) plays real instrument samples for the other parts.
        </p>
      </section>

      <section aria-labelledby="snd-gm" className="flex flex-col gap-3">
        <h3 id="snd-gm" className="text-base font-semibold text-text">
          General MIDI sounds
        </h3>
        <p className="text-xs text-text-muted">
          The grand piano is built in. General MIDI adds a full set of instruments (strings, brass, guitar, organ and more). It is a one-time
          download that stays on this device, is checked before it is used, and can be removed here.
        </p>
        <GmSoundsPanel status={gm} onDownload={() => setAsking('button')} onRemove={() => setRemoving(true)} />
      </section>

      <section aria-labelledby="snd-mix" className="flex flex-col gap-4">
        <h3 id="snd-mix" className="text-base font-semibold text-text">
          Levels & room
        </h3>
        <Slider
          label="Master volume"
          value={Math.round(audio.volume * 100)}
          minValue={0}
          maxValue={100}
          step={5}
          formatOptions={{ style: 'unit', unit: 'percent' }}
          onChange={(v) => void updateAudio({ volume: v / 100 })}
        />
        <Slider
          label="Reverb"
          value={Math.round(audio.reverb * 100)}
          minValue={0}
          maxValue={100}
          step={5}
          formatOptions={{ style: 'unit', unit: 'percent' }}
          onChange={(v) => void updateAudio({ reverb: v / 100 })}
        />
        <Toggle
          label="Start songs with metronome on"
          isSelected={audio.metronome}
          onChange={(metronome) => void updateAudio({ metronome }, metronome ? 'Metronome on by default' : 'Metronome off by default')}
        />
      </section>

      <GmConsentDialog
        isOpen={asking !== null}
        bytes={gmBytes}
        onNo={() => setAsking(null)}
        onYes={() => {
          const thenUse = asking === 'select';
          setAsking(null);
          void startGmDownload(thenUse);
        }}
      />
      <GmRemoveDialog isOpen={removing} bytes={gmBytes} onNo={() => setRemoving(false)} onYes={() => void removeGm()} />
    </div>
  );
}
