import { useEffect, useRef } from 'react';
import { Award, Sparkles } from 'lucide-react';
import { useAnnounce } from './Announcer';
import { Button } from './Button';
import { GradeBadge } from './Difficulty';
import { XpBar } from './Play';
import { cn, icSm, judgeBg, judgeLabel, judgeText, type Grade, type JudgeKind } from './ui';

export type RankInfo =
  | { kind: 'ranked'; position: number; total: number }
  | { kind: 'unranked'; speed: number }
  | { kind: 'practice' }
  | { kind: 'signedOut' }
  | { kind: 'queued' }
  | { kind: 'uploading' }
  | { kind: 'verified'; position?: number }
  | { kind: 'flagged' }
  | { kind: 'assisted' }
  | { kind: 'unavailable' }
  | { kind: 'rejected'; onWhy?: () => void };

export interface ResultsCardProps {
  grade: Grade;
  /** 0 to 100. */
  score: number;
  points: number;
  accuracy: number;
  maxCombo: number;
  counts: Record<JudgeKind, number>;
  newBest?: boolean;
  xp: { level: number; progress: number; gain: number; gainLabel: string; levelUp?: boolean };
  achievements?: string[];
  rank: RankInfo;
  /** Focus Retry when the card opens. Off for the design page so it does not steal focus. */
  autoFocusRetry?: boolean;
  /** Announce the result through the app-level announcer when the card mounts. Default true. */
  announce?: boolean;
  onRetry?: () => void;
  onLeaderboard?: () => void;
  /** When set the Leaderboard button is disabled and this is shown as the reason. */
  leaderboardDisabledReason?: string;
  onBack?: () => void;
}

function rankText(r: RankInfo): { text: string; tone: string } {
  switch (r.kind) {
    case 'ranked':
      return { text: `Rank ${r.position} of ${r.total}`, tone: 'text-text' };
    case 'unranked':
      return { text: `Not ranked: speed ${r.speed}%`, tone: 'text-text-muted' };
    case 'practice':
      return { text: 'Practice runs are not ranked', tone: 'text-text-muted' };
    case 'signedOut':
      return { text: 'Sign in to rank', tone: 'text-text-muted' };
    case 'queued':
      return { text: 'Queued, will send when online', tone: 'text-text-muted' };
    case 'uploading':
      return { text: 'Sending your run...', tone: 'text-text-muted' };
    case 'verified':
      return { text: r.position ? `Verified: rank ${r.position}` : 'Verified', tone: 'text-text' };
    case 'assisted':
      return { text: 'Not ranked: seek, loop or a speed change was used', tone: 'text-text-muted' };
    case 'flagged':
      return { text: 'Under review: your run is held back from the board until it is checked.', tone: 'text-warning' };
    case 'unavailable':
      return { text: 'Ranking is not available in this build', tone: 'text-text-muted' };
    case 'rejected':
      return { text: 'This run was not accepted.', tone: 'text-danger' };
  }
}

const order: JudgeKind[] = ['perfect', 'great', 'good', 'miss'];

export function ResultsCard({
  grade,
  score,
  points,
  accuracy,
  maxCombo,
  counts,
  newBest,
  xp,
  achievements = [],
  rank,
  autoFocusRetry = false,
  announce = true,
  onRetry,
  onLeaderboard,
  leaderboardDisabledReason,
  onBack,
}: ResultsCardProps) {
  const max = Math.max(1, ...order.map((k) => counts[k]));
  const rt = rankText(rank);
  const say = useAnnounce();
  const summary = `Grade ${grade}, ${score} out of 100${newBest ? ', new best' : ''}`;
  useEffect(() => {
    if (announce) say(summary);
  }, [announce, say, summary]);

  // R retries; B or Escape goes back. Ignored while typing or with a modifier held.
  const handlers = useRef({ onRetry, onBack });
  handlers.current = { onRetry, onBack };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      const k = e.key.toLowerCase();
      if (k === 'r' && handlers.current.onRetry) {
        e.preventDefault();
        handlers.current.onRetry();
      } else if ((k === 'b' || k === 'escape') && handlers.current.onBack) {
        e.preventDefault();
        handlers.current.onBack();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    <section
      aria-label="Results"
      className="flex w-full max-w-[720px] flex-col gap-6 rounded-lg border border-border bg-surface-raised p-6 shadow-pop"
    >
      <div className="flex flex-wrap items-center gap-6">
        <div className="relative">
          <GradeBadge grade={grade} size="xl" />
          {grade === 'S' ? (
            <Sparkles aria-hidden="true" size={24} className="absolute -right-2 top-2 text-grade-s motion-safe:animate-pulse" />
          ) : null}
        </div>
        <div className="flex flex-col gap-1">
          <p className="text-display tabular-nums text-text">
            {score}
            <span className="text-lg text-text-muted"> / 100</span>
          </p>
          <p className="text-base text-text-muted tabular-nums">{points.toLocaleString('en-US')} points</p>
          {newBest ? (
            <span className="inline-flex w-fit items-center gap-1 rounded-pill bg-grade-s px-3 py-0.5 text-xs font-bold text-on-note">
              New best
            </span>
          ) : (
            <span className="text-xs text-text-muted">Not your best this time</span>
          )}
        </div>
        <dl className="ml-auto grid grid-cols-2 gap-x-6 gap-y-1 text-sm">
          <dt className="text-text-muted">Accuracy</dt>
          <dd className="text-right text-text tabular-nums">{accuracy.toFixed(1)}%</dd>
          <dt className="text-text-muted">Max combo</dt>
          <dd className="text-right text-text tabular-nums">{maxCombo}</dd>
        </dl>
      </div>

      <ul aria-label="Judgments" className="flex flex-col gap-2">
        {order.map((k) => (
          <li key={k} className="flex items-center gap-3 text-sm">
            <span className={cn('w-16 font-semibold uppercase tracking-[.06em] text-xs', judgeText[k])}>{judgeLabel[k]}</span>
            <span className="h-2 flex-1 overflow-hidden rounded-pill bg-surface">
              <span className={cn('block h-full rounded-pill', judgeBg[k])} style={{ width: `${(counts[k] / max) * 100}%` }} />
            </span>
            <span className="w-12 text-right text-text tabular-nums">{counts[k]}</span>
          </li>
        ))}
      </ul>

      <XpBar
        level={xp.level}
        progress={xp.progress}
        gain={xp.gain}
        gainLabel={xp.gainLabel}
        state={xp.levelUp ? 'levelUp' : 'gaining'}
      />

      {achievements.length > 0 ? (
        <ul aria-label="Achievements unlocked" className="flex flex-wrap gap-2">
          {achievements.map((a) => (
            <li key={a} className="inline-flex items-center gap-1 rounded-pill bg-surface px-3 py-1 text-xs text-grade-s">
              <Award {...icSm} />
              {a}
            </li>
          ))}
        </ul>
      ) : null}

      <p className={cn('text-sm', rt.tone)}>
        {rt.text}
        {rank.kind === 'rejected' ? (
          <>
            {' '}
            <button type="button" onClick={rank.onWhy} className="underline underline-offset-2 text-danger focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-bg outline-none rounded-sm">
              Why?
            </button>
          </>
        ) : null}
      </p>

      <div className="flex flex-wrap gap-3">
        <Button size="lg" autoFocus={autoFocusRetry} onPress={onRetry}>
          Retry <span className="text-xs">(R)</span>
        </Button>
        <Button size="lg" variant="secondary" onPress={onLeaderboard} isDisabled={!!leaderboardDisabledReason} aria-describedby={leaderboardDisabledReason ? "kt-lb-reason" : undefined}>
          Leaderboard
        </Button>
        <Button size="lg" variant="ghost" onPress={onBack}>
          Back to songs <span className="text-xs text-text-muted">(B)</span>
        </Button>
      {leaderboardDisabledReason ? (
        <p id="kt-lb-reason" className="-mt-3 text-xs text-text-muted">
          Leaderboard: {leaderboardDisabledReason}
        </p>
      ) : null}
      </div>
    </section>
  );
}
