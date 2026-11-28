import { useEffect, useRef } from 'react';
import { isTypingTarget } from './RouteFrame';

/**
 * Catch the shell's Back button (and Escape) while there are unsaved changes, so the screen can ask first.
 * The shell navigates on its own; capture-phase listeners on the document stop that press before it starts.
 */
export function useLeaveGuard(active: boolean, onAttempt: () => void) {
  const attempt = useRef(onAttempt);
  attempt.current = onAttempt;
  useEffect(() => {
    if (!active) return;
    const backButton = (t: EventTarget | null) => {
      const b = t instanceof Element ? t.closest('header button') : null;
      return b && b.textContent?.trim() === 'Back' ? b : null;
    };
    const block = (e: Event) => {
      if (!backButton(e.target)) return;
      e.preventDefault();
      e.stopPropagation();
    };
    const click = (e: Event) => {
      if (!backButton(e.target)) return;
      block(e);
      attempt.current();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (e.defaultPrevented || document.querySelector('[role="dialog"], [role="menu"], [role="listbox"], [role="grid"]')) return;
        if (isTypingTarget(e.target)) return;
        e.preventDefault();
        attempt.current();
      } else if ((e.key === 'Enter' || e.key === ' ') && backButton(e.target)) {
        block(e);
        if (e.type === 'keydown') attempt.current();
      }
    };
    const pointer = ['pointerdown', 'pointerup', 'mousedown', 'mouseup'] as const;
    pointer.forEach((n) => document.addEventListener(n, block, true));
    document.addEventListener('click', click, true);
    document.addEventListener('keydown', key, true);
    document.addEventListener('keyup', key, true);
    const unload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', unload);
    return () => {
      pointer.forEach((n) => document.removeEventListener(n, block, true));
      document.removeEventListener('click', click, true);
      document.removeEventListener('keydown', key, true);
      document.removeEventListener('keyup', key, true);
      window.removeEventListener('beforeunload', unload);
    };
  }, [active]);
}
