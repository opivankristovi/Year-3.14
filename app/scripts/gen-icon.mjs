// Writes the opaque 1024x1024 app icon PNG (no transparency for iOS, geometric pi crossbar over 3 minimal keys).
// Usage: node scripts/gen-icon.mjs [out.png]  Then: npx tauri icon src-tauri/icons/source.png
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const out = resolve(process.argv[2] ?? 'src-tauri/icons/source.png');
const N = 1024;
const px = new Uint8Array(N * N * 4);

const BG = [15, 13, 20]; // #0f0d14 opaque obsidian-violet
const SHAPES = [
  // Solar amber pi crossbar (#f7a83b)
  { x0: 168, y0: 210, x1: 856, y1: 318, r: 54, c: [247, 168, 59] },
  // Staggered falling note pillars (#b794f4 left, #ff9e5e right)
  { x0: 292, y0: 318, x1: 428, y1: 632, r: 36, c: [183, 148, 244] },
  { x0: 596, y0: 318, x1: 732, y1: 556, r: 36, c: [255, 158, 94] },
  // Minimal 3-key bed
  { x0: 168, y0: 696, x1: 356, y1: 856, r: 28, c: [243, 241, 248] },
  { x0: 418, y0: 696, x1: 606, y1: 856, r: 28, c: [49, 43, 64] },
  { x0: 668, y0: 696, x1: 856, y1: 856, r: 28, c: [243, 241, 248] },
];

const inRound = (x, y, x0, y0, x1, y1, r) => {
  if (x < x0 || x >= x1 || y < y0 || y >= y1) return false;
  const cx = x < x0 + r ? x0 + r : x >= x1 - r ? x1 - r : x;
  const cy = y < y0 + r ? y0 + r : y >= y1 - r ? y1 - r : y;
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
};

for (let y = 0; y < N; y++) {
  for (let x = 0; x < N; x++) {
    const i = (y * N + x) * 4;
    let c = BG;
    for (const s of SHAPES) if (inRound(x + 0.5, y + 0.5, s.x0, s.y0, s.x1, s.y1, s.r)) c = s.c;
    px[i] = c[0];
    px[i + 1] = c[1];
    px[i + 2] = c[2];
    px[i + 3] = 255;
  }
}

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const c = Buffer.alloc(4);
  c.writeUInt32BE(crc(td));
  return Buffer.concat([len, td, c]);
};

const raw = Buffer.alloc((N * 4 + 1) * N);
for (let y = 0; y < N; y++) {
  raw[y * (N * 4 + 1)] = 0;
  Buffer.from(px.buffer, y * N * 4, N * 4).copy(raw, y * (N * 4 + 1) + 1);
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(N, 0);
ihdr.writeUInt32BE(N, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 6; // RGBA
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr),
  chunk('IDAT', deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0)),
]);
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, png);
console.log(`wrote ${out} (${png.length} bytes)`);
