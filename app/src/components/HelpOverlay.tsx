import { Dialog, Heading, Modal, ModalOverlay } from 'react-aria-components';
import { Button } from './Button';
import { cn } from './ui';

export type HelpMode = 'melody' | 'rhythm' | 'performance' | 'watch';

const modeText: Record<HelpMode, { title: string; text: string }> = {
  melody: { title: 'Practice', text: 'The song stops at each chord and waits until you have played it. Timing is not scored, only whether you found the notes.' },
  rhythm: { title: 'Rhythm', text: 'The song keeps going without you. Play each note close to the moment it reaches the line. How long you hold a note does not matter.' },
  performance: { title: 'Performance', text: 'Like Rhythm, but you also need to hold long notes for at least three quarters of their length, or they score half.' },
  watch: { title: 'Watch', text: 'The song plays itself so you can see and hear it. Nothing is scored or saved.' },
};

interface Row {
  keys: string[];
  action: string;
  only?: HelpMode[];
}

const rows: Row[] = [
  { keys: ['Space'], action: 'Pause or resume' },
  { keys: ['Esc'], action: 'Pause menu: resume, restart, setup, quit' },
  { keys: ['Left', 'Right'], action: 'Back or forward one bar (while paused)' },
  { keys: ['+', '-'], action: 'Faster or slower by 5%' },
  { keys: ['Page Up', 'Page Down'], action: 'Show more or less time on the highway' },
  { keys: ['A W S E D F T G Y H U J K'], action: 'Play notes from C to C without a MIDI keyboard', only: ['melody', 'rhythm', 'performance'] },
  { keys: ['Z', 'X'], action: 'Move the computer keys down or up an octave', only: ['melody', 'rhythm', 'performance'] },
  { keys: ['F1', '?'], action: 'Open this help' },
];

export interface HelpOverlayProps {
  isOpen: boolean;
  onClose: () => void;
  mode: HelpMode;
}

/** Modal list of shortcuts for the current mode. The screen pauses the song while it is open. */
export function HelpOverlay({ isOpen, onClose, mode }: HelpOverlayProps) {
  const m = modeText[mode];
  return (
    <ModalOverlay
      isOpen={isOpen}
      onOpenChange={(o) => {
        if (!o) onClose();
      }}
      isDismissable
      className="fixed inset-0 z-50 flex items-center justify-center bg-bg/70 p-4 kt-fade-in"
    >
      <Modal>
        <Dialog aria-labelledby="kt-help-title" className="outline-none">
          <div className="flex w-full max-w-xl flex-col gap-4 rounded-lg border border-border bg-surface-raised p-6 shadow-pop">
            <div>
              <Heading slot="title" id="kt-help-title" className="text-lg text-text">
                Help
              </Heading>
              <p className="mt-1 text-sm text-text-muted">
                <span className="font-semibold text-text">{m.title}.</span> {m.text}
              </p>
            </div>
            <dl className="flex flex-col divide-y divide-border">
              {rows
                .filter((r) => !r.only || r.only.includes(mode))
                .map((r) => (
                  <div key={r.action} className="flex items-center justify-between gap-4 py-2">
                    <dt className="flex flex-wrap items-center gap-1">
                      {r.keys.map((k) => (
                        <kbd key={k} className={cn('rounded-sm border border-border-input px-1.5 py-0.5 text-xs text-text')}>
                          {k}
                        </kbd>
                      ))}
                    </dt>
                    <dd className="text-right text-sm text-text-muted">{r.action}</dd>
                  </div>
                ))}
            </dl>
            <div className="flex justify-end">
              <Button onPress={onClose} autoFocus>
                Close
              </Button>
            </div>
          </div>
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}
