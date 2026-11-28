import { useEffect, useState, type ReactNode } from 'react';
import {
  Award,
  Flame,
  FolderPlus,
  Music,
  Play as PlayIcon,
  Search as SearchIcon,
  Settings,
  Star as StarIcon,
  Trophy,
  Volume2,
  Wifi,
  WifiOff,
  Zap,
  Usb,
  Pause,
  Repeat,
  Trash2,
  Pencil,
  Copy,
} from 'lucide-react';
import {
  AchievementTile,
  Breadcrumb,
  Button,
  CalibrationTapper,
  DailyChallengeCard,
  DeviceList,
  DialogBody,
  Dialog,
  DifficultyPips,
  EmptyState,
  GamepadHint,
  GradeBadge,
  GroupTile,
  HandPicker,
  Hud,
  IconButton,
  JudgmentText,
  Keyboard,
  LeaderboardTable,
  LiveAnnouncer,
  MenuButton,
  MenuList,
  ModePicker,
  NoteHighwayPreview,
  PopoverMenu,
  ResultsCard,
  SearchField,
  Skeleton,
  Slider,
  SongList,
  SortBar,
  SpeedStepper,
  StarRating,
  TabBar,
  TextField,
  Toast,
  ToastProvider,
  Toggle,
  XpBar,
  useToasts,
  type CalibrationState,
  type HandChoice,
  type LeaderboardRow,
  type PlayMode,
  type Song,
  type SortDir,
  type SortKey,
  type ToastKind,
  type KeyMark,
  type PreviewNote,
} from '../components';

/* ------------------------------------------------------------------ helpers */

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="rounded-lg border border-border bg-surface p-6 shadow-card">
      <h2 id={id} className="mb-6 text-xl text-text">
        {title}
      </h2>
      <div className="flex flex-col gap-8">{children}</div>
    </section>
  );
}

function Specimen({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) {
  return (
    <div className={wide ? 'w-full min-w-0' : 'flex min-w-0 flex-col gap-2'}>
      <h3 className="mb-2 text-xs font-medium uppercase tracking-[.06em] text-text-muted">{label}</h3>
      {children}
    </div>
  );
}

function Row({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-3">{children}</div>;
}

/* ---------------------------------------------------------------- foundations */

const colourTokens = [
  'bg', 'surface', 'surface-raised', 'border', 'border-input', 'text', 'text-muted', 'accent', 'on-accent',
  'danger', 'success', 'warning', 'on-status', 'highway-bg', 'highway-lane', 'hand-left', 'hand-right',
  'hand-background', 'on-note', 'key-white', 'key-black', 'on-key-white', 'on-key-black', 'judge-perfect',
  'judge-great', 'judge-good', 'judge-miss', 'grade-s', 'xp',
];

function Swatch({ name }: { name: string }) {
  const [value, setValue] = useState('');
  useEffect(() => {
    setValue(getComputedStyle(document.documentElement).getPropertyValue(`--kt-color-${name}`).trim());
  }, [name]);
  return (
    <li className="flex items-center gap-3 rounded-md border border-border p-2">
      <span
        aria-hidden="true"
        className="size-10 shrink-0 rounded-md border border-border-input"
        style={{ background: `var(--kt-color-${name})` }}
      />
      <span className="min-w-0 text-xs">
        <span className="block truncate text-text">{name}</span>
        <span className="block font-mono text-text-muted">{value}</span>
      </span>
    </li>
  );
}

const typeScale = [
  { cls: 'text-xs', name: 'xs · 12/16', sample: 'Quiet label text' },
  { cls: 'text-sm', name: 'sm · 14/20', sample: 'Body and controls in dense lists' },
  { cls: 'text-base', name: 'base · 16/24', sample: 'Default reading size for paragraphs' },
  { cls: 'text-lg', name: 'lg · 20/28', sample: 'Menu items and card titles' },
  { cls: 'text-xl', name: 'xl · 28/34', sample: 'Section headings' },
  { cls: 'text-display', name: 'display · 40/44', sample: 'Big numbers' },
  { cls: 'text-hud', name: 'hud · 56/56', sample: '128' },
  { cls: 'text-grade', name: 'grade · 120/120', sample: 'A' },
];

function Foundations() {
  const [rm, setRm] = useState(false);
  useEffect(() => {
    const q = window.matchMedia('(prefers-reduced-motion: reduce)');
    setRm(q.matches);
    const on = (e: MediaQueryListEvent) => setRm(e.matches);
    q.addEventListener('change', on);
    return () => q.removeEventListener('change', on);
  }, []);
  return (
    <>
      <Section id="colour" title="Colour roles">
        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {colourTokens.map((n) => (
            <Swatch key={n} name={n} />
          ))}
        </ul>
      </Section>
      <Section id="type" title="Type scale">
        <ul className="flex flex-col gap-3">
          {typeScale.map((t) => (
            <li key={t.cls} className="flex items-baseline gap-6 border-b border-border pb-3">
              <span className="w-36 shrink-0 font-mono text-xs text-text-muted">{t.name}</span>
              <span className={`${t.cls} text-text tabular-nums`}>{t.sample}</span>
            </li>
          ))}
        </ul>
      </Section>
      <Section id="space" title="Spacing, radius, shadow">
        <Specimen label="Spacing (4px base)">
          <div className="flex flex-col gap-1">
            {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => (
              <div key={n} className="flex items-center gap-3 text-xs text-text-muted">
                <span className="w-16 font-mono">space-{n}</span>
                <span className="h-3 rounded-sm bg-accent" style={{ width: `var(--kt-space-${n})` }} />
              </div>
            ))}
          </div>
        </Specimen>
        <Specimen label="Radius">
          <Row>
            {(['rounded-sm', 'rounded-md', 'rounded-lg', 'rounded-pill'] as const).map((r) => (
              <div key={r} className={`flex h-16 w-28 items-center justify-center border border-border-input bg-surface-raised font-mono text-xs text-text-muted ${r}`}>
                {r.replace('rounded-', '')}
              </div>
            ))}
          </Row>
        </Specimen>
        <Specimen label="Shadow">
          <Row>
            {(['shadow-card', 'shadow-pop', 'shadow-glow'] as const).map((s) => (
              <div key={s} className={`flex h-16 w-28 items-center justify-center rounded-md bg-surface-raised font-mono text-xs text-accent ${s}`}>
                <span className="text-text-muted">{s.replace('shadow-', '')}</span>
              </div>
            ))}
          </Row>
        </Specimen>
      </Section>
      <Section id="motion" title="Reduced motion">
        <p className="max-w-prose text-sm text-text-muted">
          Under <code className="font-mono text-text">prefers-reduced-motion</code>, scale, shake and glow
          animations are off and only opacity changes. Durations from the motion tokens collapse to 0 ms. Your
          system is currently set to:{' '}
          <strong className="text-text">{rm ? 'reduce motion' : 'allow motion'}</strong>.
        </p>
      </Section>
    </>
  );
}

/* ----------------------------------------------------------------- demo data */

const songs: Song[] = [
  { id: 's1', title: 'Moonlit Walk', composer: 'A. Ferreira', arranger: 'Easy arr.', difficulty: 3, kind: 'catalogue', bestGrade: 'A', bestScore: 91, rating: 4 },
  { id: 's2', title: 'River Etude in E minor', composer: 'L. Okonkwo', difficulty: 7, kind: 'catalogue', bestGrade: 'S', bestScore: 99, rating: 5 },
  { id: 's3', title: 'My Recording 14', composer: 'You', difficulty: 5, kind: 'user', bestGrade: 'C', bestScore: 62, rating: 2 },
  { id: 's5', title: 'broken_file.mid', composer: 'Unknown', difficulty: 1, kind: 'broken', error: 'Could not read track 2: unexpected end of file.' },
];

const lbRows: LeaderboardRow[] = [
  { rank: 1, player: 'Marisol', grade: 'S', points: 184200, accuracy: 99.2, maxCombo: 412, date: '12 Nov' },
  { rank: 2, player: 'Tobias', grade: 'S', points: 181050, accuracy: 98.7, maxCombo: 398, date: '9 Nov' },
  { rank: 3, player: 'Anneke', grade: 'A', points: 170310, accuracy: 96.1, maxCombo: 301, date: '14 Nov' },
  { rank: 4, player: 'Wen', grade: 'A', points: 166700, accuracy: 95.4, maxCombo: 288, date: '2 Nov' },
  { rank: 5, player: 'Suspect42', grade: 'S', points: 999999, accuracy: 100, maxCombo: 999, date: '1 Nov', flagged: true },
];
const you: LeaderboardRow = { rank: 37, player: 'You', grade: 'B', points: 121480, accuracy: 88.9, maxCombo: 143, date: 'Today' };

const highwayNotes: PreviewNote[] = [
  { midi: 48, y: 150, length: 70, hand: 'left', finger: 5 },
  { midi: 55, y: 150, length: 46, hand: 'left', finger: 1 },
  { midi: 52, y: 60, length: 30, hand: 'left', finger: 3, inWindow: false },
  { midi: 60, y: 200, length: 36, hand: 'right', finger: 1 },
  { midi: 64, y: 118, length: 36, hand: 'right', finger: 3 },
  { midi: 67, y: 40, length: 36, hand: 'right', finger: 5, inWindow: true },
  { midi: 61, y: 0, length: 30, hand: 'right', finger: 2, inWindow: true },
  { midi: 72, y: 190, length: 56, hand: 'background' },
  { midi: 43, y: 90, length: 40, hand: 'background' },
];

const keyStates: Record<number, KeyMark> = {
  48: { state: 'idle' },
  50: { state: 'target', hand: 'left' },
  52: { state: 'target', hand: 'right' },
  53: { state: 'pressed', hand: 'left' },
  55: { state: 'pressed', hand: 'right' },
  56: { state: 'pressed' },
  57: { state: 'correct' },
  59: { state: 'wrong' },
  61: { state: 'wrong' },
  62: { state: 'target', hand: 'right' },
};

/* ------------------------------------------------------------------- toasts */

function ToastDemo() {
  const { push } = useToasts();
  const kinds: { kind: ToastKind; title: string; body: string }[] = [
    { kind: 'info', title: 'Library updated', body: 'Found 3 new files.' },
    { kind: 'success', title: 'Recording saved', body: 'Added to Favourites.' },
    { kind: 'warning', title: 'Low latency not available', body: 'Using the safe audio mode.' },
    { kind: 'danger', title: 'Keyboard disconnected', body: 'The song is paused.' },
    { kind: 'achievement', title: 'First hundred', body: 'Reached a 100 combo.' },
    { kind: 'level-up', title: 'Level 13', body: 'New songs are unlocked.' },
  ];
  return (
    <>
      <Specimen label="Static (all six kinds; text is announced by the live announcer: danger assertive, others polite)">
        <div className="flex flex-wrap gap-3">
          {kinds.map((k) => (
            <Toast key={k.kind} {...k} onDismiss={() => {}} />
          ))}
        </div>
      </Specimen>
      <Specimen label="Queue hook: push toasts (4 s, achievement 6 s, hover or focus pauses)">
        <Row>
          {kinds.map((k) => (
            <Button key={k.kind} size="sm" variant="secondary" onPress={() => push(k)}>
              {k.kind}
            </Button>
          ))}
        </Row>
      </Specimen>
    </>
  );
}

/* --------------------------------------------------------------------- page */

function Components() {
  const [q, setQ] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('title');
  const [dir, setDir] = useState<SortDir>('asc');
  const [selected, setSelected] = useState<string | null>('s2');
  const [previewId, setPreviewId] = useState<string | null>('s2');
  const [hudBreak, setHudBreak] = useState(0);
  const [xpKey, setXpKey] = useState(0);
  const [mode, setMode] = useState<PlayMode>('performance');
  const [hand, setHand] = useState<HandChoice>('both');
  const [speed, setSpeed] = useState(75);
  const [speed2, setSpeed2] = useState(100);
  const [rating, setRating] = useState(3);
  const [pressed, setPressed] = useState(true);
  const [toggle, setToggle] = useState(true);
  const [dlg, setDlg] = useState<null | 'confirm' | 'destructive' | 'form'>(null);
  const [submitting, setSubmitting] = useState(false);
  const [nudge, setNudge] = useState(0);
  const [judgeKey, setJudgeKey] = useState(0);
  const [hudCombo, setHudCombo] = useState(42);
  const listSongs = songs.map((s) => ({ ...s, previewing: s.id === previewId }));
  const [input, setInput] = useState<'gamepad' | 'keyboard'>('gamepad');
  const [cal, setCal] = useState<CalibrationState>('running');

  return (
    <>
      <Section id="buttons" title="Button and IconButton">
        <Specimen label="Variants (md)">
          <Row>
            <Button variant="primary">Play song</Button>
            <Button variant="secondary">Save copy</Button>
            <Button variant="ghost">Skip</Button>
            <Button variant="danger">Delete song</Button>
          </Row>
        </Specimen>
        <Specimen label="Sizes sm 32, md 40, lg 48">
          <Row>
            <Button size="sm" icon={PlayIcon}>Small</Button>
            <Button size="md" icon={PlayIcon}>Medium</Button>
            <Button size="lg" icon={PlayIcon}>Large</Button>
          </Row>
        </Specimen>
        <Specimen label="Disabled and loading (label kept, aria-busy)">
          <Row>
            <Button isDisabled>Disabled</Button>
            <Button variant="secondary" isDisabled>Disabled</Button>
            <Button loading>Saving</Button>
            <Button variant="secondary" loading>Saving</Button>
            <Button variant="danger" loading>Deleting</Button>
          </Row>
        </Specimen>
        <Specimen label="IconButton: ghost 40, toolbar 32, toggle (aria-pressed), disabled">
          <Row>
            <IconButton icon={Settings} aria-label="Settings" />
            <IconButton icon={Volume2} aria-label="Volume" variant="toolbar" />
            <IconButton icon={Repeat} aria-label="Loop section" variant="toggle" pressed={pressed} onPressedChange={setPressed} />
            <IconButton icon={Pause} aria-label="Pause (uncontrolled)" variant="toggle" defaultPressed={false} />
            <IconButton icon={Settings} aria-label="Settings, unavailable" isDisabled />
          </Row>
        </Specimen>
      </Section>

      <Section id="nav" title="MenuButton, Breadcrumb, GroupTile">
        <Specimen label="MenuButton list: default, featured, disabled (arrow keys move)">
          <MenuList label="Main menu">
            <MenuButton label="Play a song" subLabel="Pick from your library" icon={Music} />
            <MenuButton label="Daily challenge" subLabel="New song every day" icon={Flame} variant="featured" />
            <MenuButton label="Add a folder" icon={FolderPlus} isDisabled />
          </MenuList>
        </Specimen>
        <Specimen label="Breadcrumb: root and nested">
          <div className="flex flex-col gap-2">
            <Breadcrumb items={[{ id: 'root', label: 'All songs' }]} />
            <Breadcrumb
              items={[
                { id: 'root', label: 'All songs' },
                { id: 'g', label: 'Classical' },
                { id: 'sg', label: 'Études' },
              ]}
            />
          </div>
        </Specimen>
        <Specimen label="GroupTile: All songs plus eight tones (the last one is empty)">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <GroupTile name="All songs" songCount={248} averageBest={64} tone="all" />
            <GroupTile name="Classical" songCount={52} averageBest={81} tone="one" />
            <GroupTile name="Film themes" songCount={31} averageBest={47} tone="two" />
            <GroupTile name="Jazz standards" songCount={18} averageBest={72} tone="three" />
            <GroupTile name="Ragtime" songCount={9} averageBest={90} tone="four" />
            <GroupTile name="Étude practice" songCount={14} averageBest={35} tone="five" />
            <GroupTile name="Holiday" songCount={22} averageBest={58} tone="six" />
            <GroupTile name="Warm-ups" songCount={12} averageBest={66} tone="seven" />
            <GroupTile name="New group" songCount={0} averageBest={0} tone="eight" />
          </div>
        </Specimen>
      </Section>

      <Section id="library" title="Library: SearchField, SortBar, SongRow, ratings">
        <Specimen label="SearchField (press / to focus): empty with tag hint, and with text">
          <div className="grid max-w-3xl gap-3 sm:grid-cols-2">
            <SearchField value={q} onChange={setQ} tagHint="composer:" resultCount={q ? 3 : 248} enableShortcut />
            <SearchField value="river" onChange={() => {}} />
          </div>
        </Specimen>
        <Specimen label="SortBar: six keys, asc/desc">
          <SortBar sortKey={sortKey} direction={dir} onChange={(k, d) => { setSortKey(k); setDir(d); }} />
        </Specimen>
        <Specimen label="SongRow: catalogue, previewing, user file, broken (arrows move, Enter opens, Space toggles preview)" wide>
          <SongList
            songs={listSongs}
            selectedId={selected}
            onSelect={setSelected}
            onTogglePreview={(id) => {
              const s = songs.find((x) => x.id === id);
              if (!s || s.kind === 'broken') return;
              setPreviewId((cur) => (cur === id ? null : id));
            }}
          />
        </Specimen>
        <Specimen label="StarRating: read-only 0 to 5, then editable (arrow keys)">
          <Row>
            {[0, 1, 3, 5].map((n) => (
              <StarRating key={n} value={n} />
            ))}
            <StarRating value={rating} onChange={setRating} />
          </Row>
        </Specimen>
        <Specimen label="DifficultyPips 1 to 10">
          <Row>
            {[1, 2, 5, 7, 10].map((n) => (
              <span key={n} className="flex items-center gap-2 text-xs text-text-muted tabular-nums">
                {n} <DifficultyPips value={n} />
              </span>
            ))}
          </Row>
        </Specimen>
        <Specimen label="GradeBadge sm and xl">
          <Row>
            {(['S', 'A', 'B', 'C', 'D'] as const).map((g) => (
              <GradeBadge key={g} grade={g} />
            ))}
          </Row>
          <Row>
            {(['S', 'A', 'B', 'C', 'D'] as const).map((g) => (
              <GradeBadge key={g} grade={g} size="xl" />
            ))}
          </Row>
        </Specimen>
      </Section>

      <Section id="setup" title="Play setup: ModePicker, HandPicker, SpeedStepper">
        <Specimen label="ModePicker (Performance selected; second example has Performance locked)">
          <div className="flex flex-col gap-4">
            <ModePicker value={mode} onChange={setMode} />
            <ModePicker value="practice" onChange={() => {}} locked={['performance']} />
          </div>
        </Specimen>
        <Specimen label="HandPicker (Left unavailable with a reason)">
          <HandPicker value={hand} onChange={setHand} unavailable={{ left: 'No left-hand part in this song' }} />
        </Specimen>
        <Specimen label="SpeedStepper: 75% in a ranked mode shows the chip; 100% does not">
          <div className="flex flex-wrap gap-8">
            <SpeedStepper value={speed} onChange={setSpeed} ranked />
            <SpeedStepper value={speed2} onChange={setSpeed2} ranked />
            <SpeedStepper value={25} onChange={() => {}} />
          </div>
        </Specimen>
      </Section>

      <Section id="controls" title="Toggle, Slider, TabBar, PopoverMenu, TextField">
        <Specimen label="Toggle: off, on, disabled on, disabled off">
          <Row>
            <Toggle label="Metronome" isSelected={toggle} onChange={setToggle} />
            <Toggle label="Show note names" defaultSelected={false} />
            <Toggle label="Sound on hit" defaultSelected isDisabled />
            <Toggle label="Cloud sync" isDisabled />
          </Row>
        </Specimen>
        <Specimen label="Slider with units in aria-valuetext: volume %, zoom %, latency ms, disabled">
          <div className="grid gap-4 sm:grid-cols-2">
            <Slider label="Volume" defaultValue={0.6} minValue={0} maxValue={1} step={0.01} formatOptions={{ style: 'percent' }} />
            <Slider label="Zoom" defaultValue={100} minValue={50} maxValue={200} step={5} formatOptions={{ style: 'unit', unit: 'percent' }} />
            <Slider label="Latency nudge" defaultValue={3} minValue={-20} maxValue={20} step={1} formatOptions={{ style: 'unit', unit: 'millisecond', unitDisplay: 'short', signDisplay: 'exceptZero' }} />
            <Slider label="Reverb (unavailable)" defaultValue={0.3} minValue={0} maxValue={1} step={0.01} formatOptions={{ style: 'percent' }} isDisabled />
          </div>
        </Specimen>
        <Specimen label="TabBar">
          <TabBar
            label="Song detail"
            tabs={[
              { id: 'detail', label: 'Details', content: 'Best scores per mode and hand appear here.' },
              { id: 'lb', label: 'Leaderboard', content: 'Top runs for this chart appear here.' },
              { id: 'notes', label: 'Notes', content: 'Your private notes about this song.' },
            ]}
          />
        </Specimen>
        <Specimen label="PopoverMenu: labelled trigger and icon-only trigger">
          <Row>
            <PopoverMenu
              label="Song options"
              items={[
                { id: 'rename', label: 'Rename', icon: Pencil },
                { id: 'copy', label: 'Duplicate', icon: Copy },
                { id: 'del', label: 'Delete', icon: Trash2, destructive: true },
                { id: 'off', label: 'Share (offline)', icon: Wifi, isDisabled: true },
              ]}
            />
            <PopoverMenu
              ariaLabel="Display options"
              triggerIcon={Settings}
              items={[
                { id: 'a', label: 'Show note names' },
                { id: 'b', label: 'Show finger numbers' },
              ]}
            />
          </Row>
        </Specimen>
        <Specimen label="TextField: default, error, disabled">
          <div className="grid max-w-3xl gap-4 sm:grid-cols-3">
            <TextField label="Display name" defaultValue="Marisol" description="Shown on leaderboards." />
            <TextField label="Recording name" defaultValue="" isInvalid errorMessage="Give the recording a name." />
            <TextField label="Email" defaultValue="player@example.com" isDisabled />
          </div>
        </Specimen>
      </Section>

      <Section id="dialogs" title="Dialog and Toast">
        <Specimen label="Dialog bodies: confirm, destructive, form (submitting + error)">
          <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
            <DialogBody title="Leave this song?" description="Your progress on this run will not be saved." confirmLabel="Leave" />
            <DialogBody variant="destructive" title="Delete Moonlit Walk?" description="This removes the song from your library. The file on disk stays." confirmLabel="Delete song" />
            <DialogBody variant="form" title="Save recording" confirmLabel="Save" submitting error="Could not reach the server. Try again.">
              <TextField label="Recording name" defaultValue="Evening practice" />
            </DialogBody>
          </div>
        </Specimen>
        <Specimen label="Live modals (focus trap, Escape cancels, focus returns)">
          <Row>
            <Button variant="secondary" onPress={() => setDlg('confirm')}>Open confirm</Button>
            <Button variant="secondary" onPress={() => setDlg('destructive')}>Open destructive</Button>
            <Button variant="secondary" onPress={() => setDlg('form')}>Open form</Button>
          </Row>
          <Dialog isOpen={dlg === 'confirm'} onOpenChange={(o) => !o && setDlg(null)} title="Leave this song?" description="Your progress on this run will not be saved." confirmLabel="Leave" onConfirm={() => setDlg(null)} />
          <Dialog isOpen={dlg === 'destructive'} onOpenChange={(o) => !o && setDlg(null)} variant="destructive" title="Delete Moonlit Walk?" description="This removes the song from your library." confirmLabel="Delete song" onConfirm={() => setDlg(null)} />
          <Dialog
            isOpen={dlg === 'form'}
            onOpenChange={(o) => !o && setDlg(null)}
            variant="form"
            title="Save recording"
            submitting={submitting}
            confirmLabel="Save"
            onConfirm={() => {
              setSubmitting(true);
              window.setTimeout(() => { setSubmitting(false); setDlg(null); }, 1200);
            }}
          >
            <TextField label="Recording name" defaultValue="Evening practice" autoFocus />
          </Dialog>
        </Specimen>
        <ToastDemo />
      </Section>

      <Section id="hud" title="In play: JudgmentText, Hud, XpBar">
        <Specimen label="JudgmentText: four kinds, plus Early and Late (replay animates appear, hold, fade)">
          <Row>
            <JudgmentText kind="perfect" />
            <JudgmentText kind="great" timing="early" />
            <JudgmentText kind="good" timing="late" />
            <JudgmentText kind="miss" />
            <div className="flex h-12 w-28 items-center justify-center rounded-md bg-highway-bg">
              <JudgmentText kind="perfect" animate playKey={judgeKey} />
            </div>
            <Button size="sm" variant="secondary" onPress={() => setJudgeKey((k) => k + 1)}>Replay</Button>
          </Row>
        </Specimen>
        <Specimen label="Hud: combo 0 (hidden), 12, 100 milestone pop, broken from 37 (shake and fade), practice">
          <Row>
            <Hud score={1240} combo={0} multiplier={1} accuracy={100} progress={0.08} />
            <Hud score={18420} combo={hudCombo} multiplier={2} accuracy={97.4} progress={0.35} milestone={hudCombo % 50 === 0} />
            <Hud score={90210} combo={100} multiplier={4} accuracy={98.8} progress={0.7} milestone />
            <Hud key={hudBreak} score={41200} combo={0} multiplier={1} accuracy={91.3} progress={0.5} broken brokenFrom={37} />
            <Hud score={5200} combo={0} multiplier={1} accuracy={100} progress={0.2} mode="practice" waitingFor="C4" />
          </Row>
          <Row>
            <Button size="sm" variant="secondary" onPress={() => setHudCombo((c) => c + 1)}>Combo +1 ({hudCombo})</Button>
            <Button size="sm" variant="secondary" onPress={() => setHudCombo(50)}>Jump to 50</Button>
            <Button size="sm" variant="ghost" onPress={() => setHudCombo(9)}>Below 10</Button>
            <Button size="sm" variant="secondary" onPress={() => setHudBreak((k) => k + 1)}>Replay break</Button>
          </Row>
        </Specimen>
        <Specimen label="XpBar: idle, gaining, level up (fills over the slow motion duration)" wide>
          <div className="flex max-w-xl flex-col gap-3">
            <XpBar level={12} progress={0.4} />
            <XpBar key={`g${xpKey}`} level={12} progress={0.4} gain={0.25} gainLabel="+120 XP" state="gaining" />
            <XpBar key={`l${xpKey}`} level={13} progress={0.1} gain={0.5} gainLabel="+340 XP" state="levelUp" />
            <div>
              <Button size="sm" variant="secondary" onPress={() => setXpKey((k) => k + 1)}>Replay</Button>
            </div>
          </div>
        </Specimen>
      </Section>

      <Section id="keys" title="Keyboard and NoteHighwayPreview">
        <Specimen label="Keyboard: C3 to C5 with idle, target (L/R), pressed (L/R/none), correct, wrong; note labels" wide>
          <Keyboard from={48} to={72} states={keyStates} labels="note" height={150} />
        </Specimen>
        <Specimen label="Keyboard: small range with solfège and computer-key mapping" wide>
          <div className="max-w-md">
            <Keyboard
              from={60}
              to={71}
              labels="solfege"
              height={120}
              computerKeys={{ 60: 'A', 62: 'S', 64: 'D', 65: 'F', 67: 'G', 69: 'H', 71: 'J' }}
            />
          </div>
        </Specimen>
        <Specimen label="NoteHighwayPreview (static mock): left, right, background notes with finger numbers, notes in the hit window" wide>
          <NoteHighwayPreview from={48} to={72} notes={highwayNotes} />
        </Specimen>
      </Section>

      <Section id="results" title="Results, Leaderboard, Achievements">
        <Specimen label="ResultsCard: S new best, ranked" wide>
          <ResultsCard
            grade="S"
            score={99}
            points={184200}
            accuracy={99.2}
            maxCombo={412}
            counts={{ perfect: 380, great: 24, good: 6, miss: 2 }}
            newBest
            xp={{ level: 13, progress: 0.1, gain: 0.3, gainLabel: '+340 XP', levelUp: true }}
            achievements={['Flawless finish', 'Night owl']}
            rank={{ kind: 'ranked', position: 12, total: 480 }}
          />
        </Specimen>
        <div className="grid gap-6 xl:grid-cols-2">
          <Specimen label="ResultsCard: not improved, unranked at 75% speed">
            <ResultsCard
              grade="B"
              score={78}
              points={92100}
              accuracy={88.1}
              maxCombo={96}
              counts={{ perfect: 120, great: 80, good: 40, miss: 17 }}
              xp={{ level: 12, progress: 0.4, gain: 0.1, gainLabel: '+60 XP' }}
              rank={{ kind: 'unranked', speed: 75 }}
              announce={false}
            />
          </Specimen>
          <Specimen label="ResultsCard: rejected run">
            <ResultsCard
              grade="A"
              score={91}
              points={160300}
              accuracy={95.0}
              maxCombo={210}
              counts={{ perfect: 200, great: 60, good: 12, miss: 4 }}
              newBest
              xp={{ level: 12, progress: 0.4, gain: 0.2, gainLabel: '+120 XP' }}
              rank={{ kind: 'rejected' }}
              announce={false}
            />
          </Specimen>
        </div>
        <div className="grid gap-6 xl:grid-cols-3">
          {([
            ['uploading', { kind: 'uploading' }],
            ['signed out', { kind: 'signedOut' }],
            ['queued', { kind: 'queued' }],
          ] as const).map(([name, rank]) => (
            <Specimen key={name} label={`ResultsCard rank line: ${name}`}>
              <ResultsCard
                grade="C"
                score={64}
                points={70400}
                accuracy={80.2}
                maxCombo={58}
                counts={{ perfect: 90, great: 70, good: 50, miss: 30 }}
                xp={{ level: 12, progress: 0.4, gain: 0.05, gainLabel: '+30 XP' }}
                rank={rank}
                announce={false}
              />
            </Specimen>
          ))}
        </div>
        <Specimen label="LeaderboardTable: ready with your row pinned (one flagged run hidden, with a note)" wide>
          <LeaderboardTable state="ready" rows={lbRows} yourRow={you} />
        </Specimen>
        <div className="grid gap-6 lg:grid-cols-2">
          <Specimen label="Loading (skeleton rows)"><LeaderboardTable state="loading" /></Specimen>
          <Specimen label="Signed out"><LeaderboardTable state="signedOut" rows={lbRows.slice(0, 2)} /></Specimen>
          <Specimen label="Empty"><LeaderboardTable state="empty" /></Specimen>
          <Specimen label="Offline"><LeaderboardTable state="offline" /></Specimen>
        </div>
        <Specimen label="AchievementTile: unlocked, newly unlocked (glow), locked, hidden">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <AchievementTile state="unlocked" title="First steps" date="3 Nov" icon={Award} />
            <AchievementTile state="unlocked" newlyUnlocked title="Flawless finish" date="Today" icon={StarIcon} />
            <AchievementTile state="locked" title="Marathon" description="Play for 10 hours in total." icon={Zap} />
            <AchievementTile state="hidden" title="Secret" icon={Award} />
          </div>
        </Specimen>
      </Section>

      <Section id="calibration" title="Calibration, Daily challenge, Devices">
        <Specimen label="CalibrationTapper (visual states, driven by props)">
          <Row>
            {(['idle', 'running', 'done', 'highJitter', 'noDevice'] as const).map((s) => (
              <Button key={s} size="sm" variant={cal === s ? 'primary' : 'secondary'} onPress={() => setCal(s)}>
                {s}
              </Button>
            ))}
          </Row>
          <div className="mt-3 flex flex-wrap gap-4">
            <CalibrationTapper
              state={cal}
              beat={6}
              offsetMs={cal === 'done' || cal === 'highJitter' ? 24 : undefined}
              jitterMs={cal === 'done' ? 4 : cal === 'highJitter' ? 22 : undefined}
              nudge={nudge}
              onNudge={setNudge}
            />
          </div>
        </Specimen>
        <Specimen label="DailyChallengeCard: not played, played, offline, loading">
          <div className="flex flex-wrap gap-4">
            <DailyChallengeCard state="notPlayed" song="Moonlit Walk" difficulty={4} resetsIn="6 h 12 min" />
            <DailyChallengeCard state="played" song="River Etude in E minor" difficulty={7} resetsIn="2 h 40 min" bestGrade="A" bestScore={91} />
            <DailyChallengeCard state="offline" />
            <DailyChallengeCard state="loading" />
          </div>
        </Specimen>
        <Specimen label="DeviceList: connected (with activity) and none found">
          <div className="grid gap-4 lg:grid-cols-2">
            <DeviceList
              devices={[
                { id: 'a', name: 'Studio 88 Keyboard', direction: 'input', active: true },
                { id: 'b', name: 'Studio 88 Keyboard', direction: 'output' },
                { id: 'c', name: 'Pocket Synth', direction: 'input', disconnected: true },
              ]}
            />
            <DeviceList devices={[]} />
          </div>
        </Specimen>
      </Section>

      <Section id="empty" title="EmptyState, Skeleton, GamepadHint">
        <Specimen label="EmptyState: no songs, no results, no runs, offline, no device">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <EmptyState icon={FolderPlus} title="Add a folder of MIDI files to start" action={<Button icon={FolderPlus}>Add folder</Button>} />
            <EmptyState icon={SearchIcon} title="No songs match your search" description="Try a shorter word or clear the filters." />
            <EmptyState icon={Trophy} title="No runs yet" description="Play a song to see your best runs here." />
            <EmptyState icon={WifiOff} title="You are offline" description="Local songs still work." />
            <EmptyState icon={Usb} title="No keyboard found" description="Connect a keyboard by USB, or play with your computer keys." />
          </div>
        </Specimen>
        <Specimen label="Skeleton: row, tile, table row">
          <div className="flex max-w-xl flex-col gap-3">
            <Skeleton variant="row" />
            <Skeleton variant="tile" />
            <Skeleton variant="table-row" />
          </div>
        </Specimen>
        <Specimen label="GamepadHint: gamepad glyphs and keyboard glyphs">
          <div className="flex flex-col gap-3">
            <Row>
              <Button size="sm" variant="secondary" onPress={() => setInput(input === 'gamepad' ? 'keyboard' : 'gamepad')}>
                Last input: {input}
              </Button>
            </Row>
            <GamepadHint
              input={input}
              items={[
                { pad: 'A', key: 'Enter', label: 'Select' },
                { pad: 'B', key: 'Esc', label: 'Back' },
                { pad: 'Y', key: 'R', label: 'Retry' },
              ]}
            />
          </div>
        </Specimen>
      </Section>
    </>
  );
}

export function DesignPage() {
  return (
    <LiveAnnouncer>
    <ToastProvider>
      <div className="min-h-screen bg-bg text-text">
        <header className="border-b border-border bg-surface px-6 py-4">
          <p className="text-xs uppercase tracking-[.06em] text-text-muted">Design page</p>
          <h1 className="text-display text-text">Year-3.14 primitives</h1>
          <p className="mt-1 max-w-prose text-sm text-text-muted">
            Every component in its variants and states. Tab through the page to check focus rings.
          </p>
        </header>
        <main className="mx-auto flex max-w-[1280px] flex-col gap-6 p-6">
          <Foundations />
          <Components />
        </main>
      </div>
    </ToastProvider>
    </LiveAnnouncer>
  );
}
