#!/usr/bin/env node
/**
 * Renders public/og.svg to public/og.png (1200x630) for link previews. Run with `npm --prefix app run og:build` after
 * editing og.svg, and commit the PNG. Text uses the fonts installed on this machine (Inter if present, else Segoe UI).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';

const svgPath = fileURLToPath(new URL('../public/og.svg', import.meta.url));
const pngPath = fileURLToPath(new URL('../public/og.png', import.meta.url));

const resvg = new Resvg(readFileSync(svgPath, 'utf8'), {
  fitTo: { mode: 'width', value: 1200 },
  font: { loadSystemFonts: true, defaultFontFamily: 'Segoe UI' },
});
const png = resvg.render().asPng();
writeFileSync(pngPath, png);
console.log(`wrote public/og.png (${png.length} bytes)`);
