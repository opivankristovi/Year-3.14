import { useEffect, useState } from 'react';
import { core, type DailyChallenge, type OnlineAccount, type OutboxStatus, type PlayerState } from '../core';

export function usePlayer(): PlayerState | null {
  const [player, setPlayer] = useState<PlayerState | null>(null);
  useEffect(() => core.player.subscribe(setPlayer), []);
  return player;
}

/** Browser network state (the `online` / `offline` events). */
export function useNetwork(): boolean {
  const [on, setOn] = useState(() => navigator.onLine);
  useEffect(() => {
    const up = () => setOn(true);
    const down = () => setOn(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
    };
  }, []);
  return on;
}

/** The signed-in account (undefined while loading, null when signed out or the service is not configured). */
export function useAccount(): OnlineAccount | null | undefined {
  const [account, setAccount] = useState<OnlineAccount | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    void core.online.account().then((a) => live && setAccount((cur) => (cur === undefined ? a : cur)), () => live && setAccount(null));
    const off = core.online.subscribe((e) => e.type === 'account' && live && setAccount(e.account));
    return () => {
      live = false;
      off();
    };
  }, []);
  return account;
}

/** The upload outbox status, refreshed when it changes. */
export function useOutbox(): OutboxStatus | null {
  const [status, setStatus] = useState<OutboxStatus | null>(null);
  useEffect(() => {
    let live = true;
    void core.online.outbox().then((s) => live && setStatus(s));
    const off = core.online.subscribe((e) => e.type === 'outbox' && live && setStatus(e.status));
    return () => {
      live = false;
      off();
    };
  }, []);
  return status;
}

/** Today's daily challenge with its local song title; null when unavailable (not configured, offline, nothing today), undefined while loading. */
export function useDaily(): { daily: DailyChallenge; title: string | null } | null | undefined {
  const network = useNetwork();
  const [state, setState] = useState<{ daily: DailyChallenge; title: string | null } | null | undefined>(undefined);
  useEffect(() => {
    if (!core.online.configured() || !network) {
      setState(null);
      return;
    }
    let live = true;
    void (async () => {
      try {
        const daily = await core.online.daily();
        const title = daily?.songId ? ((await core.library.get(daily.songId))?.title ?? null) : null;
        if (live) setState(daily ? { daily, title } : null);
      } catch {
        if (live) setState(null);
      }
    })();
    return () => {
      live = false;
    };
  }, [network]);
  return state;
}
