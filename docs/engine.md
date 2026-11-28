# Play engine spec (session, judging, scoring, rendering)

Implemented first in TypeScript (`app/src/core/web/session.ts` + `app/src/core/web/scoring.ts`), later ported to Rust (`keystrike-score` crate + transport). Both must give **identical results for the same input log**, so the server can re-score replays. Keep `scoring.ts` pure: no DOM, no clocks, no randomness.

`scoring_version = 1`. Bump it whenever any number in this file changes.

## Clocks

- **Wall clock** = `performance.now()` (ms). Web MIDI `event.timeStamp` uses the same base, so MIDI events need no conversion. Virtual input (on-screen keyboard, computer keys) uses `performance.now()` at the moment of the event.
- **Song time** `t` (ms at 100% speed) = `anchorSong + (wall - anchorWall) * speed`. Re-anchor on every pause, resume, seek, speed change and wait-mode release. While paused or waiting, `t` is frozen.
- **Input song time** of an event = `songTimeAt(event.wall) - latencyOffsetMs * speed`. A positive calibration offset means the player's input arrives late, so it is subtracted.
- **Audio** for background parts (and the player's notes in Watch mode) is scheduled ahead: a scheduler runs every 25 ms and queues notes whose start falls in `[t, t + 100 ms)` on the AudioContext timeline, mapped from wall to `audioCtx.currentTime` with an offset measured once per session (`audioCtx.getOutputTimestamp()` when available). Notes the player hits sound immediately on input (direct `noteOn`), not on schedule.
- **Countdown:** 3 beats of metronome clicks at the song BPM (scaled by speed) before `t = 0`, with `t` starting at `-countInMs` so notes fall in during the count. Lead-in: the first note is never closer than 2 s.

## Matching input to notes

- The **candidate notes** for a pressed pitch are unjudged playable notes with that pitch whose `|inputT - startMs|` is within the Good window (scaled; see below). Take the closest one. If there are none, the press is a **wrong note**: it's counted, emits `wrong`, sounds, and does *not* break the combo.
- Each note can be judged once. A note becomes a **Miss** when `t > startMs + goodWindow` and it is still unjudged. Misses are swept every frame.
- **Chords:** each note is judged on its own. The combo counts *chords*: notes with the same `startMs` (±10 ms) form one chord. The combo increments once the whole chord is hit, and a miss on any note of the chord breaks it.
- **Note-off** in Performance mode: when the player releases the note, compare held time to `durMs`. Released before 75% of the duration (for notes ≥ 400 ms long) costs 50% of that note's points ("short hold"). Shorter notes have no hold rule.

## Windows (ms, in song time at 100%, scaled by 1/speed so they stay the same in real time)

| judgment | window | weight | accuracy credit |
| --- | --- | --- | --- |
| Perfect | ±35 | 300 | 100% |
| Great | ±70 | 200 | 80% |
| Good | ±120 | 100 | 50% |
| Miss | beyond | 0 | 0% |

`window_song = window_real * speed`. At 50% speed a ±35 ms real-time window covers ±17.5 ms of song time.

## Modes

- **Practice (`melody`):** the transport stops (`waiting`) when `t` reaches the `startMs` of the next unjudged playable chord, and emits `waiting` with that chord's pitches. Pressing a pitch in the waiting set marks that note **Perfect**: timing doesn't count in this mode. Once the set is complete, the transport resumes from that chord's `startMs`. Wrong notes are counted. There is no combo or multiplier; the HUD shows "Waiting for C4". Score = completion and wrong-note based (below). Never ranked.
- **Rhythm (`rhythm`):** the transport never stops, and timing judgments apply. Held-note length is ignored. Ranked only at 100% speed.
- **Performance (`performance`):** like Rhythm, plus the hold rule. Ranked only at 100% speed with a hand chosen.
- **Watch:** no input expected. Everything sounds and nothing is scored or saved (no `play_sessions` row).

## Score

- **Combo multiplier** = `1 + floor(combo / 25)`, capped at 4 (×1 for 0–24, ×2 for 25–49, ×3 for 50–74, ×4 at 75+).
- **Points** per judged note = `weight × multiplier` (× 0.5 for a short hold). Run points = sum.
- **Accuracy %** = `Σ credit / playable × 100`, computed over judged notes while playing and over all playable notes at the end.
- **Score /100:**
  - Rhythm / Performance: `round(accuracy − min(10, wrongNotes / playable × 20))`, clamped to 0..100.
  - Practice: `round(100 × hit / playable − min(20, wrongNotes / playable × 40))`, clamped to 0..100.
- **Grade:** S ≥ 95 *and* no Miss in Performance/Rhythm; A ≥ 90; B ≥ 80; C ≥ 70; else D. Practice caps at A (no S without timing).
- An incomplete run (quit early) is saved with `completed=false`. It doesn't update the best score and gives no XP.

## XP and achievements (completed runs only)

`xp = round(score × (0.5 + difficulty/10) × modeFactor)`, with modeFactor Practice 0.5, Rhythm 1.0, Performance 1.2. A new best adds +25. The first clear of a song adds +50. Achievements are checked after each run: first_song, full_combo (0 Miss in Rhythm/Performance), s_rank, combo_100, ten_songs (10 distinct songs completed), perfect_50 (50 Perfects in a run), calibrated (set by S20), daily_first (online, later).

## Events (UI contract: `SessionEvent` in `core/types.ts`)

- `judged` on every judgment, carrying the running combo, multiplier, points and accuracy. The UI shows JudgmentText plus Early/Late: Early when `offsetMs < -15`, Late when `> +15`, nothing in between (never for Perfect).
- `comboBroken {from}` when a combo of 10 or more breaks.
- `key` for every key down/up, from the player or from playback, so the on-screen keyboard can light it.
- `waiting` in Practice mode, and `state` changes.
- `ended` after the last note plus 1.5 s, or on `end()`.

## Replay log (for the server later)

Record `{chartHash, mode, hand, speedPct, latencyOffsetMs, scoringVersion, events:[{t, pitch, down, vel}]}`. Each `t` is the input song time *before* the offset is subtracted, rounded to 0.1 ms. `scoring.ts` exports `scoreReplay(chart, log) → SessionResult-like`. The live session must produce the same numbers as `scoreReplay` on its own log. Add a unit test that checks this.

## Rendering (S07)

- PixiJS v8 on one canvas under the DOM overlays (HUD, control bar, popovers).
- The y-axis is time: the hit line sits at the top edge of the keyboard, and notes scroll down. `pxPerMs = visibleSpan / highwayHeight`, with a default visible span of 3 s (PgUp/PgDn change it).
- The x-axis is pitch: white-key slots, with black keys at 60% width centred on the boundaries, using the same geometry as the `Keyboard` component, so the keyboard's range follows the zoom setting (full 88, the song's range ±2 keys, or the device range).
- Each frame: `t = session.now()`, then cull notes outside `[t − 200 ms, t + span]` and position the sprites. Pool the sprites; no per-frame allocations.
- Note sprite: a rounded rect in the hand colour (`hand-left`/`hand-right`/`hand-background`; hidden parts are not drawn), with the finger number when labels = finger and the note is at least 14 px wide. Judged notes flash then fade; missed notes drop to 40% alpha.
- Lane lines on every C and F (`highway-lane`), bar lines from `barsMs`.
- The renderer only reads colours from CSS custom properties (`--kt-color-*`) at start and on theme change. No hex in code.
