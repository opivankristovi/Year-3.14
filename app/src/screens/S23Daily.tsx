import { useEffect, useState } from 'react';
import { CalendarDays, CloudOff, TriangleAlert } from 'lucide-react';
import { core, onlineErrorCode, type DailyChallenge, type SongSummary } from '../core';
import { Button, DailyChallengeCard, EmptyState, Skeleton } from '../components';
import { navigate } from '../shell/hashRouter';
import { formatCountdown, formatTime } from '../shell/format';
import { useNetwork } from '../shell/hooks';
import { ChartBoard } from './ChartBoard';

type Load =
  | { kind: 'loading' }
  | { kind: 'ready'; daily: DailyChallenge; song: SongSummary | null }
  | { kind: 'none' }
  | { kind: 'offline' }
  | { kind: 'error' };

/** S23: one catalogue song a day with its own board. Route /daily. */
export default function DailyScreen() {
  const network = useNetwork();
  const configured = core.online.configured();
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [now, setNow] = useState(() => Date.now());
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!configured) return;
    if (!network) {
      setLoad({ kind: 'offline' });
      return;
    }
    let live = true;
    setLoad({ kind: 'loading' });
    void (async () => {
      try {
        const daily = await core.online.daily();
        if (!live) return;
        if (!daily) return setLoad({ kind: 'none' });
        const song = daily.songId ? await core.library.get(daily.songId) : null;
        if (live) setLoad({ kind: 'ready', daily, song });
      } catch (e) {
        if (live) setLoad({ kind: onlineErrorCode(e) === 'offline' ? 'offline' : 'error' });
      }
    })();
    return () => {
      live = false;
    };
  }, [configured, network, tick]);

  // Keep the countdown honest; when the day rolls over, fetch the new challenge.
  const resetsAt = load.kind === 'ready' ? load.daily.resetsAt : null;
  useEffect(() => {
    const id = window.setInterval(() => {
      const t = Date.now();
      setNow(t);
      if (resetsAt !== null && t >= resetsAt) setTick((n) => n + 1);
    }, 30_000);
    return () => window.clearInterval(id);
  }, [resetsAt]);

  if (!configured) {
    return (
      <div className="flex min-h-full items-center justify-center p-6">
        <EmptyState
          icon={CloudOff}
          title="The daily challenge is off in this build"
          description="It needs an online service, which this build does not include. You can still play any song from your library."
          action={<Button onPress={() => navigate('/songs')}>Pick a song</Button>}
        />
      </div>
    );
  }

  const retry = () => setTick((n) => n + 1);

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 p-6">
      {load.kind === 'loading' ? (
        <div aria-busy="true" aria-label="Loading the daily challenge" className="flex flex-col gap-4">
          <DailyChallengeCard state="loading" />
          <Skeleton variant="tile" />
        </div>
      ) : load.kind === 'offline' ? (
        <div className="flex flex-col items-start gap-3">
          <DailyChallengeCard state="offline" />
          <Button variant="secondary" onPress={retry}>
            Try again
          </Button>
        </div>
      ) : load.kind === 'error' ? (
        <EmptyState
          icon={TriangleAlert}
          title="Today's challenge could not be loaded"
          description="Something went wrong on the way. Try again in a moment."
          action={
            <Button variant="secondary" onPress={retry}>
              Try again
            </Button>
          }
        />
      ) : load.kind === 'none' ? (
        <EmptyState
          icon={CalendarDays}
          title="No challenge yet today"
          description="A new one is published every day just after midnight UTC. Check back soon."
          action={
            <Button variant="secondary" onPress={retry}>
              Check again
            </Button>
          }
        />
      ) : (
        <>
          <div className="flex flex-col gap-2">
            <DailyChallengeCard
              state={load.daily.bestToday ? 'played' : 'notPlayed'}
              song={load.song?.title ?? 'Today’s song is not on this device'}
              difficulty={load.song?.difficulty ?? undefined}
              resetsIn={formatCountdown(load.daily.resetsAt - now)}
              bestGrade={load.daily.bestToday?.grade}
              bestScore={load.daily.bestToday?.score}
              canPlay={!!load.song && !load.song.parseError}
              onPlay={() => load.song && navigate(`/song/${encodeURIComponent(load.song.id)}/setup?preset=ranked`)}
            />
            <p className="text-xs text-text-muted">New challenge at {formatTime(load.daily.resetsAt)} your time. It counts as Performance, both hands, 100% speed.</p>
          </div>
          <section aria-label="Daily leaderboard" className="flex flex-col gap-2">
            <h2 className="text-base font-semibold text-text">Leaderboard</h2>
            <p className="text-xs text-text-muted">This is the chart’s board over all time: the server does not filter by day yet.</p>
            <ChartBoard chartHash={load.daily.chartHash} mode={load.daily.mode} caption="Daily challenge leaderboard" />
          </section>
        </>
      )}
    </div>
  );
}
