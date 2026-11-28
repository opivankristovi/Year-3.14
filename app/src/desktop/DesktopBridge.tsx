import { useEffect } from 'react';
import { core } from '../core';
import { platform } from '../core/platform';
import { useToasts } from '../components';
import { navigate } from '../shell/hashRouter';
import { startDesktopBridge } from './bridge';

/** Renders nothing. Mount once inside the toast provider; it only does anything in the desktop app. */
export function DesktopBridge() {
  const toasts = useToasts();
  useEffect(
    () => startDesktopBridge({ platform, library: core.library, navigate, toast: (t) => void toasts.push(t) }),
    // The toast API is stable for the life of the app; the bridge must start once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  return null;
}
