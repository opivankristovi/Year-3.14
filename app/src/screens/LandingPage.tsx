import { Check, Disc3, Download, FileMusic, Gauge, Keyboard as KeyboardIcon, Layers, Music, Play, ShieldCheck, Sliders, Sparkles, Volume2 } from 'lucide-react';
import { Button, DifficultyPips, GradeBadge, JudgmentText, NoteHighwayPreview, type PreviewNote, cn, focusRing, icSm } from '../components';
import { navigate } from '../shell/hashRouter';

/** Where the Windows installer and the free song packs are published. */
const RELEASES_URL = 'https://github.com/opivankristovi/Year-3.14/releases/latest';

/** An external link that looks like a Button (the Button component is for actions, not navigation). */
function LinkButton({ href, size = 'md', variant = 'primary', icon: Icon, children }: { href: string; size?: 'md' | 'lg'; variant?: 'primary' | 'secondary'; icon?: typeof Download; children: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer noopener"
      className={cn(
        'inline-flex items-center justify-center gap-2 rounded-md font-semibold select-none transition-[filter] duration-(--kt-motion-fast) ease-out hover:brightness-[1.08]',
        focusRing,
        variant === 'primary' ? 'bg-accent text-on-accent' : 'border border-border bg-surface-raised text-text',
        size === 'lg' ? 'h-12 px-5 text-base' : 'h-10 px-4 text-sm',
      )}
    >
      {Icon ? <Icon size={size === 'lg' ? 20 : 16} strokeWidth={1.75} aria-hidden="true" /> : null}
      {children}
    </a>
  );
}

const HERO_NOTES: PreviewNote[] = [
  { midi: 48, y: 8, length: 56, hand: 'left', finger: 5, inWindow: true },
  { midi: 55, y: 74, length: 44, hand: 'left', finger: 1 },
  { midi: 52, y: 132, length: 48, hand: 'left', finger: 3 },
  { midi: 64, y: 8, length: 52, hand: 'right', finger: 3, inWindow: true },
  { midi: 67, y: 68, length: 40, hand: 'right', finger: 5 },
  { midi: 62, y: 122, length: 48, hand: 'right', finger: 2 },
  { midi: 60, y: 178, length: 58, hand: 'right', finger: 1 },
];

const FIXES = [
  {
    icon: KeyboardIcon,
    badge: '49 / 61 / 88 keys',
    title: 'Smart Range Fitting & 1-Click Octave Fold',
    body: 'Set your controller bounds once in Devices. Filter your library to Fits my keyboard or click Fold into my range so wide pieces land cleanly on 49- or 61-key boards.',
  },
  {
    icon: Volume2,
    badge: '16×4 Sample Bank',
    title: 'Sampled Grand Piano & 16 GM Families',
    body: 'Built-in multi-velocity Salamander Grand Piano buffers plus per-part General MIDI voices across Setup, Song previews, Sound settings, and the live highway.',
  },
  {
    icon: Layers,
    badge: 'S06 Canvas Splitter',
    title: 'Interactive 1-Track Hand Splitter',
    body: 'Split game, anime, or classical single-track MIDIs on a scrollable piano roll. Drag the pitch divider, flip chords per hand, or drop Split From Here markers.',
  },
  {
    icon: Sliders,
    badge: 'Song / Device / 88',
    title: 'Active-Range Highway Zoom',
    body: 'Zoom cleanly to Song notes, My keyboard, or Full 88 keys — tightening automatically on compact screens so keys remain wide and easy to tap.',
  },
  {
    icon: ShieldCheck,
    badge: 'Free, no catches',
    title: 'Free on Web & Windows, Nothing Locked',
    body: 'Play every song in your browser or install the Windows app (macOS and Linux builds are planned). An optional Discord or email sign-in only adds leaderboards and syncs your runs; there is no payment, key or paywall.',
  },
  {
    icon: Sparkles,
    badge: 'CC64 + 8 ms Gap',
    title: 'Sustain Pedal Highway Lane & Clean Retriggers',
    body: 'Dedicated CC64 pedal markers on the highway, realistic sustain release in audio playback, and clean 8 ms note-off gaps on rapid repeated keys.',
  },
  {
    icon: Music,
    badge: 'S08 + S09 + S12/S13',
    title: 'Sheet Music, Solfège & 6-Track Recorder',
    body: 'Toggle docked or full-screen SVG grand staves (F2/F3/F5), switch Fixed-Do, Movable-Do, or Scale 1–7 labels, detect live chords in Free Play, and record 6 quantized tracks.',
  },
] as const;

const FREE_SONGS = [
  'Built-in public-domain pieces, every one playable start to finish',
  'Unlimited .mid, .midi, .musicxml, .xml, and .mxl imports of your own files',
  'Free song packs published as plain MIDI files on the releases page',
  'All 4 modes, the Hand Splitter, Sheet Music, Free Play and the 6-track Recorder',
];

const FAQS = [
  {
    q: 'Can I import my own MIDI and MusicXML files from notation or piano tools?',
    a: 'Yes. Drop in .mid, .midi, .musicxml, .xml, or compressed .mxl files — or link a desktop folder for automatic rescanning. Imported songs always play start-to-finish with zero cutoffs.',
  },
  {
    q: 'What if my MIDI keyboard only has 49 or 61 keys?',
    a: 'Pick your 49-, 61-, 76-, or 88-key preset once in Devices (or set custom lowest/highest notes). The song list flags fitting songs automatically, lets you filter to Fits my keyboard, zooms to your keys, and includes a 1-click Fold into my range switch.',
  },
  {
    q: 'Is Year-3.14 free?',
    a: 'Yes, completely. There is no price, no subscription, no licence key, and no locked songs. The web app and the Windows app are the same free app.',
  },
  {
    q: 'Where do songs come from?',
    a: 'Three places: the public-domain pieces built into the app, your own MIDI and MusicXML files, and free song packs you can download from the releases page and import.',
  },
  {
    q: 'Do I need an account to practice?',
    a: 'No. Everything in the core practice loop, file importer, hand splitter, sheet music view, Free Play, and 6-track recorder works offline with no account. You only sign in to post runs on public leaderboards.',
  },
  {
    q: 'How do leaderboards work on custom imported MIDI files?',
    a: 'Each chart gets a deterministic SHA-256 hash computed from its canonical playable notes for your chosen hand setup. Two players loading the same chart share one board regardless of filename, and the server never stores your song file.',
  },
] as const;

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-bg text-text">
      <header className="sticky top-0 z-20 border-b border-border bg-surface/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <a href="#/landing" className="text-base font-bold tracking-tight text-text tabular-nums">
            Year-3.14
          </a>
          <nav aria-label="Landing navigation" className="hidden items-center gap-6 text-sm text-text-muted sm:flex">
            <a href="#problem" className="hover:text-text">
              Why Year-3.14
            </a>
            <a href="#features" className="hover:text-text">
              Features
            </a>
            <a href="#songs" className="hover:text-text">
              Free songs
            </a>
            <a href="#faq" className="hover:text-text">
              FAQ
            </a>
          </nav>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="ghost" onPress={() => navigate('/')}>
              Main menu
            </Button>
            <Button size="sm" onPress={() => navigate('/songs')}>
              Open library
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto flex max-w-6xl flex-col gap-20 px-4 py-12 sm:px-6 sm:py-16">
        {/* 1. Hero */}
        <section aria-labelledby="hero-heading" className="grid items-center gap-10 lg:grid-cols-12">
          <div className="flex flex-col gap-5 lg:col-span-6">
            <span className="inline-flex w-fit items-center gap-2 rounded-pill border border-border bg-surface-raised px-3 py-1 text-xs font-semibold text-accent">
              <Gauge size={14} strokeWidth={1.75} aria-hidden="true" />
              Web MIDI + Desktop · 49 to 88 keys
            </span>
            <h1 id="hero-heading" className="text-3xl font-bold tracking-tight text-text sm:text-4xl">
              Every note on the clock. Every run on the board.
            </h1>
            <p className="text-base text-text-muted">
              The rhythm-game piano trainer for 49-, 61-, and 88-key MIDI keyboards across web and desktop — with millisecond hit windows, verified chart leaderboards, sampled grand piano sound, all of it free.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <LinkButton size="lg" icon={Download} href={RELEASES_URL}>
                Download for Windows
              </LinkButton>
              <Button size="lg" variant="secondary" icon={Play} onPress={() => navigate('/songs')}>
                Play in your browser
              </Button>
            </div>
            <p className="text-xs text-text-muted">
              Free. No account needed to practice offline or play unlimited .mid and .musicxml files.
            </p>
          </div>

          <div className="rounded-lg border border-border bg-surface p-4 shadow-pop lg:col-span-6">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
              <div className="flex items-center gap-3">
                <GradeBadge grade="S" />
                <div>
                  <p className="text-sm font-semibold text-text">Aurora Prelude</p>
                  <div className="flex items-center gap-2">
                    <DifficultyPips value={6} />
                    <span className="text-xs text-text-muted tabular-nums">120 BPM · CC64 Sustain</span>
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-4">
                <JudgmentText kind="perfect" />
                <div className="text-right">
                  <p className="text-xs text-text-muted">Combo</p>
                  <p className="text-base font-bold text-accent tabular-nums">48× · 4×</p>
                </div>
              </div>
            </div>
            <NoteHighwayPreview notes={HERO_NOTES} height={210} keyHeight={102} />
          </div>
        </section>

        {/* 2. The Problem */}
        <section id="problem" aria-labelledby="problem-heading" className="flex flex-col gap-6">
          <div className="max-w-2xl">
            <h2 id="problem-heading" className="text-2xl font-bold text-text">
              Built to fix what frustrates MIDI keyboard players most
            </h2>
            <p className="mt-2 text-sm text-text-muted">
              Legacy falling-note trainers solved basic MIDI playback years ago — then stopped evolving around real desks and modern players.
            </p>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <article className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-5">
              <h3 className="text-base font-semibold text-text">1. Compact keyboards get treated like second-class citizens</h3>
              <p className="text-sm text-text-muted">
                Desk-friendly 49- and 61-key MIDI controllers run into songs demanding out-of-range notes, tiny un-zoomable on-screen keys on laptops, missing sustain-pedal cues, and clipped repeated notes.
              </p>
            </article>
            <article className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-5">
              <h3 className="text-base font-semibold text-text">2. Paywalls, per-device unlocks, and flat scoring</h3>
              <p className="text-sm text-text-muted">
                Getting interrupted mid-song by a payment wall, paying again for each OS, listening to fuzzy synth voices, and seeing a plain accuracy number with zero leaderboards takes the arcade thrill out of practice.
              </p>
            </article>
          </div>
        </section>

        {/* 3. How it works */}
        <section aria-labelledby="how-heading" className="flex flex-col gap-6">
          <h2 id="how-heading" className="text-2xl font-bold text-text">
            How it works
          </h2>
          <div className="grid gap-4 md:grid-cols-3">
            <article className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-5">
              <span className="flex size-8 items-center justify-center rounded-md bg-surface-raised text-sm font-bold text-accent tabular-nums">
                1
              </span>
              <h3 className="text-base font-semibold text-text">Pick or drop in a song</h3>
              <p className="text-sm text-text-muted">
                Start with built-in pieces, filter instantly to Fits my keyboard, or import .mid, .midi, .musicxml, .xml, and .mxl files.
              </p>
            </article>
            <article className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-5">
              <span className="flex size-8 items-center justify-center rounded-md bg-surface-raised text-sm font-bold text-accent tabular-nums">
                2
              </span>
              <h3 className="text-base font-semibold text-text">Split hands & calibrate timing</h3>
              <p className="text-sm text-text-muted">
                Separate single-track files on the canvas Hand Splitter, choose Practice, Rhythm, or Performance, and run the 30-second tap calibrator.
              </p>
            </article>
            <article className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-5">
              <span className="flex size-8 items-center justify-center rounded-md bg-surface-raised text-sm font-bold text-accent tabular-nums">
                3
              </span>
              <h3 className="text-base font-semibold text-text">Hit timing windows & rank</h3>
              <p className="text-sm text-text-muted">
                Chain Perfect (±35 ms), Great (±70 ms), and Good (±120 ms) hits for S–D grades, XP levels, and verified chart leaderboards.
              </p>
            </article>
          </div>
        </section>

        {/* 4. Features */}
        <section id="features" aria-labelledby="features-heading" className="flex flex-col gap-6">
          <div className="max-w-2xl">
            <h2 id="features-heading" className="text-2xl font-bold text-text">
              Every detail rebuilt around speed, range, and feel
            </h2>
            <p className="mt-2 text-sm text-text-muted">
              Each capability below addresses a real friction point reported by MIDI learners and rhythm-game players.
            </p>
          </div>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {FIXES.map((fix) => {
              const Icon = fix.icon;
              return (
                <article key={fix.title} className="flex flex-col gap-2.5 rounded-lg border border-border bg-surface p-5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex size-9 items-center justify-center rounded-md bg-surface-raised text-accent">
                      <Icon {...icSm} aria-hidden="true" />
                    </span>
                    <span className="rounded-pill border border-border bg-surface-raised px-2.5 py-0.5 text-xs text-text-muted">
                      {fix.badge}
                    </span>
                  </div>
                  <h3 className="text-base font-semibold text-text">{fix.title}</h3>
                  <p className="text-sm text-text-muted">{fix.body}</p>
                </article>
              );
            })}
          </div>
        </section>

        {/* 5. Free songs */}
        <section id="songs" aria-labelledby="songs-heading" className="flex flex-col gap-6">
          <div className="max-w-2xl">
            <h2 id="songs-heading" className="text-2xl font-bold text-text">
              Free songs
            </h2>
            <p className="mt-2 text-sm text-text-muted">
              Everything is free: no tiers, no keys, no locked pieces. Bring your own MIDI or grab a free pack.
            </p>
          </div>
          <article className="flex flex-col justify-between gap-6 rounded-lg border border-border bg-surface p-6">
            <ul className="flex flex-col gap-2.5 text-sm text-text">
              {FREE_SONGS.map((perk) => (
                <li key={perk} className="flex items-start gap-2">
                  <Check size={16} strokeWidth={2} aria-hidden="true" className="mt-0.5 shrink-0 text-success" />
                  <span>{perk}</span>
                </li>
              ))}
            </ul>
            <div>
              <LinkButton variant="secondary" href={RELEASES_URL}>
                Get free song packs
              </LinkButton>
            </div>
          </article>
        </section>

        {/* 6. FAQ */}
        <section id="faq" aria-labelledby="faq-heading" className="flex flex-col gap-6">
          <h2 id="faq-heading" className="text-2xl font-bold text-text">
            Frequently asked questions
          </h2>
          <div className="grid gap-4 md:grid-cols-2">
            {FAQS.map((item) => (
              <article key={item.q} className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-5">
                <h3 className="text-base font-semibold text-text">{item.q}</h3>
                <p className="text-sm text-text-muted">{item.a}</p>
              </article>
            ))}
          </div>
        </section>

        {/* 7. Final CTA */}
        <section
          aria-labelledby="cta-heading"
          className="flex flex-col items-center gap-4 rounded-lg border border-border bg-surface p-8 text-center"
        >
          <Disc3 size={32} strokeWidth={1.75} aria-hidden="true" className="text-accent" />
          <h2 id="cta-heading" className="text-2xl font-bold text-text">
            Plug in your keyboard and play your first chart in 30 seconds
          </h2>
          <p className="max-w-xl text-sm text-text-muted">
            Start directly in your browser with the built-in catalogue or drop in your own .mid and .musicxml files. It is free.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            <LinkButton size="lg" icon={Download} href={RELEASES_URL}>
              Download for Windows
            </LinkButton>
            <Button size="lg" variant="secondary" icon={FileMusic} onPress={() => navigate('/songs')}>
              Play in your browser
            </Button>
          </div>
        </section>
      </main>

      <footer className="border-t border-border bg-surface">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-6 text-xs text-text-muted sm:px-6">
          <span>Year-3.14 · Falling-note piano rhythm trainer</span>
          <div className="flex items-center gap-4">
            <a href="#/" className="hover:text-text">
              App menu
            </a>
            <a href="#/store" className="hover:text-text">
              Song store
            </a>
            <a href={RELEASES_URL} target="_blank" rel="noreferrer noopener" className="hover:text-text">
              Downloads
            </a>
            <a href="#/privacy" className="hover:text-text">
              Privacy
            </a>
            <a href="#/terms" className="hover:text-text">
              Terms
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
