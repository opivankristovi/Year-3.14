/** Checklist items from the README (Online features) that can be checked from the file system. */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(__dirname, '..', '..');

function* walk(dir: string, skip = new Set(['node_modules', '.git'])): Generator<string> {
  for (const name of readdirSync(dir)) {
    if (skip.has(name)) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* walk(p, skip);
    else yield p;
  }
}

/** A Supabase service_role JWT: base64url of {"role":"service_role"} appears in the payload segment. */
const SERVICE_ROLE_PAYLOAD = Buffer.from('"role":"service_role"').toString('base64').slice(0, 20);

describe('the service role never reaches the app', () => {
  it('is not mentioned in app/src and not in the built bundle app/dist', () => {
    const offenders: string[] = [];
    for (const dir of ['src', 'dist']) {
      const base = join(root, 'app', dir);
      if (!existsSync(base)) continue;
      for (const f of walk(base)) {
        if (/\.(png|jpe?g|gif|woff2?|ico|wasm|mp3|ogg|webp)$/i.test(f)) continue;
        const text = readFileSync(f, 'utf8');
        if (/SERVICE_ROLE|service_role/i.test(text) || text.includes(SERVICE_ROLE_PAYLOAD.slice(0, 16))) offenders.push(f);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('is only used by files under supabase/ (functions and scripts) and the docs', () => {
    const offenders = [...walk(join(root, 'app'), new Set(['node_modules', 'dist', '.git']))].filter((f) => /\.(ts|tsx|js|mjs|json|html)$/.test(f) && /SERVICE_ROLE_KEY/.test(readFileSync(f, 'utf8')));
    expect(offenders).toEqual([]);
  });
});

describe('secrets stay out of git', () => {
  const gitignore = readFileSync(join(root, '.gitignore'), 'utf8').split(/\r?\n/);

  it('ignores .env files but tracks the examples', () => {
    expect(gitignore).toContain('.env');
    expect(gitignore).toContain('.env.*');
    expect(gitignore).toContain('!.env.example');
  });

  it('.env.example has no values for secrets', () => {
    const lines = readFileSync(join(root, '.env.example'), 'utf8').split(/\r?\n/).filter((l) => /^[A-Z_]+=/.test(l));
    expect(lines.length).toBeGreaterThan(3);
    for (const l of lines) expect(l, l).toMatch(/^[A-Z_]+=$/);
  });
});

describe('every function validates and authenticates', () => {
  const fns = readdirSync(join(root, 'supabase', 'functions')).filter((n) => !n.startsWith('_') && statSync(join(root, 'supabase', 'functions', n)).isDirectory());

  it('has a handler, a thin index and a deno.json for each of the four functions', () => {
    expect(fns.sort()).toEqual(['cleanup-replays', 'delete-account', 'steam-link', 'submit-run']);
    for (const f of fns) for (const file of ['handler.ts', 'index.ts', 'deno.json']) expect(existsSync(join(root, 'supabase', 'functions', f, file)), `${f}/${file}`).toBe(true);
  });

  it('parses request bodies with zod (all but the body-less cron call)', () => {
    for (const f of fns.filter((n) => n !== 'cleanup-replays')) {
      expect(readFileSync(join(root, 'supabase', 'functions', f, 'handler.ts'), 'utf8'), f).toMatch(/parseBody\(/);
    }
  });

  it('keeps the platform JWT check on for every function', () => {
    const toml = readFileSync(join(root, 'supabase', 'config.toml'), 'utf8');
    const off = [...toml.matchAll(/\[functions\.([a-z-]+)\]\s*(?:#[^\n]*\n\s*)*verify_jwt = false/g)].map((m) => m[1]);
    expect(off).toEqual([]);
  });

  it('no function logs request data (console calls carry codes only)', () => {
    for (const f of walk(join(root, 'supabase', 'functions'))) {
      if (!f.endsWith('.ts')) continue;
      const calls = readFileSync(f, 'utf8').match(/console\.\w+\([^)]*\)/g) ?? [];
      for (const c of calls) expect(c, `${f}: ${c}`).toMatch(/console\.error\('internal_error', e\?\.name \?\? 'unknown', e\?\.code \?\? ''\)/);
    }
  });
});

describe('privacy policy', () => {
  it('lists every processor in the privacy policy (app/src/legal/privacy.md)', () => {
    const path = join(root, 'app', 'src', 'legal', 'privacy.md');
    expect(existsSync(path)).toBe(true);
    const text = readFileSync(path, 'utf8');
    for (const processor of ['Supabase', 'Resend', 'Discord', 'Cloudflare', 'Valve', 'Sentry']) {
      expect(text, processor).toContain(processor);
    }
  });
});
