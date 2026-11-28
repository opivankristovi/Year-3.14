import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

export type Politeness = 'polite' | 'assertive';
type Announce = (message: string, politeness?: Politeness) => void;

const noop: Announce = () => {};
const AnnounceCtx = createContext<Announce>(noop);

/** Send a message to the app-level live regions. Safe (a no-op) outside <LiveAnnouncer>. */
export function useAnnounce(): Announce {
  return useContext(AnnounceCtx);
}

/**
 * One persistent, visually hidden pair of live regions (polite and assertive), mounted once for the app.
 * The regions exist before any text does, so screen readers announce the text that is set later.
 */
export function LiveAnnouncer({ children }: { children: ReactNode }) {
  const [polite, setPolite] = useState('');
  const [assertive, setAssertive] = useState('');
  const timers = useRef<{ polite?: number; assertive?: number }>({});

  const announce = useCallback<Announce>((message, politeness = 'polite') => {
    const set = politeness === 'assertive' ? setAssertive : setPolite;
    window.clearTimeout(timers.current[politeness]);
    // Clear first so an identical message is announced again, then set it on the next tick.
    set('');
    timers.current[politeness] = window.setTimeout(() => set(message), 60);
  }, []);

  useEffect(() => {
    const t = timers.current;
    return () => {
      window.clearTimeout(t.polite);
      window.clearTimeout(t.assertive);
    };
  }, []);

  return (
    <AnnounceCtx.Provider value={announce}>
      {children}
      <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {polite}
      </div>
      <div role="alert" aria-live="assertive" aria-atomic="true" className="sr-only">
        {assertive}
      </div>
    </AnnounceCtx.Provider>
  );
}
