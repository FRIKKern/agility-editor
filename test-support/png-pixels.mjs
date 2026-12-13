// Read a small PNG into rows of [r, g, b], as a browser canvas would, so Node tests can draw real images as Terminal
// art, and a Chrome screenshot. Only 8-bit greyscale, RGB or RGBA (alpha dropped), not interlaced.
import { inflateSync } from 'node:zlib';

const CHANNELS = { 0: 1, 2: 3, 6: 4 };

/** @param {number} a @param {number} b @param {number} c */
function paeth(a, b, c) {
  const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

/** @param {Buffer} png @returns {[number, number, number][][]} */
export function pngPixels(png) {
  const width = png.readUInt32BE(16), height = png.readUInt32BE(20), depth = png[24], type = png[25];
  const channels = CHANNELS[type];
  if (depth !== 8 || !channels || png[28] !== 0) throw new TypeError('only 8-bit greyscale, RGB or RGBA PNGs');
  const parts = [];
  for (let at = 8; at < png.length;) {
    const length = png.readUInt32BE(at), kind = png.toString('latin1', at + 4, at + 8);
    if (kind === 'IDAT') parts.push(png.subarray(at + 8, at + 8 + length));
    at += length + 12;
  }
  const data = inflateSync(Buffer.concat(parts));
  const stride = width * channels;
  const rows = [];
  let previous = new Uint8Array(stride);
  for (let y = 0; y < height; y++) {
    const filter = data[y * (stride + 1)];
    const line = Uint8Array.from(data.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)));
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? line[x - channels] : 0, b = previous[x], c = x >= channels ? previous[x - channels] : 0;
      const add = [0, a, b, (a + b) >> 1, paeth(a, b, c)][filter];
      line[x] = (line[x] + add) & 255;
    }
    rows.push(Array.from({ length: width }, (_, x) => {
      const pixel = line.subarray(x * channels, x * channels + channels);
      const [r, g, b] = channels === 1 ? [pixel[0], pixel[0], pixel[0]] : pixel;
      return /** @type {[number, number, number]} */ ([r, g, b]);
    }));
    previous = line;
  }
  return rows;
}
