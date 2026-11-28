import { LogIn, Trophy, WifiOff } from 'lucide-react';
import { GradeBadge } from './Difficulty';
import { EmptyState, Skeleton } from './Feedback';
import { Button } from './Button';
import { cn, type Grade } from './ui';

export interface LeaderboardRow {
  rank: number;
  player: string;
  grade: Grade;
  points: number;
  accuracy: number;
  maxCombo: number;
  date: string;
  /** Flagged runs are hidden from the table pending review. */
  flagged?: boolean;
  /** This row is the signed-in player's own (highlighted even inside the visible rows). */
  isYou?: boolean;
}

export interface LeaderboardTableProps {
  state: 'ready' | 'loading' | 'empty' | 'offline' | 'signedOut';
  rows?: LeaderboardRow[];
  /** Pinned under the visible rows when the player's rank is outside the visible range. */
  yourRow?: LeaderboardRow;
  caption?: string;
  onSignIn?: () => void;
  onRetry?: () => void;
}

const th = 'px-3 py-2 text-left text-xs font-semibold uppercase tracking-[.06em] text-text-muted';
const td = 'px-3 py-2 text-sm text-text tabular-nums';

function Row({ r, you: pinned }: { r: LeaderboardRow; you?: boolean }) {
  const you = pinned || r.isYou;
  return (
    <tr className={cn('border-t border-border', you && 'bg-surface-raised')}>
      <th
        scope="row"
        className={cn(
          'w-14 px-3 py-2 text-left text-sm font-semibold text-text tabular-nums',
          you && 'border-l-4 border-accent',
        )}
      >
        {r.rank}
      </th>
      <td className={cn(td, 'font-semibold')}>
        <span className="flex items-center gap-2">
          <span className="block max-w-[14rem] truncate" title={r.player}>
            {r.player}
          </span>
          {you ? <span className="shrink-0 rounded-sm bg-accent px-1.5 text-xs text-on-accent">You</span> : null}
        </span>
      </td>
      <td className={td}>
        <GradeBadge grade={r.grade} />
      </td>
      <td className={cn(td, 'text-right')}>{r.points.toLocaleString('en-US')}</td>
      <td className={cn(td, 'text-right')}>{r.accuracy.toFixed(1)}%</td>
      <td className={cn(td, 'text-right')}>{r.maxCombo}</td>
      <td className={cn(td, 'whitespace-nowrap text-text-muted')}>{r.date}</td>
    </tr>
  );
}

export function LeaderboardTable({
  state,
  rows = [],
  yourRow,
  caption = 'Leaderboard for this chart',
  onSignIn,
  onRetry,
}: LeaderboardTableProps) {
  if (state === 'empty') {
    return <EmptyState icon={Trophy} title="Be the first on this chart" description="No one has posted a run here yet." />;
  }
  if (state === 'offline') {
    return (
      <EmptyState
        icon={WifiOff}
        title="Leaderboards need a connection"
        description="Your runs are saved and will be sent when you are back online."
        action={
          <Button variant="secondary" onPress={onRetry}>
            Try again
          </Button>
        }
      />
    );
  }
  const visible = rows.filter((r) => !r.flagged);
  const hidden = rows.length - visible.length;
  return (
    <div className="flex min-w-0 flex-col gap-2">
    <div className="overflow-x-auto rounded-lg border border-border bg-surface" aria-busy={state === 'loading' || undefined}>
      <table className="w-full border-collapse">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            <th scope="col" className={th}>Rank</th>
            <th scope="col" className={th}>Player</th>
            <th scope="col" className={th}>Grade</th>
            <th scope="col" className={cn(th, 'text-right')}>Points</th>
            <th scope="col" className={cn(th, 'text-right')}>Accuracy</th>
            <th scope="col" className={cn(th, 'text-right')}>Max combo</th>
            <th scope="col" className={th}>Date</th>
          </tr>
        </thead>
        {state === 'loading' ? (
          <tbody>
            {[0, 1, 2, 3, 4].map((i) => (
              <tr key={i} className="border-t border-border">
                <td colSpan={7} className="px-3 py-1">
                  <Skeleton variant="table-row" />
                </td>
              </tr>
            ))}
          </tbody>
        ) : (
          <>
            <tbody>
              {visible.map((r) => (
                <Row key={r.rank} r={r} />
              ))}
            </tbody>
            {state === 'signedOut' ? (
              <tbody>
                <tr className="border-t border-border">
                  <td colSpan={7} className="px-3 py-3">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-sm text-text-muted">Sign in to rank your runs here.</span>
                      <Button size="sm" variant="secondary" icon={LogIn} onPress={onSignIn}>
                        Sign in to rank
                      </Button>
                    </div>
                  </td>
                </tr>
              </tbody>
            ) : yourRow ? (
              <tbody className="border-t-2 border-border-input">
                <Row r={yourRow} you />
              </tbody>
            ) : null}
          </>
        )}
      </table>
    </div>
    {hidden > 0 && state !== 'loading' ? (
      <p className="text-xs text-text-muted">
        {hidden} {hidden === 1 ? 'run' : 'runs'} hidden pending review
      </p>
    ) : null}
    </div>
  );
}
