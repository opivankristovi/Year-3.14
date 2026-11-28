// Copies the generated token files from ../design. Do not hand-edit the copies.
import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const from = resolve(here, '../design');
const to = resolve(here, '../src/styles');
mkdirSync(to, { recursive: true });
for (const f of ['tokens.css', 'tailwind.css']) {
  copyFileSync(resolve(from, f), resolve(to, f));
  console.log(`synced ${f}`);
}
