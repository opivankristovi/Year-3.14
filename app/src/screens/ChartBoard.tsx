import { useCallback, useEffect, useState } from 'react';
import { CloudOff, TriangleAlert } from 'lucide-react';
import { core, onlineErrorCode, type LeaderboardEntry, type Mode } from '../core';
import { Button, EmptyState, LeaderboardTable, type LeaderboardRow } from '../components';
import { navigate } from '../shell/hashRouter';
import { formatDate } from '../shell/format';
import { useAccount, useNetwork } from '../shell/hooks';

const toRow = (e: LeaderboardEntry): LeaderboardRow => ({
  rank: e.rank,
  player: e.displayName,
  grade: e.grade,
  points: e.points,
  accuracy: e.accuracy,
  maxCombo: e.maxCombo,
  date: formatDate(e.playedAt),
  isYou: e.isMe,
});

type Load = { kind: 'loading' } | { kind: 'ready'; rows: LeaderboardEntry[] } | { kind: 'offline' } | { kind: 'error' };

/**
 * One leaderboard (top 50 plus your pinned row) with every state: not configured, offline, loading, empty, error, signed out,
 * and a note when some of your own runs are waiting or under review. Used by S21 and S23.
 */
export function ChartBoard({ chartHash, mode, caption }: { chartHash: string; mode: Mode; caption: string }) {
  const network = useNetwork();
  const account = useAccount();
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [mine, setMine] = useState<{ flagged: number; waiting: number }>({ flagged: 0, waiting: 0 });
  const [tick, setTick] = useState(0);
  const configured = core.online.configured();

  useEffect(() => {
    if (!configured) return;
    let live = true;
    setLoad({ kind: 'loading' });
    if (!network) {
      setLoad({ kind: 'offline' });
      return;
    }
    core.online.leaderboard(chartHash, mode).then(
      (rows) => live && setLoad({ kind: 'ready', rows }),
      (e: unknown) => live && setLoad({ kind: onlineErrorCode(e) === 'offline' ? 'offline' : 'error' }),
    );
    return () => {
      live = false;
    };
  }, [chartHash, mode, network, configured, tick, account?.userId]);

  // Your own runs on this chart that the board cannot show yet.
  useEffect(() => {
    let live = true;
    void core.library.recentSessions(200).then((runs) => {
      if (!live) return;
      const here = runs.filter((r) => r.chartHash === chartHash && r.mode === mode);
      setMine({ flagged: here.filter((r) => r.uploadState === 'flagged').length, waiting: here.filter((r) => r.uploadState === 'queued' || r.uploadState === 'sent').length });
    });
    return () => {
      live = false;
    };
  }, [chartHash, mode, tick]);

  const retry = useCallback(() => setTick((n) => n + 1), []);

  if (!configured) {
    return (
      <EmptyState
        icon={CloudOff}
        title="Leaderboards are off in this build"
        description="They need an online service this build does not include. Your scores are still saved on this device."
      />
    );
  }
  if (load.kind === 'error') {
    return (
      <EmptyState
        icon={TriangleAlert}
        title="The leaderboard could not be loaded"
        description="Something went wrong on the way. Try again in a moment."
        action={
          <Button variant="secondary" onPress={retry}>
            Try again
          </Button>
        }
      />
    );
  }

  const notes = (
    <>
      {mine.flagged > 0 ? (
        <p role="status" className="text-sm text-warning">
          {mine.flagged === 1 ? 'One of your runs is' : `${mine.flagged} of your runs are`} under review and not on the board yet.
        </p>
      ) : null}
      {mine.waiting > 0 ? (
        <p role="status" className="text-sm text-text-muted">
          {mine.waiting === 1 ? 'One run is' : `${mine.waiting} runs are`} waiting to be sent{account ? '.' : ': sign in to send them.'}
        </p>
      ) : null}
    </>
  );

  if (load.kind === 'loading') return <LeaderboardTable state="loading" caption={caption} />;
  if (load.kind === 'offline') {
    return (
      <div className="flex flex-col gap-3">
        <LeaderboardTable state="offline" onRetry={retry} caption={caption} />
        {notes}
      </div>
    );
  }
  if (load.rows.length === 0) {
    return (
      <div className="flex flex-col gap-3">
        <LeaderboardTable state="empty" caption={caption} />
        {notes}
      </div>
    );
  }

  const top = load.rows.filter((r) => r.rank <= 50 || !r.isMe);
  const outside = load.rows.find((r) => r.isMe && r.rank > 50);
  return (
    <div className="flex flex-col gap-3">
      <LeaderboardTable
        state={account === null ? 'signedOut' : 'ready'}
        rows={top.map(toRow)}
        yourRow={outside ? toRow(outside) : undefined}
        caption={caption}
        onSignIn={() => navigate('/account')}
      />
      {notes}
    </div>
  );
}
