/**
 * The Edge Functions use copies of the app's scoring code (made by `npm run sync:shared`). These tests fail when a copy no
 * longer matches the app, and check the copies against the app's own behaviour, including XP and levels.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { chartHash as appChartHash } from '../../app/src/core/web/chart.ts';
import { levelForXp as appLevelForXp, xpFor as appXpFor, achievementDefs } from '../../app/src/core/web/player.ts';
import { chartHash as sharedChartHash } from '../functions/_shared/chart-hash.ts';
import { SCORING_VERSION as sharedVersion } from '../functions/_shared/scoring.ts';
import { SCORING_VERSION as appVersion } from '../../app/src/core/web/scoring.ts';
import { levelForXp, xpFor } from '../functions/_shared/xp.ts';
import { GENERATED, APP_WEB, SHARED_DIR, readApp, rewriteImports } from '../scripts/sync-shared.ts';
import { makeNotes } from './helpers/fixtures.ts';

const lf = (s: string) => s.replaceAll('\r\n', '\n');
const read = (p: string) => lf(readFileSync(p, 'utf8'));
const withoutImports = (s: string) => s.split('\n').filter((l) => !/^import\b/.test(l)).join('\n');

describe('shared copies do not drift (run `npm run sync:shared` to refresh)', () => {
  for (const [file, render] of Object.entries(GENERATED)) {
    it(`${file} equals what sync:shared would write`, () => {
      expect(read(join(SHARED_DIR, file))).toBe(lf(render()));
    });
  }

  it('scoring.ts is the app file byte for byte, apart from import lines', () => {
    expect(withoutImports(read(join(SHARED_DIR, 'scoring.ts')))).toBe(withoutImports(readApp('scoring.ts')));
  });

  it('every import in the copy points at a file that exists in _shared, with an explicit .ts extension', () => {
    const files = new Set(readdirSync(SHARED_DIR));
    for (const file of ['scoring.ts', 'chart-hash.ts']) {
      for (const m of read(join(SHARED_DIR, file)).matchAll(/from '(\.[^']*)'/g)) {
        expect(m[1], `${file}: ${m[1]}`).toMatch(/\.ts$/);
        expect(files.has(m[1]!.replace('./', ''))).toBe(true);
      }
    }
  });

  it('rewriteImports refuses imports it has no mapping for', () => {
    expect(() => rewriteImports(`import { x } from './elsewhere';`)).toThrow(/no mapping/);
    expect(rewriteImports(`import type { Mode } from '../types';`)).toBe(`import type { Mode } from './types.ts';`);
  });

  it('the type unions in _shared/types.ts match app/src/core/types.ts', () => {
    const app = read(join(APP_WEB, '..', 'types.ts'));
    const mine = read(join(SHARED_DIR, 'types.ts'));
    for (const name of ['Mode', 'Hand', 'Judgment', 'Grade']) {
      const re = new RegExp(`export type ${name} = ([^;]+);`);
      const norm = (s: string) => re.exec(s)![1]!.replace(/\s*\/\/.*$/, '').trim();
      expect(norm(mine), name).toBe(norm(app));
    }
  });

  it('the scoring version is the same', () => {
    expect(sharedVersion).toBe(appVersion);
  });
});

describe('the copies behave like the app', () => {
  it('chartHash gives the same hash as the app for random charts and every hand', async () => {
    for (let seed = 1; seed <= 15; seed++) {
      const notes = makeNotes(5 + seed * 7, seed).map((n, i) => ({ ...n, startMs: n.startMs + (seed % 3) * 0.37, durMs: n.durMs + 0.5, id: i, hand: 'right' as const, finger: null, velocity: 80 }));
      for (const hand of ['left', 'right', 'both'] as const) {
        expect(await sharedChartHash(notes, hand), `seed ${seed} ${hand}`).toBe(await appChartHash(notes, hand));
      }
    }
  });

  it('xpFor and levelForXp agree with app/src/core/web/player.ts', () => {
    for (const mode of ['melody', 'rhythm', 'performance'] as const) {
      for (const score of [0, 1, 50, 77, 100]) {
        for (const difficulty of [null, 1, 4, 10]) {
          for (const newBest of [false, true]) {
            for (const first of [false, true]) {
              expect(xpFor({ mode, score, newBest }, difficulty, first)).toBe(appXpFor({ mode, score, newBest }, difficulty, first));
            }
          }
        }
      }
    }
    for (let xp = 0; xp < 20000; xp += 37) expect(levelForXp(xp)).toEqual(appLevelForXp(xp));
  });

  it('the achievement keys in migration 4 are exactly the app and Steam keys', () => {
    const sql = read(join(SHARED_DIR, '..', '..', 'migrations', '20261125000004_achievements_seed.sql'));
    const keys = [...sql.matchAll(/^\s+\('([a-z0-9_]+)',/gm)].map((m) => m[1]!).sort();
    expect(keys).toEqual(achievementDefs.map((a) => a.key).sort());
  });
});
