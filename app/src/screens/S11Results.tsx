import { useEffect, useState } from 'react';
import { useParams } from 'wouter';
import { Trophy } from 'lucide-react';
import { core, type SessionResult, type SongSummary } from '../core';
import { Button, EmptyState, ResultsCard, Skeleton, useToasts, type RankInfo } from '../components';
import { useAccount, useNetwork } from '../shell/hooks';
import { decodeParam, navigate } from '../shell/hashRouter';

function rankFor(r: SessionResult, o: { configured: boolean; signedIn: boolean; why: () => void }): RankInfo {
  if (r.mode === 'melody') return { kind: 'practice' };
  if (r.speedPct !== 100) return { kind: 'unranked', speed: r.speedPct };
  if (!r.ranked) return { kind: 'assisted' };
  if (!o.configured) return { kind: 'unavailable' };
  switch (r.uploadState) {
    case 'verified':
      return { kind: 'verified', position: r.uploadDetail?.rank };
    case 'flagged':
      return { kind: 'flagged' };
    case 'rejected':
      return { kind: 'rejected', onWhy: o.why };
    case 'sent':
      return { kind: 'uploading' };
    case 'queued':
      return o.signedIn ? { kind: 'queued' } : { kind: 'signedOut' }; // signed out: it waits for a sign-in
    default:
      return { kind: 'signedOut' };
  }
}

/** S11: the saved result of a run. Route /results/:sessionId. */
export default function ResultsScreen() {
  const { sessionId: rawSessionId } = useParams<{ sessionId: string }>();
  const sessionId = decodeParam(rawSessionId);
  const toasts = useToasts();
  const [result, setResult] = useState<SessionResult | null | undefined>(undefined);
  const [song, setSong] = useState<SongSummary | null>(null);
  const [titles, setTitles] = useState<Record<string, string>>({});
  const account = useAccount();
  const network = useNetwork();

  // The upload state changes after the screen opens (queued, then verified); follow it without repeating the toasts.
  useEffect(
    () =>
      core.online.subscribe((e) => {
        if (e.type === 'outbox') void core.library.session(sessionId).then((r) => r && setResult(r));
      }),
    [sessionId],
  );

  useEffect(() => {
    let live = true;
    void (async () => {
      const r = await core.library.session(sessionId);
      if (!live) return;
      setResult(r);
      if (!r) return;
      const [s, player] = await Promise.all([core.library.get(r.songId), core.player.get()]);
      if (!live) return;
      setSong(s);
      const t: Record<string, string> = {};
      for (const a of player.achievements) t[a.key] = a.title;
      setTitles(t);
      // Achievements and level-ups arrive as toasts, once per visit.
      for (const key of r.achievements) toasts.push({ kind: 'achievement', title: t[key] ?? key, body: player.achievements.find((a) => a.key === key)?.description });
      if (r.levelAfter > r.levelBefore) toasts.push({ kind: 'level-up', title: `Level ${r.levelAfter}` });
    })();
    return () => {
      live = false;
    };
    // toasts is stable enough; running again would repeat the toasts
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId]);

  if (result === undefined) {
    return (
      <div className="flex min-h-full items-center justify-center p-6" aria-busy="true" aria-label="Loading result">
        <div className="w-full max-w-[720px]">
          <Skeleton variant="tile" />
        </div>
      </div>
    );
  }
  if (result === null) {
    return (
      <div className="flex min-h-full items-center justify-center p-6">
        <EmptyState
          icon={Trophy}
          title="No result to show"
          description="Nothing was recorded for this session. Watch-only passes and runs exited before the first note are discarded."
          action={<Button onPress={() => navigate('/songs')}>Back to songs</Button>}
        />
      </div>
    );
  }

  const r = result;
  const gain = r.xpProgressAfter !== undefined && r.xpProgressBefore !== undefined ? (r.levelAfter > r.levelBefore ? r.xpProgressAfter : r.xpProgressAfter - r.xpProgressBefore) : 0;
  const retry = () => navigate(`/play/${encodeURIComponent(r.songId)}?${new URLSearchParams({ mode: r.mode, hand: String(r.hand), speed: String(r.speedPct) })}`);
  const back = () => navigate(`/songs?song=${encodeURIComponent(r.songId)}`);

  return (
    <div className="flex min-h-full flex-col items-center justify-center gap-3 p-6">
      <p className="text-sm text-text-muted">{song?.title ?? ''}</p>
      <ResultsCard
        grade={r.grade}
        score={r.score}
        points={r.points}
        accuracy={r.accuracy}
        maxCombo={r.maxCombo}
        counts={r.counts}
        newBest={r.newBest}
        xp={{
          level: r.levelAfter,
          progress: r.levelAfter > r.levelBefore ? 0 : (r.xpProgressBefore ?? 0),
          gain,
          gainLabel: `+${r.xpGained} XP`,
          levelUp: r.levelAfter > r.levelBefore,
        }}
        achievements={r.achievements.map((k) => titles[k] ?? k)}
        rank={rankFor(r, {
          configured: core.online.configured(),
          signedIn: !!account,
          why: () => toasts.push({ kind: 'danger', title: 'Run not accepted', body: r.uploadDetail?.reason ?? 'The server did not accept this run.' }),
        })}
        autoFocusRetry
        onRetry={retry}
        onBack={back}
        onLeaderboard={() => navigate(`/leaderboard/${encodeURIComponent(r.chartHash)}?mode=${r.mode === 'rhythm' ? 'rhythm' : 'performance'}`)}
        leaderboardDisabledReason={
          r.mode === 'melody'
            ? 'practice runs have no leaderboard'
            : !core.online.configured()
              ? 'online features are not set up in this build'
              : !network
                ? 'needs a connection'
                : undefined
        }
      />
    </div>
  );
}
