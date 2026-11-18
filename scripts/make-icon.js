'use strict';
// Draws the home-screen icon (a tiny dashboard: four tiles and a chart line)
// and writes it as PNG, with no image libraries.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

function png(size, pixel) {
  const raw = Buffer.alloc((size * 3 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 3 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const [r, g, b] = pixel(x / size, y / size);
      const o = y * (size * 3 + 1) + 1 + x * 3;
      raw[o] = r; raw[o + 1] = g; raw[o + 2] = b;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))
  ]);
}

const BG = [11, 13, 18], TILE = [28, 33, 48], BLUE = [106, 168, 255], GREEN = [74, 210, 149], VIOLET = [180, 140, 255];

function inRound(u, v, x0, y0, x1, y1, r) {
  if (u < x0 || u > x1 || v < y0 || v > y1) return false;
  const cx = Math.min(Math.max(u, x0 + r), x1 - r), cy = Math.min(Math.max(v, y0 + r), y1 - r);
  return (u - cx) ** 2 + (v - cy) ** 2 <= r * r;
}

function pixel(u, v) {
  // iOS rounds the corners itself; we only draw the content.
  const tiles = [
    [0.14, 0.14, 0.47, 0.47, BLUE], [0.53, 0.14, 0.86, 0.47, null],
    [0.14, 0.53, 0.47, 0.86, null], [0.53, 0.53, 0.86, 0.86, VIOLET]
  ];
  for (const [x0, y0, x1, y1, accent] of tiles) {
    if (inRound(u, v, x0, y0, x1, y1, 0.05)) {
      if (accent && v > y1 - 0.08 && v < y1 - 0.045 && u > x0 + 0.05 && u < x0 + (x1 - x0) * 0.75) return accent;
      if (!accent && x0 > 0.5) { // chart tile: a zig-zag line
        const t = (u - x0) / (x1 - x0);
        const line = y1 - 0.06 - (x1 - x0 - 0.12) * (0.25 + 0.55 * Math.abs(Math.sin(t * 7.5)) * t);
        if (Math.abs(v - line) < 0.016 && t > 0.1 && t < 0.9) return GREEN;
      }
      if (!accent && x0 < 0.5) { // clock tile: a ring
        const d = Math.hypot(u - 0.305, v - 0.695);
        if (d > 0.095 && d < 0.12) return BLUE;
        if (Math.abs(u - 0.305) < 0.011 && v > 0.63 && v < 0.7) return BLUE;
        if (Math.abs(v - 0.695) < 0.011 && u > 0.3 && u < 0.36) return BLUE;
      }
      return TILE;
    }
  }
  return BG;
}

for (const size of [152, 180]) {
  const file = path.join(__dirname, '..', 'public', `icon-${size}.png`);
  fs.writeFileSync(file, png(size, pixel));
  console.log('wrote', path.relative(process.cwd(), file));
}
