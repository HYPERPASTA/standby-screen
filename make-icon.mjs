import zlib from 'node:zlib'; import fs from 'node:fs';
const N = +process.argv[2] || 512, k = N / 512, raw = Buffer.alloc(N * (N * 3 + 1)); // lines falling from the side, on black
const bars = [[120, 140, 392, 60, 1], [120, 240, 320, 46, .6], [120, 324, 260, 36, .34]];
for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { let a = 0;
  for (const [a0, b0, c0, h0, o] of bars) { const x0 = a0 * k, y0 = b0 * k, x1 = c0 * k, h = h0 * k; const r = h / 2, cx = Math.max(x0 + r, Math.min(x1 - r, x)); a = Math.max(a, o * Math.max(0, Math.min(1, r - Math.hypot(x - cx, y - y0 - r) + .5))); }
  const p = y * (N * 3 + 1) + 1 + x * 3; raw[p] = 255 * a; raw[p + 1] = 179 * a; raw[p + 2] = 92 * a; }
const ch = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]), l = Buffer.alloc(4), c = Buffer.alloc(4); l.writeUInt32BE(d.length); c.writeUInt32BE(zlib.crc32(b)); return Buffer.concat([l, b, c]); };
const h = Buffer.alloc(13); h.writeUInt32BE(N, 0); h.writeUInt32BE(N, 4); h[8] = 8; h[9] = 2;
fs.writeFileSync(new URL(process.argv[3] || './app/icon.png', import.meta.url), Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ch('IHDR', h), ch('IDAT', zlib.deflateSync(raw)), ch('IEND', Buffer.alloc(0))]));
