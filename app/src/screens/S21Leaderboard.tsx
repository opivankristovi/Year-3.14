import { useEffect, useState } from 'react';
import { useParams, useSearch } from 'wouter';
import { Play } from 'lucide-react';
import { core, type Hand, type Mode, type SongSummary } from '../core';
import { Button, TabBar } from '../components';
import { decodeParam, navigate } from '../shell/hashRouter';
import { ChartBoard } from './ChartBoard';

const handName: Record<Hand, string> = { both: 'Both hands', left: 'Left hand', right: 'Right hand' };

/** S21: the board for one chart. Route /leaderboard/:chartHash?mode=rhythm|performance. */
export default function LeaderboardScreen() {
  const { chartHash: rawChartHash } = useParams<{ chartHash: string }>();
  const chartHash = decodeParam(rawChartHash);
  const wanted = new URLSearchParams(useSearch()).get('mode');
  const [local, setLocal] = useState<{ song: SongSummary; hand: Hand } | null | undefined>(undefined);

  useEffect(() => {
    let live = true;
    setLocal(undefined);
    core.library.songByChartHash(chartHash).then(
      (r) => live && setLocal(r),
      () => live && setLocal(null),
    );
    return () => {
      live = false;
    };
  }, [chartHash]);

  const board = (mode: Mode) => <ChartBoard chartHash={chartHash} mode={mode} caption={`${mode === 'rhythm' ? 'Rhythm' : 'Performance'} leaderboard`} />;

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 p-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="break-words text-xl font-semibold text-text" aria-busy={local === undefined || undefined}>
            {local === undefined ? 'Loading...' : (local?.song.title ?? 'Unknown song on this device')}
          </h2>
          <p className="text-sm text-text-muted">
            {local ? handName[local.hand] : 'This chart is not in your library, but you can still see its board.'}
          </p>
        </div>
        {local ? (
          <Button icon={Play} onPress={() => navigate(`/song/${encodeURIComponent(local.song.id)}/setup?preset=ranked`)}>
            Play this song
          </Button>
        ) : null}
      </header>
      <TabBar
        label="Leaderboard mode"
        defaultSelectedKey={wanted === 'rhythm' ? 'rhythm' : 'performance'}
        tabs={[
          { id: 'rhythm', label: 'Rhythm', content: board('rhythm') },
          { id: 'performance', label: 'Performance', content: board('performance') },
        ]}
      />
    </div>
  );
}
