/**
 * Generates the PWA icons without any image dependency: a teal rounded square
 * with a white mortarboard mark, rendered at 4x and box-downsampled so edges
 * are antialiased, then written as an RGBA PNG (manual chunks + CRC32).
 *
 * Usage: node scripts/generate-icons.mjs
 */
import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "public", "icons");

const BRAND = [15, 118, 110]; // #0f766e
const WHITE = [255, 255, 255];

// --- PNG encoding -----------------------------------------------------------

const CRC_TABLE = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});

function crc32(buf) {
  let c = ~0;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return ~c >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

function encodePng(size, rgba) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0; // filter: none
    rgba.copy(raw, rowStart + 1, y * size * 4, (y + 1) * size * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// --- drawing (unit coordinates, y down) -------------------------------------

function inRoundedRect(u, v, x0, y0, x1, y1, radius) {
  if (u < x0 || u > x1 || v < y0 || v > y1) return false;
  const cx = Math.min(Math.max(u, x0 + radius), x1 - radius);
  const cy = Math.min(Math.max(v, y0 + radius), y1 - radius);
  return (u - cx) ** 2 + (v - cy) ** 2 <= radius ** 2;
}

/** White mortarboard: diamond cap + band below it. */
function inMark(u, v, scale) {
  const cx = 0.5;
  const cy = 0.44;
  const du = Math.abs(u - cx) / (0.3 * scale);
  const dv = Math.abs(v - cy) / (0.185 * scale);
  if (du + dv <= 1) return true; // cap top
  // band under the cap
  return inRoundedRect(
    u,
    v,
    cx - 0.155 * scale,
    cy + 0.1 * scale,
    cx + 0.155 * scale,
    cy + 0.26 * scale,
    0.03 * scale,
  );
}

function renderIcon(size, { maskable }) {
  const SS = 4; // supersample factor
  const big = size * SS;
  const accum = new Float64Array(size * size * 3);
  const counts = new Uint16Array(size * size);
  const markScale = maskable ? 0.72 : 1;

  for (let y = 0; y < big; y++) {
    for (let x = 0; x < big; x++) {
      const u = (x + 0.5) / big;
      const v = (y + 0.5) / big;
      let inside = true;
      if (!maskable) inside = inRoundedRect(u, v, 0, 0, 1, 1, 0.22);
      if (!inside) continue; // transparent corner
      const color = inMark(u, v, markScale) ? WHITE : BRAND;
      const px = Math.floor(x / SS);
      const py = Math.floor(y / SS);
      const idx = py * size + px;
      counts[idx] += 1;
      accum[idx * 3] += color[0];
      accum[idx * 3 + 1] += color[1];
      accum[idx * 3 + 2] += color[2];
    }
  }

  const rgba = Buffer.alloc(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    if (counts[i] === 0) continue; // stays fully transparent
    const n = counts[i];
    rgba[i * 4] = Math.round(accum[i * 3] / n);
    rgba[i * 4 + 1] = Math.round(accum[i * 3 + 1] / n);
    rgba[i * 4 + 2] = Math.round(accum[i * 3 + 2] / n);
    rgba[i * 4 + 3] = 255;
  }
  return encodePng(size, rgba);
}

mkdirSync(OUT, { recursive: true });
const targets = [
  ["icon-192.png", 192, false],
  ["icon-512.png", 512, false],
  ["maskable-512.png", 512, true],
];
for (const [name, size, maskable] of targets) {
  writeFileSync(join(OUT, name), renderIcon(size, { maskable }));
  console.log(`wrote public/icons/${name} (${size}x${size})`);
}
