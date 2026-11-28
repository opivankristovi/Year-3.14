#!/usr/bin/env node
/**
 * `npm run sounds:fetch`: download the two sound sources named in scripts/sounds.sources.json, check them against the
 * pinned SHA-256 values, and write what the app loads into app/public/sounds/ (gitignored):
 *
 *   piano/   a trimmed Salamander Grand Piano subset as Ogg Vorbis, plus manifest.json (written last)
 *   gm/      FluidR3_GM.sf2 plus manifest.json (written last)
 *
 * Downloads go to app/.sounds-cache/ (gitignored, one folder per source). Nothing downloaded is ever executed; the only
 * external program used is `tar`, to unpack the archives. Run with --force to rebuild, --only=piano|gm to do one.
 */
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync, copyFileSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { parseSampleName, peakOf, sampleFileName, trimAndFade, trimSecondsFor } from './lib/soundsBuild.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const appDir = resolve(here, '..');
const cacheDir = join(appDir, '.sounds-cache');
const outDir = join(appDir, 'public', 'sounds');
const cfg = JSON.parse(readFileSync(join(here, 'sounds.sources.json'), 'utf8'));

const args = process.argv.slice(2);
const force = args.includes('--force');
const only = args.find((a) => a.startsWith('--only='))?.slice(7);

const say = (s) => console.log(`[sounds] ${s}`);
const fail = (s) => {
  console.error(`[sounds] ERROR: ${s}`);
  process.exit(1);
};
const mb = (n) => `${(n / 1048576).toFixed(1)} MiB`;

async function sha256Of(file) {
  const h = createHash('sha256');
  await pipeline(createReadStream(file), h);
  return h.digest('hex');
}

/** First bytes of a file, for a file-type check that does not trust the extension. */
async function head(file, n = 12) {
  const fh = await open(file, 'r');
  try {
    const b = Buffer.alloc(n);
    await fh.read(b, 0, n, 0);
    return b;
  } finally {
    await fh.close();
  }
}

const MAGIC = {
  xz: (b) => b.subarray(0, 6).equals(Buffer.from([0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00])),
  gz: (b) => b[0] === 0x1f && b[1] === 0x8b,
  sf2: (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'sfbk',
};

async function download(id, src) {
  const dir = join(cacheDir, id);
  mkdirSync(dir, { recursive: true });
  const file = join(dir, src.file);
  if (existsSync(file) && statSync(file).size === src.bytes && (await sha256Of(file)) === src.sha256) {
    say(`${id}: archive already downloaded and verified`);
    return file;
  }
  say(`${id}: downloading ${src.url} (${mb(src.bytes)})`);
  const res = await fetch(src.url, { redirect: 'follow' });
  if (!res.ok || !res.body) fail(`${id}: HTTP ${res.status} for ${src.url}`);
  const part = `${file}.part`;
  await pipeline(Readable.fromWeb(res.body), createWriteStream(part));
  const size = statSync(part).size;
  if (size !== src.bytes) {
    rmSync(part, { force: true });
    fail(`${id}: size ${size} bytes, expected ${src.bytes}`);
  }
  const got = await sha256Of(part);
  if (got !== src.sha256) {
    rmSync(part, { force: true });
    fail(`${id}: SHA-256 mismatch.\n  expected ${src.sha256}\n  got      ${got}`);
  }
  if (!MAGIC[src.kind](await head(part))) {
    rmSync(part, { force: true });
    fail(`${id}: the file is not a real ${src.kind} archive`);
  }
  rmSync(file, { force: true });
  copyFileSync(part, file);
  rmSync(part, { force: true });
  say(`${id}: verified ${src.sha256}`);
  return file;
}

/** Unpack named members with `tar` into <cache>/<id>/x and check each against its pinned size and hash. */
async function extract(id, src, archive) {
  const dir = join(cacheDir, id);
  const x = join(dir, 'x');
  const names = Object.keys(src.members);
  const done = names.every((n) => existsSync(join(x, n)));
  if (!done) {
    rmSync(x, { recursive: true, force: true });
    mkdirSync(x, { recursive: true });
    say(`${id}: unpacking (tar)`);
    // Relative paths and cwd: GNU tar on Windows reads "C:" in an absolute path as a remote host.
    const r = spawnSync('tar', ['-xf', src.file, '-C', 'x', ...names], { cwd: dir, stdio: 'inherit' });
    if (r.error) fail(`${id}: could not run tar (${r.error.message}). Windows 10+, macOS and Linux all ship it.`);
    if (r.status !== 0) fail(`${id}: tar exited with ${r.status}`);
  }
  const out = {};
  for (const [name, want] of Object.entries(src.members)) {
    const p = join(x, name);
    if (!existsSync(p)) fail(`${id}: ${name} is missing from the archive`);
    if (statSync(p).size !== want.bytes) fail(`${id}: ${name} is ${statSync(p).size} bytes, expected ${want.bytes}`);
    if (want.sha256 && (await sha256Of(p)) !== want.sha256) fail(`${id}: SHA-256 mismatch for ${name}`);
    if (want.magic && !MAGIC.sf2(await head(p))) fail(`${id}: ${name} is not a SoundFont file`);
    out[name] = p;
  }
  say(`${id}: members verified`);
  return out;
}

const upToDate = (manifestFile, stamp) => {
  if (force || !existsSync(manifestFile)) return false;
  try {
    return JSON.parse(readFileSync(manifestFile, 'utf8')).build === stamp;
  } catch {
    return false;
  }
};

/* ---------------------------------------------------------------------- General MIDI */

async function buildGm() {
  const src = cfg.sources.fluidr3;
  const dest = join(outDir, 'gm');
  const manifestFile = join(dest, 'manifest.json');
  const stamp = `fluidr3:${src.sha256}`;
  if (upToDate(manifestFile, stamp) && existsSync(join(dest, 'FluidR3_GM.sf2'))) return say('gm: already in place');
  const archive = await download('fluidr3', src);
  const members = await extract('fluidr3', src, archive);
  rmSync(dest, { recursive: true, force: true });
  mkdirSync(dest, { recursive: true });
  const sf2 = members['fluid-soundfont-3.1/FluidR3_GM.sf2'];
  copyFileSync(sf2, join(dest, 'FluidR3_GM.sf2'));
  const info = src.members['fluid-soundfont-3.1/FluidR3_GM.sf2'];
  writeFileSync(
    manifestFile,
    JSON.stringify({ schema: 1, name: 'FluidR3 GM', licence: src.licence, file: 'FluidR3_GM.sf2', bytes: info.bytes, sha256: info.sha256, build: stamp }, null, 2),
  );
  say(`gm: wrote ${mb(info.bytes)} to public/sounds/gm`);
}

/* ---------------------------------------------------------------------- Salamander piano subset */

async function buildPiano() {
  const src = cfg.sources.salamander;
  const p = cfg.piano;
  const dest = join(outDir, 'piano');
  const manifestFile = join(dest, 'manifest.json');
  const stamp = `salamander:${src.sha256}:${createHash('sha256').update(JSON.stringify(p)).digest('hex').slice(0, 12)}`;
  if (upToDate(manifestFile, stamp)) return say('piano: already in place');
  const archive = await download('salamander', src);
  const members = await extract('salamander', src, archive);
  const sf2Path = members['SalamanderGrandPiano-SF2-V3+20200602/SalamanderGrandPiano-V3+20200602.sf2'];

  const [{ SoundBankLoader }, { createOggEncoder }] = await Promise.all([import('spessasynth_core'), import('wasm-media-encoders')]);
  say('piano: reading the SoundFont (1.2 GB, needs about 3 GB of free memory)');
  const buf = readFileSync(sf2Path);
  const bank = SoundBankLoader.fromArrayBuffer(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  const preset = bank.presets[0];
  if (!preset) fail('piano: the SoundFont has no preset');

  // Gather the stereo pairs: key -> layer -> { L, R, velRange }.
  const zones = new Map();
  for (const pz of preset.zones) {
    for (const iz of pz.instrument.zones) {
      const n = parseSampleName(iz.sample.name);
      if (!n) continue;
      const key = iz.sample.originalKey;
      const byLayer = zones.get(key) ?? new Map();
      const entry = byLayer.get(n.layer) ?? { vel: [iz.velRange.min, iz.velRange.max] };
      entry[n.side] = iz.sample;
      byLayer.set(n.layer, entry);
      zones.set(key, byLayer);
    }
  }

  const encoder = await createOggEncoder();
  rmSync(dest, { recursive: true, force: true });
  mkdirSync(dest, { recursive: true });

  // First pass: trimmed PCM, to find one gain that puts the loudest sample at the target peak.
  const cut = [];
  let peak = 0;
  for (const key of p.rootKeys) {
    const byLayer = zones.get(key);
    if (!byLayer) fail(`piano: no samples for key ${key}`);
    p.layers.forEach((layer, li) => {
      const e = byLayer.get(layer.source);
      if (!e?.L || !e?.R) fail(`piano: key ${key} has no stereo pair for layer ${layer.source}`);
      if (e.L.sampleRate !== e.R.sampleRate) fail(`piano: key ${key} layer ${layer.source} has mismatched rates`);
      const pcm = trimAndFade([e.L.getAudioData(), e.R.getAudioData()], e.L.sampleRate, {
        seconds: trimSecondsFor(key, p.trimSeconds),
        fadeSeconds: p.fadeSeconds,
        lead: p.leadSamples,
        threshold: p.onsetThreshold,
      });
      peak = Math.max(peak, peakOf(pcm));
      cut.push({ key, li, pcm, rate: e.L.sampleRate, vel: e.vel });
    });
  }
  const gain = p.peak / peak;
  say(`piano: ${cut.length} samples, gain ${gain.toFixed(3)}`);

  const samples = [];
  let total = 0;
  for (const c of cut) {
    for (const ch of c.pcm) for (let i = 0; i < ch.length; i++) ch[i] *= gain;
    encoder.configure({ channels: 2, sampleRate: c.rate, vbrQuality: p.vorbisQuality });
    const parts = [encoder.encode(c.pcm).slice(), encoder.finalize().slice()];
    const bytes = Buffer.concat(parts);
    if (bytes.subarray(0, 4).toString('latin1') !== 'OggS') fail('piano: the encoder did not produce Ogg data');
    const file = sampleFileName(c.key, c.li);
    writeFileSync(join(dest, file), bytes);
    total += bytes.length;
    samples.push({
      key: c.key,
      layer: c.li,
      file,
      bytes: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      seconds: Number((c.pcm[0].length / c.rate).toFixed(3)),
    });
  }
  const layers = p.layers.map((l, li) => {
    const v = cut.find((c) => c.li === li).vel;
    return { maxVelocity: l.maxVelocity, refVelocity: Math.round((v[0] + v[1]) / 2), sourceLayer: l.source };
  });
  writeFileSync(
    manifestFile,
    JSON.stringify(
      { schema: 1, name: 'Salamander Grand Piano (subset)', licence: src.licence, author: 'Alexander Holm', sampleRate: 48000, channels: 2, layers, samples, totalBytes: total, build: stamp },
      null,
      2,
    ),
  );
  say(`piano: wrote ${samples.length} files, ${mb(total)} to public/sounds/piano`);
}

/* ---------------------------------------------------------------------- run */

mkdirSync(outDir, { recursive: true });
if (!only || only === 'gm') await buildGm();
if (!only || only === 'piano') await buildPiano();
say('done. Licences: public/sounds/LICENSES.md');
