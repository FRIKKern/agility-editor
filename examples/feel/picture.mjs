// The picture in the example article: a lake at dusk, with one lit window. Everything in it is worked out here, so it
// is nobody's photograph. `node examples/feel/picture.mjs out.png` draws it; picture.jpg is that, saved as a JPEG.
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const W = 1920, H = 1080, HORIZON = 0.6;
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
function noise(x, y) {
  const i = Math.floor(x), j = Math.floor(y), u = smooth(0, 1, x - i), v = smooth(0, 1, y - j);
  const top = hash(i, j) + (hash(i + 1, j) - hash(i, j)) * u;
  const low = hash(i, j + 1) + (hash(i + 1, j + 1) - hash(i, j + 1)) * u;
  return top + (low - top) * v;
}
function fbm(x, y, octaves) {
  let sum = 0, size = 0.5;
  for (let o = 0; o < octaves; o++, size /= 2, x *= 2.03, y *= 2.03) sum += size * noise(x + o * 17.3, y + o * 9.1);
  return sum;
}

/** The sky from the horizon (0) and up (1), in linear light. */
const SKY = [[0, [0.80, 0.38, 0.18]], [0.07, [0.74, 0.35, 0.20]], [0.15, [0.59, 0.30, 0.225]], [0.25, [0.41, 0.245, 0.245]],
  [0.37, [0.255, 0.195, 0.255]], [0.5, [0.155, 0.150, 0.240]], [0.65, [0.088, 0.108, 0.200]], [0.82, [0.047, 0.069, 0.148]],
  [1, [0.025, 0.042, 0.102]]];
function sky(x, up) {
  let at = 0;
  while (at < SKY.length - 2 && SKY[at + 1][0] < up) at++;
  const [a, low] = SKY[at], [b, high] = SKY[at + 1];
  let colour = mix(low, high, clamp((up - a) / (b - a)));
  const glow = Math.exp(-(((x - 0.36) / 0.30) ** 2)) * Math.exp(-up / 0.16);
  colour = colour.map((v, i) => v + glow * [0.50, 0.225, 0.07][i]);
  // Long thin clouds, lit from below.
  const band = fbm(x * 3.2 + 4, up * 21 + 2, 5), cloud = smooth(0.50, 0.74, band) * smooth(0.06, 0.2, up) * smooth(0.8, 0.42, up);
  return mix(colour, mix([0.80, 0.33, 0.20], [0.105, 0.105, 0.185], smooth(0.12, 0.5, up)), cloud * 0.55);
}

/** The hills, the furthest first: how high they stand, how rough, and their colour. */
const HILLS = [
  { high: 0.215, seed: 11, wide: 2.1, rough: 6, colour: [0.235, 0.165, 0.215] },
  { high: 0.160, seed: 47, wide: 2.7, rough: 6, colour: [0.115, 0.095, 0.150] },
  { high: 0.112, seed: 83, wide: 3.4, rough: 6, colour: [0.050, 0.051, 0.090] },
  { high: 0.060, seed: 129, wide: 4.6, rough: 7, colour: [0.014, 0.019, 0.036] },
];
const ridge = HILLS.map(({ high, seed, wide, rough }, n) => Float64Array.from({ length: W }, (_, px) => {
  const x = px / W, valley = 1 - 0.62 * Math.exp(-(((x - 0.37) / (0.13 + n * 0.035)) ** 2));
  let top = high * valley * (0.42 + 1.15 * fbm(x * wide + seed, seed * 0.7, rough));
  // Spruces along the two nearest: three rows that stand close, of uneven height.
  let tree = 0;
  if (n > 1) for (let row = 0; row < 3; row++) {
    const step = (n === 3 ? 0.0043 : 0.0025) * (1 + row * 0.31), at = x / step + row * 0.37, i = Math.floor(at);
    const off = 0.5 + (hash(i, seed + row) - 0.5) * 0.4, f = Math.abs(at - i - off) / 0.62;
    const tall = (n === 3 ? 0.027 : 0.0095) * (0.30 + 0.70 * hash(i, seed + 7 * row) ** 1.6);
    tree = Math.max(tree, tall * Math.max(0, 1 - f ** 0.82));
  }
  top += tree * (0.55 + 0.9 * noise(x * 26, seed));
  return top;
}));

/** The far shore, the hills and the sky, seen from the water's edge. `up` in heights of the picture. */
function above(px, up) {
  const x = px / W;
  let colour = sky(x, clamp(up / HORIZON));
  if (up > 0.33) {
    const cell = [Math.floor(px / 7), Math.floor(up * H / 7)], star = hash(cell[0] + 0.5, cell[1] + 0.5);
    if (star > 0.9965) {
      const d = Math.hypot(px / 7 - cell[0] - 0.5, up * H / 7 - cell[1] - 0.5) * 7;
      colour = colour.map((v) => v + Math.exp(-d * d / 0.9) * smooth(0.33, 0.55, up) * (star - 0.9965) * 130);
    }
  }
  for (let n = 0; n < HILLS.length; n++) {
    const top = ridge[n][Math.max(0, Math.min(W - 1, Math.round(px)))], edge = smooth(-0.0007, 0.0007, top - up);
    if (!edge) continue;
    // Mist lies in the valleys, thickest at the water.
    const mist = Math.exp(-up / (0.022 + 0.012 * (3 - n))) * (0.50 - n * 0.115) * (0.7 + 0.6 * fbm(x * 5 + n * 9, up * 18, 3));
    colour = mix(colour, mix(HILLS[n].colour, [0.46, 0.255, 0.215], clamp(mist)), edge);
  }
  return cabin(px, up, colour);
}

const CABIN = { x: 1372, wide: 74, wall: 25, roof: 21 };
const WINDOW = [1.0, 0.62, 0.24];
function cabin(px, up, colour) {
  const y = up * H - 7, dx = px - CABIN.x, half = CABIN.wide / 2;
  // The bank it stands on.
  const bank = 8 * Math.exp(-((dx / 170) ** 2)) - 1;
  if (up * H < bank) return [0.012, 0.016, 0.026];
  const wall = Math.abs(dx) < half && y > 0 && y < CABIN.wall;
  const roof = y >= CABIN.wall && y < CABIN.wall + CABIN.roof * (1 - Math.abs(dx) / (half + 7));
  const chimney = Math.abs(dx - 19) < 4 && y > CABIN.wall && y < CABIN.wall + 21;
  let out = colour;
  if (wall) out = [0.020, 0.021, 0.030];
  if (roof || chimney) out = [0.011, 0.013, 0.021];
  const lit = Math.abs(dx + 13) < 7.5 && y > 8 && y < 19;
  if (lit) out = Math.abs(dx + 13) < 0.8 || Math.abs(y - 13.5) < 0.7 ? [0.28, 0.13, 0.04] : WINDOW;
  const far = Math.hypot(dx + 13, y - 13.5), halo = Math.exp(-far / 15) * 0.32 + Math.exp(-far / 70) * 0.05;
  if (!lit) out = out.map((v, i) => v + WINDOW[i] * halo);
  // Smoke, straight up and then with the air.
  const rise = y - CABIN.wall - 20;
  if (rise > 0 && rise < 190) {
    const lean = 19 + 0.0009 * rise * rise + 3.4 * Math.sin(rise / 24), wide = 2.2 + rise * 0.062;
    out = mix(out, [0.40, 0.27, 0.28], Math.exp(-(((dx - lean) / wide) ** 2)) * 0.34 * smooth(190, 20, rise));
  }
  return out;
}

const pixels = Buffer.alloc((W * 3 + 1) * H);
const tone = (v) => { const t = v * 1.12, m = (t * (2.51 * t + 0.03)) / (t * (2.43 * t + 0.59) + 0.14); return clamp(m) ** (1 / 2.2); };
for (let py = 0; py < H; py++) {
  const y = py / H, water = y > HORIZON;
  for (let px = 0; px < W; px++) {
    const x = px / W;
    let colour;
    if (!water) colour = above(px, HORIZON - y);
    else {
      // The lake is still: a mirror with long low ripples, wider nearer us.
      const down = (y - HORIZON) / (1 - HORIZON), near = 0.0016 + down * down * 0.03;
      const wave = fbm(x * (9 - 5 * down) + 3, (y - HORIZON) * (190 - 130 * down), 4) - 0.47;
      const fine = noise(x * 40, (y - HORIZON) * 620) - 0.5;
      const up = Math.max(0.0006, (y - HORIZON) * 1.32 + wave * near * 2.6 + fine * near * 0.5);
      const side = clamp(px + wave * (5 + down * 62), 0, W - 1);
      const mirror = above(side, up);
      const deep = mix([0.055, 0.085, 0.145], [0.012, 0.026, 0.052], down);
      colour = mix(mirror, deep, 0.17 + 0.42 * down).map((v, i) => v + Math.max(0, wave) * [0.10, 0.07, 0.07][i] * (1 - down));
      // The window, drawn out on the water.
      const streak = Math.exp(-(((px - CABIN.x + 13 + wave * 34) / (5 + down * 24)) ** 2)) * Math.exp(-down * 4.4);
      colour = colour.map((v, i) => v + WINDOW[i] * streak * (0.32 + 1.5 * Math.max(0, wave + 0.08)));
      colour = mix(colour, [0.42, 0.235, 0.20], Math.exp(-down * 40) * 0.30);
    }
    const from = Math.hypot((x - 0.5) * 1.02, (y - 0.5) * 0.92), dim = 1 - 0.34 * smooth(0.34, 0.78, from);
    const grain = (hash(px * 1.37, py * 2.11) - 0.5) * 0.017, at = py * (W * 3 + 1) + 1 + px * 3;
    for (let i = 0; i < 3; i++) pixels[at + i] = Math.round(255 * clamp(tone(colour[i] * dim) + grain));
  }
}

const table = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc = (data) => { let c = 0xffffffff; for (const byte of data) c = table[(c ^ byte) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc(body), body.length + 4);
  return out;
}
const head = Buffer.alloc(13);
head.writeUInt32BE(W, 0);
head.writeUInt32BE(H, 4);
head.set([8, 2, 0, 0, 0], 8);
writeFileSync(process.argv[2] ?? 'picture.png', Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk('IHDR', head), chunk('IDAT', deflateSync(pixels, { level: 6 })), chunk('IEND', Buffer.alloc(0))]));
