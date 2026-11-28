# Sound licences

Year-3.14 plays two sound sets that are downloaded by `npm run sounds:fetch` and are not stored in the repository: a sampled grand piano and a General MIDI bank. This file is the only thing in this folder that is tracked, and it ships with every build.

## Grand piano: Salamander Grand Piano (CC BY 3.0)

- Title: **Salamander Grand Piano** (Yamaha C5, V3)
- Author: **Alexander Holm**
- Source of the file used: FreePats, "Salamander Grand Piano V3+2020-06-02, SF2" (https://freepats.zenvoid.org/Piano/acoustic-grand-piano.html), a SoundFont build of Alexander Holm's recordings assembled by roberto@zenvoid.org
- Licence: Creative Commons Attribution 3.0 Unported, https://creativecommons.org/licenses/by/3.0/

**Changes made by Year-3.14:** 16 of the 30 recorded pitches and 4 of the 16 velocity layers were kept; each sample was trimmed to between 2 and 7 seconds with a short fade-out, the silence before the attack was removed, the level was raised by one common gain, and the result was re-encoded as stereo Ogg Vorbis. The samples are played back at other pitches by changing their playback rate. Nothing else was altered.

This is an adaptation of the work and is not endorsed by Alexander Holm or FreePats.

## General MIDI: FluidR3 GM (MIT)

- Title: **FluidR3 GM SoundFont** (`FluidR3_GM.sf2`, unchanged)
- Author: **Frank Wen**
- Source of the file used: the original upstream tarball in the Debian source package `fluid-soundfont` 3.1 (https://deb.debian.org/debian/pool/main/f/fluid-soundfont/fluid-soundfont_3.1.orig.tar.gz)

```
Copyright (c) 2000-2002, 2008 Frank Wen <getfrank@gmail.com>

Permission is hereby granted, free of charge, to any person
obtaining a copy of this software and associated documentation
files (the "Software"), to deal in the Software without
restriction, including without limitation the rights to use,
copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the
Software is furnished to do so, subject to the following
conditions:

The above copyright notice and this permission notice shall be
included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES
OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT
HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR
OTHER DEALINGS IN THE SOFTWARE.
```

The author's README adds: "I hereby release Fluid under the MIT license, as described in COPYING."

**How this set reaches the player:** it is not inside the installer or the web build. It is downloaded once, only after the player agrees (Settings, Sound), from the sound host, and the app checks its SHA-256 before using it. This licence text ships with every build and is also uploaded next to the file (`gm/COPYING.txt`).

## Synthesizer code

The General MIDI set is rendered by **SpessaSynth** (`spessasynth_lib` and `spessasynth_core`, by spessasus), Apache License 2.0, https://github.com/spessasus/spessasynth_lib. It includes `stb-vorbis` for Ogg Vorbis decoding.

## Checksums

The exact files this build expects, and their SHA-256 values, are pinned in `app/scripts/sounds.sources.json`. `sounds:fetch` stops if a download does not match.
