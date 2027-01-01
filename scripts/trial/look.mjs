// Whether a picture shows what the page says is selected: the pixel just over each letter, before and during the drag.
import { inflateSync } from 'node:zlib';

/** A browser's own PNG as one array of bytes. @param {Buffer} png */
function pixels(png) {
  const width = png.readUInt32BE(16), height = png.readUInt32BE(20), deep = png[24] / 8;
  const channels = /** @type {Record<number, number>} */ ({ 2: 3, 6: 4 })[png[25]], parts = [];
  if (!channels || (deep !== 1 && deep !== 2) || png[28]) throw new Error(`a PNG of kind ${png[24]}/${png[25]}`);
  for (let at = 8, size; at < png.length; at += size + 12) {
    size = png.readUInt32BE(at);
    if (png.toString('latin1', at + 4, at + 8) === 'IDAT') parts.push(png.subarray(at + 8, at + 8 + size));
  }
  const raw = inflateSync(Buffer.concat(parts)), step = channels * deep, row = width * step;
  const out = new Uint8Array(row * height);
  for (let y = 0; y < height; y++) {
    const kind = raw[y * (row + 1)];
    for (let x = 0; x < row; x++) {
      const at = y * row + x, a = x < step ? 0 : out[at - step], b = y ? out[at - row] : 0;
      const c = x < step || !y ? 0 : out[at - row - step], p = a + b - c;
      const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)];
      const add = [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][kind];
      out[at] = raw[y * (row + 1) + 1 + x] + add;
    }
  }
  return { width, at: (/** @type {number} */ x, /** @type {number} */ y) =>
    [0, 1, 2].map((i) => out[Math.floor(y) * row + Math.floor(x) * step + i * deep]) };
}

/** @param {Buffer} before @param {Buffer} during @param {{ out: any[], width: number }} points
 * @param {[string, number, number][]} marked what the page says is selected
 * @returns {{ marked: string, others: string, colour: string, wrong: string }} */
export function looks(before, during, points, marked) {
  const was = pixels(before), now = pixels(during), scale = now.width / points.width;
  const count = { in: 0, inAll: 0, out: 0, outAll: 0 }, /** @type {Record<string, number>} */ colours = {};
  for (const [id, i, x, y] of points.out) {
    const a = was.at(x * scale, y * scale), b = now.at(x * scale, y * scale);
    const other = a.some((value, n) => Math.abs(value - b[n]) > 6);
    if (marked.some(([each, from, to]) => each === id && i >= from && i < to)) {
      count.inAll++;
      if (!other) continue;
      count.in++;
      colours[b.join()] = (colours[b.join()] ?? 0) + 1;
    } else { count.outAll++; count.out += Number(other); }
  }
  const [colour = 'none'] = Object.entries(colours).sort((a, b) => b[1] - a[1])[0] ?? [];
  const wrong = !count.inAll ? 'no selected letter was in sight'
    : count.in < count.inAll * 0.95 ? 'selected letters are not painted'
      : count.out > count.outAll * 0.05 ? 'letters that are not selected are painted' : '';
  return { marked: `${count.in}/${count.inAll}`, others: `${count.out}/${count.outAll}`, colour, wrong };
}
