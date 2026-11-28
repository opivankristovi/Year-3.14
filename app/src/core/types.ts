/**
 * The contract between the UI and the core. Screens import ONLY this file and `core/index.ts`.
 *
 * Today the implementation is `core/web/` (TypeScript: Web MIDI, Web Audio, IndexedDB) so the UI can be built
 * and tested in a browser. Later the Rust core (Tauri commands + events, see the README (Online features) "API")
 * implements the same interface and `core/index.ts` switches to it. No screen code may depend on which one runs.
 *
 * Time: all *Ms values are milliseconds. Song time (startMs, tMs) is at 100% speed from the song start.
 */

// ------------------------------------------------------------------ shared enums
export type Mode = 'melody' | 'rhythm' | 'performance'; // melody = waits for you (Practice); performance = ranked
export type Hand = 'left' | 'right' | 'both';
export type PartHand = 'left' | 'right' | 'background' | 'custom';
export type Judgment = 'perfect' | 'great' | 'good' | 'miss';
export type Grade = 'S' | 'A' | 'B' | 'C' | 'D';
export type SongSource = 'built_in' | 'folder' | 'opened_file' | 'recording';
export type SortKey = 'points' | 'title' | 'last_played' | 'play_count' | 'rating' | 'difficulty';

// ------------------------------------------------------------------ library
export interface SongGroup {
  id: string;
  name: string;
  tone: 'all' | 'one' | 'two' | 'three' | 'four' | 'five' | 'six' | 'seven' | 'eight';
  songCount: number;
  avgBest: number | null; // average best score 0-100 over songs played, null if none played
}

export interface SongSummary {
  id: string;
  source: SongSource;
  groupId: string | null;
  title: string;
  composer: string | null;
  arranger: string | null;
  tags: string[];
  durationMs: number;
  noteCount: number;
  difficulty: number | null; // 1-10 computed
  hidden: boolean;
  parseError: string | null;
  rating: number | null; // 0-5
  playCount: number;
  lastPlayedAt: number | null; // unix ms
  bestScore: number | null; // best over all modes/hands, 0-100
  bestGrade: Grade | null;
}

export interface LibraryQuery {
  groupId?: string | null; // null/undefined = all
  text?: string; // free text; supports prefixes composer: arranger: tag:
  sort: SortKey;
  dir: 'asc' | 'desc';
  includeHidden?: boolean;
}

/** Lowest and highest MIDI pitch a hand has to play (inclusive). */
export interface PitchRange {
  low: number;
  high: number;
}

/** The playable range of a song per hand choice; null when that hand has no notes. */
export interface SongRanges {
  both: PitchRange | null;
  left: PitchRange | null;
  right: PitchRange | null;
}

export interface SongPart {
  index: number;
  name: string | null;
  program: number; // GM 0-127 currently chosen
  defaultProgram: number;
  isDrums: boolean;
  noteCount: number;
  hand: PartHand;
  colour: string | null; // null = auto (by hand); 'hidden' = not drawn; otherwise a token name
  sounded: boolean;
  /** Hand 'custom' only (screen S06): how this part's notes split between the hands. Absent = split at middle C. */
  customSplit?: CustomSplit | null;
}

/** A pitch line that can change over time, plus per-note fixes. Notes are addressed by index in the part's start-sorted note list. */
export interface CustomSplit {
  /** From `fromMs` on, notes below `pitch` go left and the rest go right. Sorted by time. Before the first line it is middle C (60). */
  lines: { fromMs: number; pitch: number }[];
  /** Notes put in a hand regardless of the line, keyed by note index. */
  overrides: Record<string, 'left' | 'right'>;
}

/** One note of a part as the splitter shows it, at 100% speed. */
export interface PartNote {
  pitch: number;
  startMs: number;
  durMs: number;
  velocity: number;
}

export interface PedalSpan {
  startMs: number;
  endMs: number;
}

export interface PartNotes {
  notes: PartNote[];
  durationMs: number;
  bpm: number;
  beatsPerBar: number;
}

export interface ScannedFolder {
  id: string;
  path: string; // display path / name
  songCount: number;
  lastScanAt: number | null;
  missing: boolean;
}

export interface ProgressEntry {
  mode: Mode;
  hand: Hand;
  bestScore: number;
  bestGrade: Grade | null;
  updatedAt: number;
}

export interface Bookmark {
  id: string;
  songId: string;
  kind: 'bookmark' | 'loop';
  startMs: number;
  endMs: number | null;
  label: string | null;
}

// ------------------------------------------------------------------ play session
export interface SessionConfig {
  songId: string;
  mode: Mode;
  hand: Hand | 'watch';
  speedPct: number; // 25-150, step 5
  loop?: { startMs: number; endMs: number } | null;
  startAtMs?: number;
  /** Octave-shift every note outside the device profile's key range into it (per hand). The chart changes, so its chart hash does too: a folded chart has its own board. */
  fold?: boolean;
}

export interface ChartNote {
  id: number; // index in chart order
  pitch: number; // MIDI 0-127
  startMs: number;
  durMs: number;
  hand: 'left' | 'right' | 'background';
  finger: number | null; // 1-5
  velocity: number; // 1-127
}

export interface SessionInfo {
  sessionId: string;
  chartHash: string;
  songTitle: string;
  notes: ChartNote[]; // every visible note (player's + background), sorted by startMs
  playable: number; // count of notes the player must hit
  durationMs: number;
  bpm: number;
  barsMs: number[]; // bar-line times for drawing
  ranked: boolean; // performance/rhythm at 100% and hand chosen
  /** True when the notes were folded into the device range (SessionConfig.fold). */
  folded?: boolean;
  /** Sustain pedal (CC64) down/up spans at 100% speed, sorted by startMs. */
  pedals?: PedalSpan[];
  /** Estimated tonic pitch class (0-11, C=0) for Movable-Do and Scale degree labels. */
  tonic?: number;
}

export type SessionState = 'countdown' | 'playing' | 'paused' | 'waiting' | 'ended';

export type SessionEvent =
  | { type: 'state'; state: SessionState }
  | { type: 'judged'; noteId: number; judgment: Judgment; offsetMs: number; combo: number; multiplier: number; points: number; accuracy: number }
  | { type: 'wrong'; pitch: number }
  | { type: 'key'; pitch: number; down: boolean; byPlayer: boolean }
  | { type: 'waiting'; pitches: number[] } // melody mode: transport stopped until these are pressed
  | { type: 'comboBroken'; from: number }
  | { type: 'hold'; noteId: number; short: boolean; points: number } // Performance: released early, the note's points were halved; `points` is the new run total
  | { type: 'pedal'; down: boolean }
  | { type: 'ended'; result: SessionResult };

export interface SessionResult {
  sessionId: string;
  songId: string;
  chartHash: string;
  mode: Mode;
  hand: Hand | 'watch';
  speedPct: number;
  completed: boolean;
  score: number; // 0-100
  points: number;
  accuracy: number; // 0-100
  grade: Grade;
  maxCombo: number;
  counts: Record<Judgment, number>;
  wrongNotes: number;
  newBest: boolean;
  previousBest: number | null;
  xpGained: number;
  levelBefore: number;
  levelAfter: number;
  /** Fraction (0-1) of the way through the level before / after this run, for the XP bar. Absent on results saved before this field existed. */
  xpProgressBefore?: number;
  xpProgressAfter?: number;
  achievements: string[]; // keys unlocked by this run
  ranked: boolean;
  uploadState: 'local' | 'queued' | 'sent' | 'verified' | 'rejected' | 'flagged';
  /** What the server said about the run, once it answered. */
  uploadDetail?: { rank?: number; reason?: string; at: number };
}

/** One saved run as a list row (the profile screen, the leaderboard's "under review" note). */
export interface RecentRun {
  sessionId: string;
  songId: string;
  songTitle: string;
  chartHash: string;
  playedAt: number; // unix ms
  mode: Mode;
  hand: Hand | 'watch';
  speedPct: number;
  completed: boolean;
  score: number;
  points: number;
  grade: Grade;
  uploadState: SessionResult['uploadState'];
}

export interface Session {
  info: SessionInfo;
  /** Current song time in ms (at 100% speed). Call every animation frame; never keep your own clock. */
  now(): number;
  state(): SessionState;
  subscribe(listener: (e: SessionEvent) => void): () => void;
  start(): void; // begins the count-in (state 'countdown', now() runs from a negative time); the session switches to 'playing' by itself at song time 0
  pause(): void;
  resume(): void;
  seek(ms: number): void;
  setSpeed(pct: number): void;
  setLoop(loop: { startMs: number; endMs: number } | null): void;
  /** Click on every beat while playing (the count-in always clicks). */
  setMetronome(on: boolean): void;
  /** Virtual input from the on-screen keyboard / computer keys. MIDI input is wired inside the core. */
  noteOn(pitch: number, velocity?: number): void;
  noteOff(pitch: number): void;
  setPedal?(down: boolean): void;
  /** Finish (completed=false when quitting early). Resolves with the saved result. */
  end(completed: boolean): Promise<SessionResult>;
}

// ------------------------------------------------------------------ devices & audio
export interface MidiPort {
  id: string;
  name: string;
  kind: 'input' | 'output';
  connected: boolean;
}

export interface DeviceProfile {
  inputName: string | null; // null = computer keyboard / mouse only
  outputName: string | null; // null = built-in synth
  latencyOffsetMs: number;
  lowKey: number;
  highKey: number;
  keyLights: 'off' | 'note_out';
  calibratedAt: number | null;
}

export interface CalibrationResult {
  offsetMs: number;
  jitterMs: number;
  taps: number;
}

export interface SoundSet {
  id: string;
  name: string;
  builtin: boolean;
}

// ------------------------------------------------------------------ player, settings
export interface PlayerState {
  displayName: string | null;
  xp: number;
  level: number;
  xpIntoLevel: number;
  xpForLevel: number;
  achievements: { key: string; title: string; description: string; hidden: boolean; unlockedAt: number | null }[];
  signedIn: boolean;
}

export type UILanguage = 'en' | 'es' | 'fr' | 'de' | 'ja';

export interface RecordingNote {
  pitch: number;
  startMs: number;
  durMs: number;
  velocity: number;
}

export interface RecordingTrack {
  index: number;
  name: string;
  program: number;
  colour: string;
  hand: 'left' | 'right';
  muted: boolean;
  notes: RecordingNote[];
}

export interface RecordingDraft {
  id: string;
  name: string;
  bpm: number;
  beatsPerBar: number;
  snap: 'off' | '8th' | '16th';
  updatedAt: number;
  tracks: RecordingTrack[];
}

/** A free song as the packs screen shows it. */
export interface FreePackSong {
  id: string;
  title: string;
  composer: string;
  /** "1770-1827" or "traditional". */
  years: string;
  difficulty: number;
  bpm: number;
  summary: string;
  /** Why the composition is free to use (one line). */
  publicDomain: string;
  /** Already part of the app: nothing to download. */
  builtIn: boolean;
}

export interface FreePack {
  id: string;
  name: string;
  blurb: string;
  songs: FreePackSong[];
}

export interface PackProgress {
  done: number;
  total: number;
  title: string | null;
}

export interface PackResult {
  added: number;
  already: number;
  included: number;
  /** Of `added`: how many came from the copy inside the app because the download address could not be reached. */
  bundledCopies: number;
  cancelled: boolean;
  failed: { id: string; title: string; message: string }[];
  songIds: string[];
}

export interface Settings {
  labels: {
    keyLabels: 'none' | 'note' | 'solfege_fixed' | 'solfege_movable' | 'scale' | 'octave_c' | 'computer_keys';
    noteLabels: 'none' | 'finger' | 'note';
    onlyMyNotes: boolean;
  };
  display: {
    theme: 'default';
    uiScale: 90 | 100 | 125 | 150;
    showSheet: boolean;
    sheetSize?: 1 | 2 | 3;
    fallingNotes: boolean;
    zoom: 'full' | 'song' | 'device';
    hitEffect?: 'minimal' | 'sparks';
  };
  audio: { soundSetId: string; reverb: number; volume: number; metronome: boolean; lowLatency: boolean };
  shortcuts: Record<string, string>;
  language: UILanguage;
}

export interface LeaderboardEntry {
  rank: number;
  displayName: string;
  grade: Grade;
  points: number;
  accuracy: number;
  maxCombo: number;
  playedAt: number;
  isMe: boolean;
}

export interface DailyChallenge {
  day: string; // YYYY-MM-DD, UTC
  /** Leaderboard identity of today's chart (hand = both). */
  chartHash: string;
  mode: 'rhythm' | 'performance';
  /** The local song with this chart, or '' when this device does not have it. */
  songId: string;
  resetsAt: number; // unix ms
  bestToday: { score: number; grade: Grade } | null;
}

// ------------------------------------------------------------------ the core
export interface Core {
  library: {
    groups(): Promise<SongGroup[]>;
    list(q: LibraryQuery): Promise<SongSummary[]>;
    get(songId: string): Promise<SongSummary | null>;
    importFiles(files: File[]): Promise<{ added: number; failed: { name: string; error: string }[] }>;
    /** Desktop: imports a file handed over by the OS (association, Open with) by path. A song with the same content already in the library is reused, not duplicated. Throws on the web build or when the file cannot be read or parsed. */
    openPath(path: string): Promise<{ songId: string; added: boolean }>;
    folders(): Promise<ScannedFolder[]>;
    addFolder(): Promise<ScannedFolder | null>; // opens a picker; null if cancelled/unsupported. Desktop: the native picker, and the folder is stored by path
    removeFolder(folderId: string): Promise<void>;
    rescan(): Promise<{ added: number; updated: number; failed: number }>;
    setMeta(songId: string, meta: { rating?: number | null; hidden?: boolean }): Promise<void>;
    remove(songId: string): Promise<void>; // user songs only; built-ins are hidden instead
    parts(songId: string): Promise<SongPart[]>;
    saveParts(songId: string, parts: SongPart[]): Promise<void>;
    /** The notes of one part, sorted by start then pitch, with the song's tempo and length (for the S06 splitter). */
    partNotes(songId: string, partIndex: number): Promise<PartNotes>;
    progress(songId: string): Promise<ProgressEntry[]>;
    /** A saved run by id (the results screen). Null if there is none (for example a Watch run, which is not saved). */
    session(sessionId: string): Promise<SessionResult | null>;
    bookmarks(songId: string): Promise<Bookmark[]>;
    saveBookmark(b: Omit<Bookmark, 'id'> & { id?: string }): Promise<Bookmark>;
    deleteBookmark(id: string): Promise<void>;
    /** The leaderboard identity of a song with a hand choice, exactly as a session computes it. Null if the song is unknown or has no notes for that hand. */
    chartHash(songId: string, hand: Hand): Promise<string | null>;
    /** The local song (and hand) whose chart has this hash, or null when this device does not have it. */
    songByChartHash(hash: string): Promise<{ song: SongSummary; hand: Hand } | null>;
    /** Saved runs, newest first (Watch runs are never saved). */
    recentSessions(limit: number): Promise<RecentRun[]>;
    /** The pitch range each hand plays, for these songs (an unreadable song is left out). Used for "Fits my keyboard". */
    songRanges(songIds: string[]): Promise<Record<string, SongRanges>>;
  };
  preview: {
    start(songId: string): Promise<void>;
    stop(): void;
    playing(): string | null;
    subscribe(listener: (songId: string | null) => void): () => void;
  };
  session: {
    start(cfg: SessionConfig): Promise<Session>;
  };
  devices: {
    ports(): Promise<MidiPort[]>;
    midiAvailable(): boolean;
    profile(): Promise<DeviceProfile>;
    saveProfile(p: Partial<DeviceProfile>): Promise<DeviceProfile>;
    subscribe(listener: (ports: MidiPort[]) => void): () => void;
    /** Raw input stream for screens outside a session (calibration, device test, free play). */
    onInput(listener: (e: { pitch: number; velocity: number; down: boolean; t: number }) => void): () => void;
    /** Sustain pedal (CC64) stream from the selected MIDI input. */
    onPedal?(listener: (e: { down: boolean; t: number }) => void): () => void;
    calibrate(taps: number[], beats: number[]): CalibrationResult; // pure: from tap and beat times
  };
  audio: {
    soundSets(): Promise<SoundSet[]>;
    noteOn(pitch: number, velocity?: number, program?: number): void;
    noteOff(pitch: number): void;
    setPedal?(down: boolean): void;
    click(accent: boolean, atTimeMs?: number): void; // metronome / calibration
    resume(): Promise<void>; // browsers need a gesture before audio
    state?(): 'suspended' | 'running' | 'closed' | 'interrupted';
    onStateChange?(listener: (s: 'suspended' | 'running' | 'closed' | 'interrupted') => void): () => void;
    /** Delay from scheduling a sound to hearing it (output + base latency), ms. Callers that time against heard sound add this. */
    outputLatencyMs(): number;
  };
  player: {
    get(): Promise<PlayerState>;
    subscribe(listener: (p: PlayerState) => void): () => void;
  };
  settings: {
    get(): Promise<Settings>;
    set(patch: Partial<Settings>): Promise<Settings>;
  };
  online: {
    /** True when the online service is configured in this build and the network is up. */
    available(): boolean;
    /** True when VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY were set at build time. */
    configured(): boolean;
    /** Top 50 (plus your own row when you rank within the top 100). Throws an error carrying an OnlineErrorCode: not_configured, offline, unknown. */
    leaderboard(chartHash: string, mode: Mode): Promise<LeaderboardEntry[]>;
    daily(): Promise<DailyChallenge | null>;
    /** The signed-in account, or null when signed out or not configured. */
    account(): Promise<OnlineAccount | null>;
    /** Leaves the page for Discord (PKCE). Resolves only if the redirect could not start. */
    signInWithDiscord(): Promise<void>;
    signInWithEmail(email: string): Promise<{ sent: true }>;
    /** Finishes a sign-in from the full callback URL (the `#/auth/callback` route). Throws an OnlineError on failure. */
    completeAuth(callbackUrl: string): Promise<OnlineAccount>;
    /** everywhere = also end the sessions on other devices. Queued runs stay queued. */
    signOut(everywhere: boolean): Promise<void>;
    /** Throws name_taken / invalid_name. */
    rename(name: string): Promise<OnlineAccount>;
    /** Deletes the server account and its runs. Local data is untouched. */
    deleteAccount(): Promise<void>;
    /** Reports a player or run for moderation. Requires sign-in. */
    report(args: { targetUserId?: string; targetRunId?: string; reason: ReportReason; note?: string }): Promise<void>;
    subscribe(listener: (e: OnlineEvent) => void): () => void;
    outbox(): Promise<OutboxStatus>;
    /** Sends queued runs now. `force` ignores the retry back-off (the "Send now" button). */
    sync(opts?: { force?: boolean }): Promise<SyncSummary>;
  };
  recorder?: {
    loadDraft(): Promise<RecordingDraft | null>;
    saveDraft(draft: RecordingDraft): Promise<void>;
    clearDraft(): Promise<void>;
    saveSong(draft: RecordingDraft): Promise<{ songId: string }>;
    exportMidiBytes(draft: RecordingDraft): Uint8Array;
  };
  /** Free song packs (screen S19). */
  store?: {
    packs(): FreePack[];
    /** Ids of pack songs that are in the library now (built-ins always are). */
    installed(): Promise<Set<string>>;
    /** Adds one song. Throws an Error with a message a player can read. */
    install(songId: string): Promise<{ songId: string }>;
    /** Downloads (desktop) or unpacks (browser) every song of a pack that is not in the library yet. Never throws for a single song: read `failed`. */
    installPack(packId: string, o?: { onProgress?(p: PackProgress): void; signal?: AbortSignal }): Promise<PackResult>;
    preview(songId: string): Promise<void>;
  };
}

export interface OnlineAccount {
  userId: string;
  displayName: string;
  level: number;
  xp: number;
  steamLinked: boolean;
  email: string | null;
}

export type OnlineEvent = { type: 'account'; account: OnlineAccount | null } | { type: 'outbox'; status: OutboxStatus };

export interface OutboxStatus {
  queued: number;
  lastSyncAt: number | null;
  lastError: string | null;
}

export interface SyncSummary {
  sent: number;
  verified: number;
  rejected: number;
  flagged: number;
}

export type ReportReason = 'cheating' | 'offensive_name' | 'other';

/** Errors thrown by `core.online` carry one of these in `code` (read it with `onlineErrorCode`). */
export type OnlineErrorCode =
  | 'not_configured'
  | 'offline'
  | 'signed_out'
  | 'rate_limited'
  | 'invalid_email'
  | 'invalid_name'
  | 'name_taken'
  | 'auth_failed'
  | 'sign_out_partial'
  | 'invalid_report'
  | 'unknown';
