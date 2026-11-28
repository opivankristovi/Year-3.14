import { useEffect, useState } from 'react';
import { LogIn } from 'lucide-react';
import { core, onlineErrorCode } from '../core';
import { Button, EmptyState, Skeleton, useToasts } from '../components';
import { navigate } from '../shell/hashRouter';

/** `#/auth/callback`: finishes the PKCE sign-in from the address the provider sent the browser back to, then opens the account. */
export default function AuthCallbackScreen() {
  const toasts = useToasts();
  const [error, setError] = useState<{ text: string; offline: boolean } | null>(null);

  useEffect(() => {
    let live = true;
    core.online.completeAuth(window.location.href).then(
      (a) => {
        toasts.push({ kind: 'success', title: 'Signed in', body: `Welcome, ${a.displayName}` });
        navigate('/account', { replace: true });
      },
      (e: unknown) => {
        if (live) setError({ text: e instanceof Error && onlineErrorCode(e) ? e.message : 'The sign-in could not be completed.', offline: onlineErrorCode(e) === 'offline' });
      },
    );
    return () => {
      live = false;
    };
    // The toast API is stable for the life of the app and the exchange must run once per visit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (error) {
    return (
      <div className="flex min-h-full items-center justify-center p-6">
        <EmptyState
          icon={LogIn}
          title="Sign-in did not finish"
          description={error.text}
          action={<Button onPress={() => navigate('/account', { replace: true })}>{error.offline ? 'Back to account' : 'Try signing in again'}</Button>}
        />
      </div>
    );
  }
  return (
    <div className="flex min-h-full items-center justify-center p-6" role="status" aria-busy="true" aria-label="Signing you in">
      <div className="w-full max-w-sm">
        <Skeleton variant="tile" />
        <p className="pt-3 text-center text-sm text-text-muted">Signing you in...</p>
      </div>
    </div>
  );
}
