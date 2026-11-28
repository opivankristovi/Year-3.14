import { useEffect, useState, useSyncExternalStore } from 'react';
import { Label, ProgressBar } from 'react-aria-components';
import { Download, HardDrive } from 'lucide-react';
import { core, formatMb, gmSounds, type GmStatus } from '../core';
import { Button } from './Button';
import { Dialog } from './Dialog';

/** The General MIDI download state, live. Also looks at what is on this device when the screen opens. */
export function useGmStatus(): GmStatus {
  useEffect(() => {
    void gmSounds.refresh();
  }, []);
  return useSyncExternalStore(gmSounds.subscribe, gmSounds.status);
}

const mb = (bytes: number) => `${Math.round(bytes / 1_048_576)}`;

/** Asks before anything is downloaded. Cancel, Escape and a click outside all mean no. */
export function GmConsentDialog({
  isOpen,
  bytes,
  onYes,
  onNo,
}: {
  isOpen: boolean;
  bytes: number;
  onYes: () => void;
  onNo: () => void;
}) {
  return (
    <Dialog
      isOpen={isOpen}
      onOpenChange={(open) => !open && onNo()}
      title={`Download General MIDI sounds (${formatMb(bytes)})?`}
      description={`This downloads ${formatMb(bytes)} once and keeps it on this device until you remove it. It is checked before it is used. Mobile data or a metered connection may cost you. The built-in grand piano keeps working either way.`}
      confirmLabel="Download"
      cancelLabel="Not now"
      onConfirm={onYes}
      onCancel={onNo}
    />
  );
}

/** Confirms deleting the stored set. */
export function GmRemoveDialog({
  isOpen,
  bytes,
  onYes,
  onNo,
}: {
  isOpen: boolean;
  bytes: number;
  onYes: () => void;
  onNo: () => void;
}) {
  return (
    <Dialog
      isOpen={isOpen}
      onOpenChange={(open) => !open && onNo()}
      variant="destructive"
      title="Remove the General MIDI sounds?"
      description={`This frees ${formatMb(bytes)}. Songs that use other instruments play with the built-in synth until you download them again.`}
      confirmLabel="Remove"
      onConfirm={onYes}
      onCancel={onNo}
    />
  );
}

/** Status line with the action that fits it: Download, a progress bar with Cancel, or "Stored" with Remove. */
export function GmSoundsPanel({
  status,
  onDownload,
  onRemove,
}: {
  status: GmStatus;
  onDownload: () => void;
  onRemove: () => void;
}) {
  switch (status.kind) {
    case 'checking':
      return <p className="text-sm text-text-muted">Checking what is stored on this device.</p>;
    case 'unavailable':
      return <p className="text-sm text-text-muted">Not available in this version of the app. The built-in sounds are used.</p>;
    case 'downloading': {
      const pct = status.total > 0 ? Math.min(100, Math.round((status.done / status.total) * 100)) : 0;
      return (
        <div className="flex flex-col gap-2">
          <ProgressBar value={pct} valueLabel={`${mb(status.done)} of ${mb(status.total)} MB`} className="flex flex-col gap-1">
            {({ valueText }) => (
              <>
                <div className="flex justify-between gap-4 text-sm">
                  <Label className="text-text">Downloading General MIDI sounds</Label>
                  <span className="text-text-muted tabular-nums">{valueText}</span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-surface-raised">
                  <div className="h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />
                </div>
              </>
            )}
          </ProgressBar>
          <div>
            <Button variant="secondary" onPress={() => gmSounds.cancel()}>
              Cancel download
            </Button>
          </div>
        </div>
      );
    }
    case 'ready':
      return (
        <div className="flex flex-wrap items-center gap-3">
          <p className="flex items-center gap-2 text-sm text-text">
            <HardDrive className="size-4 text-text-muted" aria-hidden="true" />
            <span>Stored: {formatMb(status.bytes)}</span>
          </p>
          <Button variant="secondary" size="sm" onPress={onRemove}>
            Remove
          </Button>
        </div>
      );
    case 'absent':
      return (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-sm text-text">Not downloaded</p>
            <Button variant="secondary" icon={Download} size="sm" onPress={onDownload}>
              Download ({formatMb(status.bytes)})
            </Button>
          </div>
          {status.error && status.error.code !== 'cancelled' ? (
            <p role="alert" className="text-sm text-danger">
              {status.error.message}
            </p>
          ) : null}
        </div>
      );
  }
}

function GmMissingInner() {
  const status = useGmStatus();
  if (status.kind === 'ready' || status.kind === 'checking') return null;
  return (
    <p role="note" className="text-xs text-text-muted">
      The General MIDI sounds are not downloaded on this device, so other instruments use the built-in synth.{' '}
      <a className="text-accent underline" href="#/settings/sound">
        Download them in Sound settings
      </a>
      .
    </p>
  );
}

/** A one-line hint, shown only to a player whose chosen sound set is General MIDI while its files are missing. */
export function GmMissingNote() {
  const [chosen, setChosen] = useState(false);
  useEffect(() => {
    let live = true;
    void core.settings.get().then((s) => live && setChosen(s.audio.soundSetId === 'gm'), () => undefined);
    return () => {
      live = false;
    };
  }, []);
  return chosen ? <GmMissingInner /> : null;
}
