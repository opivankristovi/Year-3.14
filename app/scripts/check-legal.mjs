#!/usr/bin/env node
/**
 * Release gate: fails (exit 1) while privacy.md or terms.md still contains a {{PLACEHOLDER}}.
 * Run it with `npm --prefix app run check:legal` before a release. It is deliberately NOT part of build or test,
 * so development keeps working with the placeholders in place.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { findPlaceholders } from './lib/legalCheck.mjs';

const files = ['privacy.md', 'terms.md'];
let bad = 0;
for (const f of files) {
  const path = fileURLToPath(new URL(`../src/legal/${f}`, import.meta.url));
  for (const p of findPlaceholders(readFileSync(path, 'utf8'))) {
    console.error(`src/legal/${f}:${p.line}: unfilled placeholder ${p.text}`);
    bad++;
  }
}
if (bad) {
  console.error(`\ncheck:legal failed: ${bad} placeholder(s) left. Fill in {{LEGAL_NAME}}, {{CONTACT_EMAIL}}, {{COUNTRY}} and {{EFFECTIVE_DATE}} in app/src/legal/*.md.`);
  process.exit(1);
}
console.log('check:legal ok: no placeholders left in the legal pages.');
