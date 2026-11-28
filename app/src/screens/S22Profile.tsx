import { useEffect, useState } from 'react';
import { Link } from 'wouter';
import { Award, Crown, Flame, Gauge, Hand, HelpCircle, Medal, Music, Music2, Sparkles, Star, Target, UserRound, type LucideIcon } from 'lucide-react';
import { core, type PlayerState, type RecentRun } from '../core';
import { AchievementTile, Button, EmptyState, GradeBadge, Skeleton, XpBar, cn, focusRing } from '../components';
import { navigate } from '../shell/hashRouter';
import { formatDate, formatDateTime } from '../shell/format';
import { useAccount, usePlayer } from '../shell/hooks';

const icons: Record<string, LucideIcon> = {
  first_song: Music,
  ten_songs: Music2,
  full_combo: Crown,
  s_rank: Star,
  combo_100: Flame,
  perfect_50: Target,
  both_hands: Hand,
  daily_first: Medal,
  calibrated: Gauge,
  importer: Sparkles,
};

const modeName = { melody: 'Practice', rhythm: 'Rhythm', performance: 'Performance' } as const;
const handName = { left: 'Left hand', right: 'Right hand', both: 'Both hands', watch: 'Watch' } as const;

/** What happened to the run online, in words. Practice and slowed runs never go online. */
function uploadLabel(r: RecentRun): { text: string; tone: string } {
  if (r.mode === 'melody') return { text: 'Practice', tone: 'text-text-muted' };
  if (r.speedPct !== 100) return { text: `Not ranked (${r.speedPct}%)`, tone: 'text-text-muted' };
  switch (r.uploadState) {
    case 'queued':
      return { text: 'Waiting to send', tone: 'text-text-muted' };
    case 'sent':
      return { text: 'Sending', tone: 'text-text-muted' };
    case 'verified':
      return { text: 'Verified', tone: 'text-success' };
    case 'flagged':
      return { text: 'Under review', tone: 'text-warning' };
    case 'rejected':
      return { text: 'Not accepted', tone: 'text-danger' };
    default:
      return { text: 'On this device', tone: 'text-text-muted' };
  }
}

function Achievements({ player }: { player: PlayerState }) {
  const unlocked = player.achievements.filter((a) => a.unlockedAt !== null).length;
  return (
    <section aria-labelledby="ach-h" className="flex flex-col gap-3">
      <h2 id="ach-h" className="text-base font-semibold text-text">
        Achievements <span className="text-sm font-normal text-text-muted tabular-nums">{unlocked} of {player.achievements.length}</span>
      </h2>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {player.achievements.map((a) => (
          <li key={a.key}>
            <AchievementTile
              state={a.unlockedAt !== null ? 'unlocked' : a.hidden ? 'hidden' : 'locked'}
              title={a.title}
              description={a.description}
              date={a.unlockedAt !== null ? formatDate(a.unlockedAt) : undefined}
              icon={icons[a.key] ?? Award}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}

function RecentRuns({ runs }: { runs: RecentRun[] | null }) {
  return (
    <section aria-labelledby="runs-h" className="flex flex-col gap-3">
      <h2 id="runs-h" className="text-base font-semibold text-text">
        Recent runs
      </h2>
      {runs === null ? (
        <div aria-busy="true" aria-label="Loading recent runs" className="flex flex-col gap-2">
          <Skeleton variant="table-row" />
          <Skeleton variant="table-row" />
          <Skeleton variant="table-row" />
        </div>
      ) : runs.length === 0 ? (
        <EmptyState
          icon={Music}
          title="No runs yet"
          description="Finish a song and it shows up here, with its grade and whether it counted for a leaderboard."
          action={<Button onPress={() => navigate('/songs')}>Pick a song</Button>}
        />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border bg-surface">
          <table className="w-full border-collapse text-sm">
            <caption className="sr-only">Your last {runs.length} runs, newest first</caption>
            <thead>
              <tr className="text-left text-xs font-semibold uppercase tracking-[.06em] text-text-muted">
                <th scope="col" className="px-3 py-2">Song</th>
                <th scope="col" className="px-3 py-2">Grade</th>
                <th scope="col" className="px-3 py-2 text-right">Score</th>
                <th scope="col" className="px-3 py-2">Mode</th>
                <th scope="col" className="px-3 py-2">Played</th>
                <th scope="col" className="px-3 py-2">Upload</th>
              </tr>
            </thead>
            <tbody>
              {runs.map((r) => {
                const u = uploadLabel(r);
                return (
                  <tr key={r.sessionId} className="border-t border-border">
                    <th scope="row" className="max-w-[16rem] px-3 py-2 text-left font-semibold text-text">
                      <Link href={`/results/${encodeURIComponent(r.sessionId)}`} className={cn('block truncate rounded-sm underline-offset-2 hover:underline', focusRing)} title={r.songTitle}>
                        {r.songTitle}
                      </Link>
                      {!r.completed ? <span className="text-xs font-normal text-text-muted">Quit early</span> : null}
                    </th>
                    <td className="px-3 py-2">
                      <GradeBadge grade={r.grade} />
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums text-text">{r.score}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-text-muted">
                      {modeName[r.mode]} · {handName[r.hand]}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-text-muted">
                      <time dateTime={new Date(r.playedAt).toISOString()}>{formatDateTime(r.playedAt)}</time>
                    </td>
                    <td className={cn('whitespace-nowrap px-3 py-2', u.tone)}>{u.text}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** S22: level, XP, achievements and recent runs. Route /profile. Everything here is local, so it works offline. */
export default function ProfileScreen() {
  const player = usePlayer();
  const account = useAccount();
  const [runs, setRuns] = useState<RecentRun[] | null>(null);

  useEffect(() => {
    let live = true;
    const load = () => void core.library.recentSessions(20).then((r) => live && setRuns(r), () => live && setRuns([]));
    load();
    const off = core.online.subscribe((e) => e.type === 'outbox' && load()); // upload states change after a send
    return () => {
      live = false;
      off();
    };
  }, []);

  if (!player) {
    return (
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 p-6" aria-busy="true" aria-label="Loading profile">
        <Skeleton variant="tile" />
        <Skeleton variant="tile" />
      </div>
    );
  }

  const progress = player.xpForLevel > 0 ? player.xpIntoLevel / player.xpForLevel : 0;
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-8 p-6">
      <section aria-label="Level" className="flex flex-col gap-4 rounded-lg border border-border bg-surface-raised p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <span aria-hidden="true" className="flex size-12 shrink-0 items-center justify-center rounded-pill bg-surface text-xp">
              <UserRound size={24} strokeWidth={1.75} />
            </span>
            <div className="min-w-0">
              <h2 className="truncate text-xl font-semibold text-text" title={player.displayName ?? undefined}>
                {player.displayName ?? 'Player'}
              </h2>
              <p className="text-sm text-text-muted">{player.signedIn ? 'Signed in' : 'Playing on this device'}</p>
            </div>
          </div>
          <Button variant="secondary" onPress={() => navigate('/account')}>
            {account ? 'Account' : core.online.configured() ? 'Sign in to compete' : 'Account'}
          </Button>
        </div>
        <XpBar level={player.level} progress={progress} />
        <p className="text-sm text-text-muted tabular-nums">
          {player.xpIntoLevel} of {player.xpForLevel} XP to level {player.level + 1} · {player.xp.toLocaleString('en-US')} XP in total
        </p>
        {!core.online.configured() ? (
          <p className="flex items-center gap-2 text-xs text-text-muted">
            <HelpCircle size={16} strokeWidth={1.75} aria-hidden="true" /> Your progress is stored on this device. Online accounts and leaderboards are off in this build.
          </p>
        ) : null}
      </section>
      <Achievements player={player} />
      <RecentRuns runs={runs} />
    </div>
  );
}
