import { useEffect, useState } from 'react';
import { CircleAlert, RotateCcw, SlidersHorizontal, Sparkles } from 'lucide-react';
import { core, type Settings, type UILanguage } from '../core';
import { LANGUAGE_OPTIONS, tr } from '../core/i18n';
import { Button, EmptyState, Skeleton, useAnnounce, useToasts } from '../components';
import { SelectField } from '../components/SelectField';
import { defaultSettings } from '../core/web/settings';
import { LegalLinks } from './LegalPage';

const SCALE_OPTIONS: { id: string; value: 90 | 100 | 125 | 150; label: string }[] = [
  { id: '90', value: 90, label: '90% (compact)' },
  { id: '100', value: 100, label: '100% (default)' },
  { id: '125', value: 125, label: '125% (large)' },
  { id: '150', value: 150, label: '150% (extra large)' },
];

const SHORTCUT_LABELS: { key: string; label: string; hint: string }[] = [
  { key: 'pause', label: 'Pause / resume', hint: 'Play screen' },
  { key: 'back', label: 'Back / pause menu', hint: 'Every screen' },
  { key: 'help', label: 'Shortcuts help', hint: 'Play screen' },
  { key: 'restart', label: 'Restart song', hint: 'Pause menu' },
  { key: 'speedUp', label: 'Speed +5%', hint: 'Play screen' },
  { key: 'speedDown', label: 'Speed -5%', hint: 'Play screen' },
];

/** S17: display (hit-effect style, zoom, labels, UI scale), and rebindable shortcuts. */
export default function GeneralScreen() {
  const toasts = useToasts();
  const announce = useAnnounce();
  const [status, setStatus] = useState<'loading' | 'error' | 'ready'>('loading');
  const [settings, setSettings] = useState<Settings | null>(null);
  const [capturing, setCapturing] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    setStatus('loading');
    core.settings
      .get()
      .then((s) => {
        if (!live) return;
        setSettings(s);
        setStatus('ready');
      })
      .catch(() => live && setStatus('error'));
    return () => {
      live = false;
    };
  }, [attempt]);

  const patchSettings = async (patch: Partial<Settings>, msg?: string) => {
    if (!settings) return;
    const optimistic: Settings = {
      ...settings,
      ...patch,
      display: { ...settings.display, ...patch.display },
      labels: { ...settings.labels, ...patch.labels },
      shortcuts: patch.shortcuts ?? settings.shortcuts,
    };
    setSettings(optimistic);
    try {
      const saved = await core.settings.set(patch);
      setSettings(saved);
      if (msg) announce(msg);
    } catch {
      toasts.push({ kind: 'danger', title: 'Could not save settings' });
    }
  };

  useEffect(() => {
    if (!capturing) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const key = e.key === ' ' ? 'Space' : e.key.length === 1 ? e.key.toUpperCase() : e.key;
      if (key === 'Tab') {
        setCapturing(null);
        return;
      }
      const next = { ...(settings?.shortcuts ?? defaultSettings.shortcuts), [capturing]: key };
      setCapturing(null);
      void patchSettings({ shortcuts: next }, `Shortcut updated to ${key}`);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [capturing, settings]);

  if (status === 'loading') {
    return (
      <div className="mx-auto flex max-w-3xl flex-col gap-4 p-6" aria-busy="true">
        <p className="sr-only" role="status">
          Loading general settings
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
          title="Could not load general settings"
          action={
            <Button variant="secondary" onPress={() => setAttempt((n) => n + 1)}>
              Try again
            </Button>
          }
        />
      </div>
    );
  }

  const hitEffect = settings.display.hitEffect ?? 'sparks';

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-8 p-6">
      <header className="flex flex-col gap-1">
        <h2 className="flex items-center gap-2 text-lg font-semibold text-text">
          <SlidersHorizontal className="size-5 text-accent" aria-hidden="true" />
          General settings (S17)
        </h2>
        <p className="text-sm text-text-muted">{tr(settings.language, 'generalHint')}</p>
      </header>

      <section aria-labelledby="gen-display" className="flex flex-col gap-4">
        <h3 id="gen-display" className="text-base font-semibold text-text">
          Display & highway
        </h3>
        <div className="flex flex-col gap-2">
          <span className="text-sm font-medium text-text">Hit-effect style</span>
          <div role="group" aria-label="Hit-effect style" className="flex flex-wrap gap-2">
            {(
              [
                { id: 'sparks', label: 'Sparks', desc: 'Particle bursts on Perfect, Great, and Good hits.' },
                { id: 'minimal', label: 'Minimal', desc: 'Clean flash only without particles.' },
              ] as const
            ).map((opt) => (
              <Button
                key={opt.id}
                size="sm"
                icon={opt.id === 'sparks' ? Sparkles : undefined}
                variant={hitEffect === opt.id ? 'primary' : 'secondary'}
                aria-pressed={hitEffect === opt.id}
                onPress={() => void patchSettings({ display: { ...settings.display, hitEffect: opt.id } }, `Hit effects set to ${opt.label}`)}
              >
                {opt.label}
              </Button>
            ))}
          </div>
          <p className="text-xs text-text-muted">
            {hitEffect === 'sparks' ? 'Particle bursts fire along the hit line when notes land.' : 'Minimal mode keeps only the note flash.'}
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField
            label="Default highway zoom"
            value={settings.display.zoom}
            options={[
              { id: 'song', label: 'Song notes (widest keys)' },
              { id: 'device', label: 'My keyboard (S14 range)' },
              { id: 'full', label: 'Full 88 keys' },
            ]}
            onChange={(id) =>
              void patchSettings({ display: { ...settings.display, zoom: id as Settings['display']['zoom'] } }, 'Default zoom updated')
            }
          />
          <SelectField
            label="UI scale"
            value={String(settings.display.uiScale)}
            options={SCALE_OPTIONS.map((o) => ({ id: o.id, label: o.label }))}
            onChange={(id) => {
              const found = SCALE_OPTIONS.find((o) => o.id === id);
              if (found) void patchSettings({ display: { ...settings.display, uiScale: found.value } }, `UI scale ${found.value}%`);
            }}
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField
            label="Default key labels"
            value={settings.labels.keyLabels}
            options={[
              { id: 'none', label: 'None (fingers on notes)' },
              { id: 'note', label: 'Note names (C4, D#4…)' },
              { id: 'solfege_fixed', label: 'Fixed-Do solfège (Do, Re, Mi…)' },
              { id: 'solfege_movable', label: 'Movable-Do solfège' },
              { id: 'scale', label: 'Scale numbers (1–7)' },
              { id: 'octave_c', label: 'Octave C markers (C1–C8)' },
              { id: 'computer_keys', label: 'Computer keys (A, W, S…)' },
            ]}
            onChange={(id) => {
              const keyLabels = id as Settings['labels']['keyLabels'];
              const noteLabels = keyLabels === 'note' ? 'note' : 'finger';
              void patchSettings({ labels: { ...settings.labels, keyLabels, noteLabels } }, 'Default labels updated');
            }}
          />
          <SelectField
            label="Language"
            value={settings.language}
            options={LANGUAGE_OPTIONS.map((l) => ({ id: l.id, label: `${l.native} (${l.label})` }))}
            onChange={(id) => void patchSettings({ language: id as UILanguage }, `Language changed`)}
          />
        </div>
      </section>

      <section aria-labelledby="gen-keys" className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <h3 id="gen-keys" className="text-base font-semibold text-text">
            Keyboard shortcuts
          </h3>
          <Button
            size="sm"
            variant="ghost"
            icon={RotateCcw}
            onPress={() => void patchSettings({ shortcuts: { ...defaultSettings.shortcuts } }, 'Shortcuts reset to defaults')}
          >
            Reset defaults
          </Button>
        </div>
        <ul className="divide-y divide-border rounded-lg border border-border bg-surface">
          {SHORTCUT_LABELS.map((item) => {
            const bound = settings.shortcuts[item.key] ?? defaultSettings.shortcuts[item.key] ?? '';
            const listening = capturing === item.key;
            return (
              <li key={item.key} className="flex items-center justify-between gap-4 px-4 py-3">
                <div>
                  <p className="text-sm font-medium text-text">{item.label}</p>
                  <p className="text-xs text-text-muted">{item.hint}</p>
                </div>
                <Button
                  size="sm"
                  variant={listening ? 'primary' : 'secondary'}
                  aria-label={`Rebind ${item.label}: currently ${bound}`}
                  onPress={() => setCapturing(listening ? null : item.key)}
                >
                  {listening ? 'Press a key…' : bound}
                </Button>
              </li>
            );
          })}
        </ul>
      </section>

      <section aria-labelledby="gen-legal" className="flex flex-col gap-2">
        <h3 id="gen-legal" className="text-base font-semibold text-text">
          Legal
        </h3>
        <p className="text-sm text-text-muted">
          <LegalLinks />
        </p>
      </section>

    </div>
  );
}
