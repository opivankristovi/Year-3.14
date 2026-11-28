import { readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/** Cloudflare Pages refuses any single file above this size. */
const PAGES_FILE_LIMIT = 25 * 1024 * 1024;

/**
 * Keeps the downloadable General MIDI sounds out of the built app. The grand piano (public/sounds/piano) and the sound
 * manifest ship with the web build and the desktop installer; `public/sounds/gm` (the 148 MB SoundFont) is uploaded to
 * the sound host instead and fetched on first use (see the README (Online features) section 2). The dev server still serves it
 * from `public/sounds/gm`, so development keeps working. The build fails if any file in `dist` is over the Pages limit.
 */
function leaveOutDownloadableSounds(): Plugin {
  let outDir = 'dist';
  return {
    name: 'leave-out-downloadable-sounds',
    apply: 'build',
    configResolved(config) {
      outDir = config.build.outDir;
    },
    closeBundle() {
      rmSync(join(outDir, 'sounds', 'gm'), { recursive: true, force: true });
      const tooBig: string[] = [];
      const walk = (dir: string) => {
        for (const name of readdirSync(dir)) {
          const p = join(dir, name);
          const st = statSync(p);
          if (st.isDirectory()) walk(p);
          else if (st.size > PAGES_FILE_LIMIT) tooBig.push(`${p} (${(st.size / 1048576).toFixed(1)} MiB)`);
        }
      };
      walk(outDir);
      if (tooBig.length) throw new Error(`Files over the 25 MiB Cloudflare Pages limit in the build: ${tooBig.join(', ')}`);
    },
  };
}

/**
 * Serves the free songs (../songs/<pack>/<Composer> - <Title>.mid, listed in ../songs/index.json) at `/songs/<slug>.mid`, the same names the GitHub
 * release assets have. The dev server answers from the files; a build copies them into `dist/songs/`, so the web app has
 * its own copy (no CORS, works offline) and the desktop app has a fallback when GitHub cannot be reached. A missing file
 * fails the build: run `npm run songs:export`.
 */
function freeSongs(): Plugin {
  const root = resolve(import.meta.dirname, '..', 'songs');
  // songs/index.json is written by `npm run songs:export` and lists every song with its release-asset name. Read when
  // needed, so tests and other commands that load this config do not depend on it.
  const byAsset = (): Map<string, string> => {
    let index: { songs: { asset: string; file: string }[] };
    try {
      index = JSON.parse(readFileSync(join(root, 'index.json'), 'utf8'));
    } catch {
      throw new Error(`${join(root, 'index.json')} is missing. Run: npm --prefix app run songs:export`);
    }
    return new Map(index.songs.map((s) => [s.asset, join(root, s.file)]));
  };
  return {
    name: 'free-songs',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const m = /^\/songs\/([a-z0-9-]+\.mid)(?:\?.*)?$/.exec(req.url ?? '');
        const file = m ? byAsset().get(m[1]!) : undefined;
        if (!file) return next();
        try {
          const bytes = readFileSync(file);
          res.setHeader('Content-Type', 'audio/midi');
          res.setHeader('Content-Length', bytes.length);
          res.end(bytes);
        } catch {
          res.statusCode = 404;
          res.end('Run npm run songs:export');
        }
      });
    },
    generateBundle() {
      for (const [asset, file] of byAsset()) {
        let source: Buffer;
        try {
          source = readFileSync(file);
        } catch {
          throw new Error(`Free song missing: ${file}. Run: npm --prefix app run songs:export`);
        }
        this.emitFile({ type: 'asset', fileName: `songs/${asset}`, source });
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), freeSongs(), leaveOutDownloadableSounds()],
  optimizeDeps: {
    include: [
      'react',
      'react-dom',
      'react-dom/client',
      'react/jsx-runtime',
      'react/jsx-dev-runtime',
      'lucide-react',
      'pixi.js',
      'react-aria-components',
      '@supabase/supabase-js',
      '@tonejs/midi',
      'idb',
      'wouter',
      'clsx',
    ],
  },
});
