import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useSearch } from 'wouter';
import { Dialog, Heading, Modal, ModalOverlay } from 'react-aria-components';
import { MonitorX, Volume2 } from 'lucide-react';
import {
  core,
  type Bookmark,
  type DeviceProfile,
  type Hand,
  type Judgment,
  type Mode,
  type Session,
  type SessionEvent,
  type SessionState,
  type Settings,
} from '../core';
import {
  Button,
  ControlBar,
  EmptyState,
  HelpOverlay,
  Hud,
  JudgmentText,
  Keyboard,
  SheetMusic,
  Skeleton,
  Timeline,
  useAnnounce,
  useAutoHide,
  useToasts,
  cn,
  type KeyLabelMode,
  type KeyMark,
  type LabelMode,
  type ZoomMode,
} from '../components';
import { Highway, type NoteLabels } from '../play/highway';
import { isRestricted, keyboardOf } from '../play/fit';
import { KEY_OFFSETS, MAX_BASE, MIN_BASE, computerKeyLabels, defaultBase, formatPitches, isPlayableNote, keyboardRange } from '../play/helpers';
import { decodeParam, navigate } from '../shell/hashRouter';

interface Cfg {
  songId: string;
  mode: Mode;
  hand: Hand | 'watch';
  speedPct: number;
  /** "?fold=1": play the chart folded into the keyboard range from the Devices screen. */
  fold: boolean;
}

const MODES: Mode[] = ['melody', 'rhythm', 'performance'];
const HANDS = ['left', 'right', 'both', 'watch'];

function parseCfg(songId: string, q: URLSearchParams): Cfg {
  const mode = q.get('mode') as Mode;
  const hand = q.get('hand') ?? 'both';
  const speed = Number(q.get('speed') ?? 100);
  return {
    songId,
    mode: MODES.includes(mode) ? mode : 'melody',
    hand: (HANDS.includes(hand) ? hand : 'both') as Cfg['hand'],
    speedPct: Number.isFinite(speed) ? Math.max(25, Math.min(150, speed)) : 100,
    fold: q.get('fold') === '1',
  };
}

const overlayOpen = () => !!document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]');
const isTyping = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName));
const isNoteKeyEvent = (e: KeyboardEvent) => e.key.toLowerCase() in KEY_OFFSETS && !e.ctrlKey && !e.metaKey && !e.altKey;
const timingOf = (j: Judgment, offsetMs: number): 'early' | 'late' | undefined =>
  j === 'perfect' || j === 'miss' ? undefined : offsetMs < -15 ? 'early' : offsetMs > 15 ? 'late' : undefined;

type Boot =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; session: Session; settings: Settings; profile: DeviceProfile; bookmarks: Bookmark[] };

/** S07: full-bleed play screen. Query: ?mode=melody|rhythm|performance&hand=left|right|both|watch&speed=25..150 (dev: &autoplay=1). */
export default function PlayScreen() {
  const { songId: rawSongId } = useParams<{ songId: string }>();
  const songId = decodeParam(rawSongId);
  const search = useSearch();
  const cfg = useMemo(() => parseCfg(songId, new URLSearchParams(search)), [songId, search]);
  const autoplay = import.meta.env.DEV && new URLSearchParams(search).get('autoplay') === '1';
  const [boot, setBoot] = useState<Boot>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    let made: Session | null = null;
    setBoot({ status: 'loading' });
    void (async () => {
      try {
        const [session, settings, profile, bookmarks] = await Promise.all([
          core.session.start({ songId: cfg.songId, mode: cfg.mode, hand: cfg.hand, speedPct: cfg.speedPct, fold: cfg.fold }),
          core.settings.get(),
          core.devices.profile(),
          core.library.bookmarks(cfg.songId),
        ]);
        made = session;
        if (cancelled) {
          void session.end(false);
          return;
        }
        setBoot({ status: 'ready', session, settings, profile, bookmarks: bookmarks.filter((b) => b.kind === 'bookmark') });
      } catch (e) {
        if (!cancelled) setBoot({ status: 'error', message: e instanceof Error ? e.message : 'The song could not be started' });
      }
    })();
    return () => {
      cancelled = true;
      if (made && made.state() !== 'ended') void made.end(false);
    };
  }, [cfg, attempt]);

  if (boot.status === 'loading') {
    return (
      <main className="flex h-screen flex-col items-center justify-center gap-4 bg-highway-bg p-6" aria-busy="true" aria-label="Loading song">
        <h1 className="sr-only">Loading song</h1>
        <div className="w-64">
          <Skeleton variant="tile" />
        </div>
      </main>
    );
  }
  if (boot.status === 'error') {
    return (
      <main className="flex h-screen items-center justify-center bg-highway-bg p-6">
        <h1 className="sr-only">This song cannot be played</h1>
        <EmptyState
          icon={MonitorX}
          title="This song cannot be played"
          description={boot.message}
          action={
            <div className="flex gap-2">
              <Button variant="secondary" onPress={() => navigate(`/song/${encodeURIComponent(songId)}/setup`)}>
                Song setup
              </Button>
              <Button onPress={() => navigate(`/songs?song=${encodeURIComponent(songId)}`)}>Back to songs</Button>
            </div>
          }
        />
      </main>
    );
  }
  return (
    <Stage
      key={boot.session.info.sessionId}
      session={boot.session}
      cfg={cfg}
      settings={boot.settings}
      profile={boot.profile}
      initialBookmarks={boot.bookmarks}
      autoplay={autoplay}
      onRestart={() => setAttempt((n) => n + 1)}
    />
  );
}

interface StageProps {
  session: Session;
  cfg: Cfg;
  settings: Settings;
  profile: DeviceProfile;
  initialBookmarks: Bookmark[];
  autoplay: boolean;
  onRestart: () => void;
}

function Stage({ session, cfg, settings, profile, initialBookmarks, autoplay, onRestart }: StageProps) {
  const { info } = session;
  const toasts = useToasts();
  const announce = useAnnounce();
  const watching = cfg.hand === 'watch';
  const host = useRef<HTMLDivElement>(null);
  const highway = useRef<Highway | null>(null);

  const [sessionState, setSessionState] = useState<SessionState>(session.state());
  const [gfxError, setGfxError] = useState<string | null>(null);
  const [kbHeight, setKbHeight] = useState(() => Math.max(96, Math.round(window.innerHeight * 0.18)));
  const [hud, setHud] = useState({ points: 0, combo: 0, multiplier: 1, accuracy: 0, milestone: false, broken: false, brokenFrom: 0 });
  const [judgment, setJudgment] = useState<{ kind: Judgment; timing?: 'early' | 'late'; n: number } | null>(null);
  const [waitingFor, setWaitingFor] = useState('');
  const [countdown, setCountdown] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const [keyStates, setKeyStates] = useState<Record<number, KeyMark>>({});
  const [labels, setLabels] = useState(settings.labels);
  const [speed, setSpeed] = useState(cfg.speedPct);
  const [metronome, setMetronome] = useState(settings.audio.metronome);
  const [loop, setLoop] = useState<{ start: number | null; end: number | null; on: boolean }>({ start: null, end: null, on: false });
  const [bookmarks, setBookmarks] = useState(initialBookmarks);
  const [menuOpen, setMenuOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [audioSuspended, setAudioSuspended] = useState(() => core.audio.state?.() === 'suspended');
  const [pedalDown, setPedalDown] = useState(false);
  const [showSheet, setShowSheet] = useState(settings.display.showSheet);
  const [sheetSize, setSheetSize] = useState<1 | 2 | 3>(settings.display.sheetSize ?? 2);
  const [fallingNotes, setFallingNotes] = useState(settings.display.fallingNotes);
  const [base, setBase] = useState(() => defaultBase(info.notes.filter((n) => isPlayableNote(n, cfg.hand))));

  // dev-only render counter: the stage must not re-render once per frame
  useEffect(() => {
    if (import.meta.env.DEV) {
      const w = window as unknown as { __ks?: { renders: number; session: Session } };
      w.__ks ??= { renders: 0, session };
      w.__ks.session = session;
      w.__ks.renders++;
    }
  });

  // Zoom (control bar). "My keyboard" needs a keyboard: a connected input, or a size other than the full 88 saved in Devices.
  const deviceKeys = profile.inputName || isRestricted(keyboardOf(profile)) ? profile.highKey - profile.lowKey + 1 : null;
  const [zoomPref, setZoomPref] = useState<ZoomMode>(settings.display.zoom);
  const zoom: ZoomMode = zoomPref === 'device' && !deviceKeys ? 'song' : zoomPref;
  const [narrow, setNarrow] = useState(() => window.matchMedia('(max-width: 767px)').matches);
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 767px)');
    const on = () => setNarrow(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  // One range feeds both the keyboard and the highway, so notes always fall on their keys.
  const range = useMemo(() => keyboardRange(zoom, info.notes, { from: profile.lowKey, to: profile.highKey }, narrow), [zoom, info.notes, profile, narrow]);
  useEffect(() => highway.current?.setRange(range.from, range.to), [range]);
  const changeZoom = (z: ZoomMode) => {
    setZoomPref(z);
    void core.settings.set({ display: { ...settings.display, zoom: z } });
  };
  const updateDisplay = useCallback(
    (patch: Partial<Settings['display']>) => {
      if (patch.showSheet !== undefined) setShowSheet(patch.showSheet);
      if (patch.sheetSize !== undefined) setSheetSize(patch.sheetSize);
      if (patch.fallingNotes !== undefined) setFallingNotes(patch.fallingNotes);
      void core.settings.set({ display: { ...settings.display, ...patch } });
    },
    [settings.display],
  );
  const handOf = useMemo(() => {
    const m = new Map<number, 'left' | 'right'>();
    for (const n of info.notes) if (isPlayableNote(n, cfg.hand) && n.hand !== 'background' && !m.has(n.pitch)) m.set(n.pitch, n.hand);
    return m;
  }, [info.notes, cfg.hand]);
  const playable = useMemo(() => info.notes.filter((n) => isPlayableNote(n, cfg.hand)), [info.notes, cfg.hand]);
  const notesOutside = useMemo(() => playable.filter((n) => n.pitch < range.from || n.pitch > range.to).length, [playable, range]);

  const marks = useRef({
    pressed: new Map<number, boolean>(),
    waitingHeld: new Set<number>(),
    flash: new Map<number, 'correct' | 'wrong'>(),
    target: new Map<number, 'left' | 'right' | undefined>(),
  });
  const timers = useRef(new Set<number>());
  const judged = useRef(new Set<number>());
  const rebuild = useCallback(() => {
    const out: Record<number, KeyMark> = {};
    const m = marks.current;
    m.target.forEach((h, p) => (out[p] = { state: 'target', hand: h }));
    m.waitingHeld.forEach((p) => (out[p] = { state: 'pressed', hand: handOf.get(p) }));
    m.pressed.forEach((byPlayer, p) => (out[p] = { state: 'pressed', hand: byPlayer ? handOf.get(p) : undefined }));
    m.flash.forEach((f, p) => (out[p] = { state: f, hand: handOf.get(p) }));
    setKeyStates(out);
  }, [handOf]);
  const later = useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(() => {
      timers.current.delete(id);
      fn();
    }, ms);
    timers.current.add(id);
  }, []);

  const wantPaused = useRef(false);
  const leaving = useRef(false);

  /* ---------------------------------------------------------------- highway + start */
  const noteLabels: NoteLabels =
    labels.noteLabels === 'none'
      ? 'none'
      : labels.keyLabels === 'solfege_fixed'
        ? 'solfege_fixed'
        : labels.keyLabels === 'solfege_movable'
          ? 'solfege_movable'
          : labels.keyLabels === 'scale'
            ? 'scale'
            : labels.keyLabels === 'octave_c'
              ? 'octave_c'
              : labels.keyLabels === 'note' || labels.noteLabels === 'note'
                ? 'note'
                : 'finger';
  useEffect(() => {
    let cancelled = false;
    let hw: Highway | null = null;
    void core.audio.resume().catch(() => undefined);
    Highway.create({
      host: host.current!,
      session,
      from: range.from,
      to: range.to,
      isPlayable: (n) => isPlayableNote(n, cfg.hand),
      labels: noteLabels,
      tonic: info.tonic,
      hitEffect: settings.display.hitEffect ?? 'sparks',
    })
      .then((h) => {
        if (cancelled) {
          h.destroy();
          return;
        }
        hw = h;
        highway.current = h;
        session.start();
        if (wantPaused.current) session.pause();
      })
      .catch((e) => !cancelled && setGfxError(e instanceof Error ? e.message : 'Graphics could not start'));
    return () => {
      cancelled = true;
      hw?.destroy();
      highway.current = null;
    };
    // The highway is built once per session; labels are changed through setLabels below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session]);
  useEffect(() => highway.current?.setLabels(noteLabels), [noteLabels]);

  useEffect(() => {
    const onResize = () => setKbHeight(Math.max(96, Math.round(window.innerHeight * 0.18)));
    window.addEventListener('resize', onResize);
    const wake = () => void core.audio.resume().catch(() => undefined);
    window.addEventListener('pointerdown', wake);
    window.addEventListener('keydown', wake);
    const offAudio = core.audio.onStateChange?.((st) => setAudioSuspended(st === 'suspended'));
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('pointerdown', wake);
      window.removeEventListener('keydown', wake);
      offAudio?.();
      timers.current.forEach((t) => window.clearTimeout(t));
    };
  }, []);

  /* ---------------------------------------------------------------- session events */
  useEffect(() => {
    return session.subscribe((e: SessionEvent) => {
      const m = marks.current;
      switch (e.type) {
        case 'state':
          setSessionState(e.state);
          if (e.state === 'paused') announce('Paused');
          if (e.state !== 'waiting') {
            setWaitingFor('');
            if (m.waitingHeld.size) {
              m.waitingHeld.clear();
              rebuild();
            }
          }
          break;
        case 'judged': {
          judged.current.add(e.noteId);
          setHud((h) => ({ ...h, points: e.points, combo: e.combo, multiplier: e.multiplier, accuracy: e.accuracy, milestone: e.combo > 0 && e.combo % 50 === 0 }));
          setJudgment((j) => ({ kind: e.judgment, timing: timingOf(e.judgment, e.offsetMs), n: (j?.n ?? 0) + 1 }));
          if (e.judgment !== 'miss') {
            const p = info.notes[e.noteId]!.pitch;
            if (stateRef.current === 'waiting') m.waitingHeld.add(p);
            m.flash.set(p, 'correct');
            rebuild();
            later(() => {
              if (m.flash.get(p) === 'correct') m.flash.delete(p);
              rebuild();
            }, 220);
          }
          break;
        }
        case 'pedal':
          setPedalDown(e.down);
          break;
        case 'wrong':
          m.flash.set(e.pitch, 'wrong');
          rebuild();
          later(() => {
            if (m.flash.get(e.pitch) === 'wrong') m.flash.delete(e.pitch);
            rebuild();
          }, 150);
          break;
        case 'key':
          if (e.down) m.pressed.set(e.pitch, e.byPlayer);
          else m.pressed.delete(e.pitch);
          rebuild();
          break;
        case 'waiting':
          setWaitingFor(formatPitches(e.pitches));
          break;
        case 'comboBroken':
          setHud((h) => ({ ...h, broken: true, brokenFrom: e.from }));
          later(() => setHud((h) => ({ ...h, broken: false })), 650);
          break;
        case 'hold':
          setHud((h) => ({ ...h, points: e.points }));
          break;
        case 'ended':
          if (!e.result.completed || leaving.current) break;
          if (watching) {
            toasts.push({ kind: 'info', title: 'Finished watching' });
            navigate(`/song/${encodeURIComponent(cfg.songId)}/setup`);
          } else navigate(`/results/${encodeURIComponent(e.result.sessionId)}`);
          break;
      }
    });
  }, [session, info.notes, rebuild, later, announce, toasts, watching, cfg.songId]);

  /* ---------------------------------------------------------------- slow UI state (never per frame) */
  useEffect(() => {
    const beatMs = 60000 / info.bpm;
    const id = window.setInterval(() => {
      const t = session.now();
      setProgress(Math.max(0, Math.min(1, t / info.durationMs)));
      if (session.state() === 'countdown' && t < 0) {
        const n = Math.ceil(-t / beatMs - 1e-6);
        setCountdown(n > 3 ? 'Get ready' : String(n));
      } else setCountdown((c) => (c === null ? c : null));
    }, 100);
    return () => window.clearInterval(id);
  }, [session, info]);

  // Target dots on the keyboard: what is about to be played, plus the Practice waiting set.
  useEffect(() => {
    let sig = '';
    const id = window.setInterval(() => {
      if (watching) return;
      const st = session.state();
      if (st === 'paused' || st === 'ended') return;
      const t = session.now();
      const m = marks.current;
      const next = new Map<number, 'left' | 'right' | undefined>();
      const ahead = cfg.mode === 'melody' ? 700 : 450;
      let lo = 0;
      let hi = playable.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (playable[mid]!.startMs < t - 80) lo = mid + 1;
        else hi = mid;
      }
      for (let i = lo; i < playable.length && playable[i]!.startMs <= t + ahead; i++) {
        const n = playable[i]!;
        if (judged.current.has(n.id)) {
          if (t < n.startMs - 250) judged.current.delete(n.id);
          else continue;
        }
        if (cfg.mode === 'melody' && st !== 'waiting' && n.startMs > t + 700) break;
        next.set(n.pitch, n.hand === 'background' ? undefined : n.hand);
        if (cfg.mode === 'melody' && next.size >= 8) break;
      }
      const s = [...next].map(([p, h]) => `${p}${h ?? ''}`).join(',');
      if (s === sig) return;
      sig = s;
      m.target = next;
      rebuild();
    }, 80);
    return () => window.clearInterval(id);
  }, [session, playable, rebuild, watching, cfg.mode]);

  /* ---------------------------------------------------------------- devices */
  useEffect(() => {
    let had = false;
    return core.devices.subscribe((ports) => {
      if (!profile.inputName) return;
      const present = ports.some((p) => p.kind === 'input' && p.connected && p.name === profile.inputName);
      if (present) had = true;
      else if (had) {
        had = false;
        session.pause();
        toasts.push({ kind: 'warning', title: 'Keyboard disconnected', body: 'The song is paused. Plug it back in, then press Space.' });
      }
    });
  }, [session, profile.inputName, toasts]);

  /* ---------------------------------------------------------------- transport helpers */
  const pausedByUi = useRef<'menu' | 'help' | null>(null);
  const stateRef = useRef(sessionState);
  stateRef.current = sessionState;

  const togglePause = useCallback(() => {
    if (!highway.current) {
      wantPaused.current = !wantPaused.current;
      setSessionState(wantPaused.current ? 'paused' : 'countdown');
      return;
    }
    if (stateRef.current === 'paused') session.resume();
    else session.pause();
  }, [session]);
  const openMenu = useCallback(() => {
    if (stateRef.current === 'ended') return;
    if (!highway.current) {
      wantPaused.current = true;
      pausedByUi.current = 'menu';
    } else if (stateRef.current !== 'paused') {
      session.pause();
      pausedByUi.current = 'menu';
    }
    setMenuOpen(true);
  }, [session]);
  const closeMenu = useCallback(() => {
    setMenuOpen(false);
    if (pausedByUi.current === 'menu') {
      if (!highway.current) wantPaused.current = false;
      else session.resume();
    }
    pausedByUi.current = null;
  }, [session]);
  const openHelp = useCallback(() => {
    if (stateRef.current !== 'paused' && stateRef.current !== 'ended') {
      session.pause();
      pausedByUi.current = 'help';
    }
    setHelpOpen(true);
  }, [session]);
  const closeHelp = useCallback(() => {
    setHelpOpen(false);
    if (pausedByUi.current === 'help') session.resume();
    pausedByUi.current = null;
  }, [session]);
  const leave = useCallback(
    async (to: string) => {
      leaving.current = true;
      setMenuOpen(false);
      await session.end(false);
      navigate(to);
    },
    [session],
  );
  const changeSpeed = useCallback(
    (pct: number) => {
      const next = Math.max(25, Math.min(150, pct));
      session.setSpeed(next);
      setSpeed(next);
    },
    [session],
  );

  // Loop region to the session
  useEffect(() => {
    const ok = loop.on && loop.start !== null && loop.end !== null && loop.end > loop.start;
    session.setLoop(ok ? { startMs: loop.start!, endMs: loop.end! } : null);
  }, [session, loop]);

  /* ---------------------------------------------------------------- keyboard */
  const held = useRef(new Map<string, number>());
  const baseRef = useRef(base);
  baseRef.current = base;
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target) || overlayOpen()) return;
      const k = e.key;
      const target = e.target as HTMLElement | null;
      if (k === ' ') {
        if (target?.closest('button, a, [role="menuitem"], [role="radio"], [role="switch"]')) return;
        e.preventDefault();
        if (!e.repeat) togglePause();
        return;
      }
      if (k === 'Escape') {
        e.preventDefault();
        openMenu();
        return;
      }
      if (k === 'F1' || k === '?') {
        e.preventDefault();
        openHelp();
        return;
      }
      if (k === 'F2') {
        e.preventDefault();
        setShowSheet((cur) => {
          const next = !cur;
          void core.settings.set({ display: { ...settings.display, showSheet: next } });
          return next;
        });
        return;
      }
      if (k === 'F3') {
        e.preventDefault();
        setSheetSize((cur) => {
          const next = (cur === 3 ? 1 : cur + 1) as 1 | 2 | 3;
          void core.settings.set({ display: { ...settings.display, sheetSize: next } });
          return next;
        });
        return;
      }
      if (k === 'F5') {
        e.preventDefault();
        setFallingNotes((cur) => {
          const next = !cur;
          if (!next) setShowSheet(true);
          void core.settings.set({ display: { ...settings.display, fallingNotes: next, showSheet: !next ? true : settings.display.showSheet } });
          return next;
        });
        return;
      }
      if (k === '+' || k === '=') return void (e.preventDefault(), changeSpeed(speedRef.current + 5));
      if (k === '-' || k === '_') return void (e.preventDefault(), changeSpeed(speedRef.current - 5));
      if (k === 'PageUp' || k === 'PageDown') {
        e.preventDefault();
        const h = highway.current;
        if (h) h.setSpan(h.getSpan() + (k === 'PageUp' ? 500 : -500));
        return;
      }
      if ((k === 'ArrowLeft' || k === 'ArrowRight') && stateRef.current === 'paused') {
        if (target?.closest('[role="slider"]')) return;
        e.preventDefault();
        const bar = info.barsMs.length > 1 ? info.barsMs[1]! - info.barsMs[0]! : 2000;
        session.seek(Math.max(0, Math.min(info.durationMs, session.now() + (k === 'ArrowRight' ? bar : -bar))));
        return;
      }
      if (watching || e.repeat) return;
      const lower = k.toLowerCase();
      if (lower === 'z' || lower === 'x') {
        e.preventDefault();
        setBase((b) => Math.max(MIN_BASE, Math.min(MAX_BASE - 12, b + (lower === 'x' ? 12 : -12))));
        return;
      }
      const off = KEY_OFFSETS[lower];
      if (off === undefined) return;
      e.preventDefault();
      if (held.current.has(lower)) return;
      const pitch = baseRef.current + off;
      held.current.set(lower, pitch);
      session.noteOn(pitch, 90);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      const lower = e.key.toLowerCase();
      const pitch = held.current.get(lower);
      if (pitch === undefined) return;
      held.current.delete(lower);
      session.noteOff(pitch);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [session, info, watching, togglePause, openMenu, openHelp, changeSpeed]);
  const speedRef = useRef(speed);
  speedRef.current = speed;

  /* ---------------------------------------------------------------- dev autoplay */
  useEffect(() => {
    if (!autoplay || watching) return;
    let i = 0;
    let waitPitches: number[] = [];
    let waitHandled = false;
    const offs: { at: number; pitch: number }[] = [];
    const releasePitch = (pitch: number) => {
      for (let k = offs.length - 1; k >= 0; k--) {
        if (offs[k]!.pitch === pitch) offs.splice(k, 1);
      }
      session.noteOff(pitch);
    };
    const offSub = session.subscribe((e) => {
      if (e.type === 'waiting') {
        waitPitches = e.pitches;
        waitHandled = false;
      } else if (e.type === 'state' && e.state !== 'waiting') {
        waitPitches = [];
        waitHandled = false;
      }
    });
    const id = window.setInterval(() => {
      const t = session.now();
      const st = session.state();
      if (st === 'paused' || st === 'ended') return;
      if (st === 'waiting' && waitPitches.length && !waitHandled) {
        // Recover immediately if a frame stall caused Practice to enter wait just after i advanced.
        waitHandled = true;
        for (const p of waitPitches) {
          releasePitch(p);
          session.noteOn(p, 90);
          offs.push({ at: t + 45, pitch: p });
        }
        offs.sort((a, b) => a.at - b.at);
      }
      while (i < playable.length && playable[i]!.startMs <= t) {
        const n = playable[i++]!;
        releasePitch(n.pitch);
        session.noteOn(n.pitch, 90);
        offs.push({ at: n.startMs + Math.max(40, n.durMs * 0.92), pitch: n.pitch });
        offs.sort((a, b) => a.at - b.at);
      }
      while (offs.length && offs[0]!.at <= t) session.noteOff(offs.shift()!.pitch);
    }, 2);
    return () => {
      offSub();
      window.clearInterval(id);
    };
  }, [autoplay, watching, session, playable]);

  /* ---------------------------------------------------------------- render */
  const running = sessionState === 'playing' || sessionState === 'countdown';
  const { visible: barVisible, hold } = useAutoHide(running && !menuOpen && !helpOpen, isNoteKeyEvent);
  const showComputerKeys = !watching && (labels.keyLabels === 'computer_keys' || !profile.inputName);
  const keyLabelKind: KeyLabelMode =
    labels.keyLabels === 'note'
      ? 'note'
      : labels.keyLabels === 'solfege_fixed'
        ? 'solfege_fixed'
        : labels.keyLabels === 'solfege_movable'
          ? 'solfege_movable'
          : labels.keyLabels === 'scale'
            ? 'scale'
            : labels.keyLabels === 'octave_c'
              ? 'octave_c'
              : 'none';
  const labelMode: LabelMode =
    labels.keyLabels === 'computer_keys'
      ? 'keys'
      : labels.keyLabels === 'solfege_fixed'
        ? 'solfege_fixed'
        : labels.keyLabels === 'solfege_movable'
          ? 'solfege_movable'
          : labels.keyLabels === 'scale'
            ? 'scale'
            : labels.keyLabels === 'octave_c'
              ? 'octave_c'
              : labels.noteLabels === 'note'
                ? 'names'
                : labels.noteLabels === 'finger'
                  ? 'fingers'
                  : 'none';
  const setLabelMode = (m: LabelMode) => {
    const keyMap: Record<LabelMode, Settings['labels']['keyLabels']> = {
      fingers: 'none',
      names: 'note',
      solfege_fixed: 'solfege_fixed',
      solfege_movable: 'solfege_movable',
      scale: 'scale',
      octave_c: 'octave_c',
      keys: 'computer_keys',
      none: 'none',
    };
    const next: Settings['labels'] = {
      ...labels,
      noteLabels: m === 'names' ? 'note' : m === 'none' ? 'none' : 'finger',
      keyLabels: keyMap[m],
    };
    setLabels(next);
    void core.settings.set({ labels: next });
  };
  const loopRegion = loop.start !== null && loop.end !== null && loop.end > loop.start ? { startMs: loop.start, endMs: loop.end } : null;

  if (gfxError) {
    return (
      <main className="flex h-screen items-center justify-center bg-highway-bg p-6">
        <h1 className="sr-only">Graphics are not available</h1>
        <EmptyState
          icon={MonitorX}
          title="Graphics are not available"
          description={`The note display could not start (${gfxError}). Try updating your graphics driver or browser.`}
          action={<Button onPress={() => navigate(`/songs?song=${encodeURIComponent(cfg.songId)}`)}>Back to songs</Button>}
        />
      </main>
    );
  }

  return (
    <main data-session-id={info.sessionId} className="relative h-screen w-screen select-none overflow-hidden bg-highway-bg text-text">
      <h1 className="sr-only">{info.songTitle}</h1>
      <div
        ref={host}
        className={cn('absolute inset-x-0 top-0 bg-highway-bg', !fallingNotes && 'hidden')}
        style={{ bottom: kbHeight }}
      />
      {showSheet ? (
        <div
          className={cn('absolute inset-x-0 top-0 z-10', !fallingNotes && 'overflow-y-auto')}
          style={!fallingNotes ? { bottom: kbHeight } : undefined}
        >
          <SheetMusic
            notes={info.notes}
            barsMs={info.barsMs}
            durationMs={info.durationMs}
            bpm={info.bpm}
            tonic={info.tonic}
            size={sheetSize}
            fullScreen={!fallingNotes}
            getTime={() => session.now()}
            onSeek={(ms) => session.seek(ms)}
          />
        </div>
      ) : null}

      <Timeline
        durationMs={info.durationMs}
        barsMs={info.barsMs}
        getTime={() => session.now()}
        onSeek={(ms) => session.seek(ms)}
        bookmarks={bookmarks.map((b) => ({ id: b.id, ms: b.startMs, label: b.label }))}
        loop={loopRegion}
        loopOn={loop.on}
        onLoopChange={(l) => setLoop((s) => ({ ...s, start: l.startMs, end: l.endMs }))}
      />

      {!watching ? (
        <div className="pointer-events-none absolute right-4 top-6">
          <Hud
            score={hud.points}
            combo={hud.combo}
            multiplier={hud.multiplier}
            accuracy={hud.accuracy}
            progress={progress}
            mode={cfg.mode === 'melody' ? 'practice' : 'rhythm'}
            waitingFor={waitingFor}
            milestone={hud.milestone}
            broken={hud.broken}
            brokenFrom={hud.brokenFrom}
          />
        </div>
      ) : (
        <p className="absolute right-4 top-6 rounded-md bg-surface/80 px-3 py-1 text-sm text-text-muted">Watching: {info.songTitle}</p>
      )}

      {judgment && !watching ? (
        <div aria-hidden="true" className="pointer-events-none absolute left-1/2 -translate-x-1/2" style={{ bottom: kbHeight + 72 }}>
          <JudgmentText kind={judgment.kind} timing={judgment.timing} animate playKey={judgment.n} />
        </div>
      ) : null}

      {countdown ? (
        <div role="status" className="pointer-events-none absolute inset-x-0 flex justify-center text-display text-text" style={{ top: '30%' }}>
          <span className={cn('rounded-lg bg-surface/70 px-6 py-2', countdown.length > 1 && 'text-xl')}>{countdown}</span>
        </div>
      ) : null}

      {audioSuspended ? (
        <div className="absolute left-4 top-6 z-20">
          <Button
            size="sm"
            variant="secondary"
            icon={Volume2}
            onPress={() => void core.audio.resume().then(() => setAudioSuspended(core.audio.state?.() === 'suspended'))}
          >
            Tap to enable audio
          </Button>
        </div>
      ) : null}

      {pedalDown ? (
        <p role="status" className="pointer-events-none absolute left-4 bottom-2 rounded-pill border border-accent bg-surface/90 px-2.5 py-0.5 text-xs font-semibold text-accent" style={{ bottom: kbHeight + 56 }}>
          Pedal down
        </p>
      ) : null}

      <ControlBar
        style={{ bottom: kbHeight }}
        visible={barVisible}
        playing={sessionState !== 'paused'}
        bpm={Math.round((info.bpm * speed) / 100)}
        speed={speed}
        onSpeed={changeSpeed}
        metronome={metronome}
        onMetronome={(on) => {
          setMetronome(on);
          session.setMetronome(on);
          void core.settings.set({ audio: { ...settings.audio, metronome: on } });
        }}
        loopStartMs={loop.start}
        loopEndMs={loop.end}
        loopOn={loop.on}
        onLoopStart={() => {
          const t = Math.floor(session.now());
          setLoop((s) => ({ start: t, end: s.end !== null && s.end > t ? s.end : null, on: s.end !== null && s.end > t }));
        }}
        onLoopEnd={() => {
          const t = Math.ceil(session.now());
          setLoop((s) => {
            const start = s.start ?? 0;
            return t > start ? { start, end: t, on: true } : s;
          });
        }}
        onLoopToggle={(on) => setLoop((s) => ({ ...s, on }))}
        onBookmark={() =>
          void core.library
            .saveBookmark({ songId: cfg.songId, kind: 'bookmark', startMs: Math.round(session.now()), endMs: null, label: null })
            .then((b) => setBookmarks((l) => [...l, b]))
        }
        labelMode={labelMode}
        zoom={zoom}
        onZoom={changeZoom}
        deviceKeys={deviceKeys}
        notesOutside={notesOutside}
        showSheet={showSheet}
        onShowSheet={(on) => updateDisplay({ showSheet: on })}
        sheetSize={sheetSize}
        onSheetSize={(sz) => updateDisplay({ sheetSize: sz })}
        fallingNotes={fallingNotes}
        onFallingNotes={(on) => updateDisplay({ fallingNotes: on, ...(on ? {} : { showSheet: true }) })}
        onLabelMode={setLabelMode}
        onTogglePause={togglePause}
        onHelp={openHelp}
        onHold={hold}
      />

      <div className="absolute inset-x-0 bottom-0" style={{ height: kbHeight }}>
        <Keyboard
          from={range.from}
          to={range.to}
          height={kbHeight}
          states={keyStates}
          labels={keyLabelKind}
          tonic={info.tonic}
          computerKeys={showComputerKeys ? computerKeyLabels(base) : undefined}
          onNote={watching ? undefined : (midi, down) => (down ? session.noteOn(midi, 90) : session.noteOff(midi))}
        />
      </div>

      <PauseMenu
        isOpen={menuOpen}
        onResume={closeMenu}
        onRestart={() => {
          // Restart at once: the boot effect's cleanup ends the old session in the background (leaving stops it navigating).
          // Waiting for end() left the old, ended Stage on screen for the IndexedDB write, where Escape did nothing.
          leaving.current = true;
          setMenuOpen(false);
          onRestart();
        }}
        onSetup={() => void leave(`/song/${encodeURIComponent(cfg.songId)}/setup`)}
        onQuit={() => void leave(`/songs?song=${encodeURIComponent(cfg.songId)}`)}
      />
      <HelpOverlay isOpen={helpOpen} onClose={closeHelp} mode={watching ? 'watch' : cfg.mode} />
    </main>
  );
}

function PauseMenu({ isOpen, onResume, onRestart, onSetup, onQuit }: { isOpen: boolean; onResume: () => void; onRestart: () => void; onSetup: () => void; onQuit: () => void }) {
  return (
    <ModalOverlay
      isOpen={isOpen}
      onOpenChange={(o) => {
        if (!o) onResume();
      }}
      isDismissable
      className="fixed inset-0 z-50 flex items-center justify-center bg-bg/70 p-4 kt-fade-in"
    >
      <Modal>
        <Dialog aria-labelledby="kt-pause-title" className="outline-none">
          <div
            onKeyDown={(e) => {
              if (e.key.toLowerCase() === 'r' && !e.ctrlKey && !e.metaKey && !e.altKey) {
                e.preventDefault();
                onRestart();
              }
            }}
            className="flex w-72 flex-col gap-2 rounded-lg border border-border bg-surface-raised p-5 shadow-pop">
            <Heading slot="title" id="kt-pause-title" className="mb-1 text-lg text-text">
              Paused
            </Heading>
            <Button autoFocus onPress={onResume}>
              Resume
            </Button>
            <Button variant="secondary" onPress={onRestart}>
              Restart <span className="text-xs text-text-muted">(R)</span>
            </Button>
            <Button variant="secondary" onPress={onSetup}>
              Song setup
            </Button>
            <Button variant="ghost" onPress={onQuit}>
              Quit to songs
            </Button>
          </div>
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}
