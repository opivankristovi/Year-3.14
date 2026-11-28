# Year-3.14

Every note on the clock.

Year-3.14 is a free falling-notes piano trainer with rhythm-game scoring. Plug in a MIDI keyboard, pick a song, and play the notes as they land: Perfect, Great, Good, Miss, with combos and grades. It runs as a Windows app and in the browser. No account to play, no ads, nothing locked.

## Screenshots

![Playing Für Elise: falling notes, a Perfect hit and the live score](docs/screenshots/play.png)

| | |
| --- | --- |
| ![Main menu](docs/screenshots/menu.png) | ![Song list with the detail panel](docs/screenshots/song-list.png) |
| Main menu | Song list: search, sort, difficulty and best grade |
| ![Results: grade, judgments, XP and achievements](docs/screenshots/results.png) | ![Free song packs](docs/screenshots/song-packs.png) |
| Results: grade, judgments, XP and achievements | Free song packs, downloaded from this repo's releases |

## Download

Get the Windows installer from the [Releases page](https://github.com/opivankristovi/Year-3.14/releases/latest).

The installer is not code-signed yet, so Windows SmartScreen may say "Windows protected your PC". Choose **More info**, then **Run anyway**. That warning is about the missing signature, not about what is inside.

## Play in the browser

There is no hosted version yet. To run it on your machine you need [Node.js](https://nodejs.org) 22 or newer:

```
npm --prefix app ci
npm --prefix app run sounds:fetch -- --only=piano
npm --prefix app run dev
```

Open the address it prints (http://localhost:5173). The `sounds:fetch` step downloads the grand-piano samples once (a large download, about 6 MB kept). Skip it and the app plays with a built-in synth instead.

## What you need

- A computer. Windows 10 or 11 for the desktop app. For the browser version, Chrome or Edge, which can talk to MIDI keyboards (Firefox and Safari cannot).
- A MIDI keyboard is optional. Without one, your computer keys play the piano (A is middle C, the row above is the black keys).

## Adding songs

Year-3.14 comes with eight songs and offers six more in the free packs. To play anything else, bring your own file.

- **Free packs:** on the main menu, open **Free song packs** and press **Get pack**. Songs you already have are skipped.
- **Import files:** **Settings, Songs, Import files**. It reads `.mid`, `.midi`, `.musicxml` and `.mxl`.
- **Add a folder** (desktop app): **Settings, Songs, Add folder**. Year-3.14 scans it, including subfolders, and rescans every time it starts. New files show up on their own.
- **Double-click a file:** after you install the desktop app, double-click a `.mid` or `.midi` in Explorer, or right-click and choose **Open with**. It opens straight in Year-3.14.
- **One track for both hands?** Many files put everything on one track. Year-3.14 splits a wide one at middle C by itself. To move that line, open the song, choose **Hands, colours and instruments**, then **Split this part**.

## Where to find songs

Check the licence of every file. A song you can download is not always a song you can share.

| Source | What you get | Licence notes |
| --- | --- | --- |
| This repo's [`songs/`](songs) | 14 short piano arrangements as `.mid` | CC0. Do anything with them. |
| [Mutopia Project](https://www.mutopiaproject.org) | Classical scores with MIDI | Public domain or Creative Commons. Each piece page names its licence. |
| [piano-midi.de](https://www.piano-midi.de) | Classical piano MIDI by Bernd Krüger | Creative Commons BY-SA. You must credit the author and share changes under the same licence. |
| [IMSLP](https://imslp.org) | A huge library of scores (mostly PDF) | Public-domain status varies by country. Read the page for the work and the edition. |
| [MuseScore.com](https://musescore.com) | Scores uploaded by users; export as MIDI or MusicXML where offered | Each upload has its own licence. Check it before you use or share the file. |
| [VGMusic.com](https://www.vgmusic.com) and other fan game-music MIDI sites | Game and film tunes | The compositions are usually still copyrighted. Playing a file for your own practice is one thing. Do not redistribute it, and do not upload it here. |

You need the right to use any file you import. Year-3.14 never uploads your song files: your library stays on your machine. If you post a ranked run, only the run and a fingerprint of the chart are sent, not the file.

## Build from source

You need Node.js 22 or newer and Rust (stable). On Windows, also the Microsoft C++ Build Tools and WebView2.

```
npm --prefix app ci
npm --prefix app run sounds:fetch -- --only=piano
npm --prefix app run tauri:dev
```

- `npm --prefix app run dev` runs the browser version only.
- `npm --prefix app test` runs the app's unit tests.
- `cd app/src-tauri && cargo test` runs the desktop shell's tests.
- `npm ci && npm test` (in the repo root) runs the server tests.
- `npx playwright install chromium`, then `npx playwright test`, runs the end-to-end tests (slow: several minutes).
- `npm --prefix app run build` builds the web app. `npm --prefix app run tauri:build` builds the Windows installer.
- `npm --prefix app run songs:export` rewrites the files in [`songs/`](songs) from the song data in `app/src/core/`.

## Project layout

| folder | what is in it |
| --- | --- |
| `app/` | the app: React + TypeScript UI, the play engine (`src/core/web/`), and the Tauri desktop shell (`src-tauri/`) |
| `app/design/` | design tokens (`tokens.json`); run `python gen_tokens.py` then `npm --prefix app run tokens:sync` after a change |
| `docs/engine.md` | how timing, judging and scoring work; read it before touching `scoring.ts` or `session.ts` |
| `supabase/` | optional online server (accounts, leaderboards, daily challenge): migrations, Edge Functions, tests |
| `e2e/` | Playwright end-to-end tests (`npx playwright test`) |
| `songs/` | the free CC0 songs as `.mid` files |
| `.env.example` | only needed to point a build at your own online server and sound host; without it the app runs fully offline |

## Contributing songs

Send a pull request that adds a `.mid` file to [`songs/community/`](songs/community). Only send:

- a piece that is in the public domain (say who composed it, when they died, or that it is traditional), or
- your own arrangement, which you release under CC0.

Add a line to the table in `songs/community/README.md` with the title, the composer, and why the piece is free to use. Keep arrangements short enough to practise. Do not send transcriptions of copyrighted songs, even for fun.

## Credits

- **Piano sound:** Salamander Grand Piano by Alexander Holm, [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/), as packaged by FreePats. Trimmed and re-encoded for this app.
- **General MIDI sounds** (an optional download in Settings, Sound): FluidR3 GM by Frank Wen, MIT licence.
- Full notices are in [`app/public/sounds/LICENSES.md`](app/public/sounds/LICENSES.md).
- Built with open-source libraries, including Tauri, React, PixiJS, Vite, Tailwind CSS, react-aria-components, `@tonejs/midi` and SpessaSynth. Each keeps its own licence.

## Licence

Year-3.14 is free software: you can redistribute it and/or modify it under the terms of the
[GNU General Public License](LICENSE) as published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version. It is distributed in the hope that it will be useful, but
WITHOUT ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.
See the [LICENSE](LICENSE) file for details.

The piano and General MIDI sounds keep their own licences (see Credits); the songs below are CC0.

The songs in [`songs/`](songs) are released under [CC0 1.0](songs/LICENSE).
