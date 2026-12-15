// One clock for the entire edit. Each track's unanimated style is the value at the signed frame.
// Changes are discrete unless a move names its easing. Labels that share a cell use adjacent intervals.
import { stitches } from '../lib/stitches.mjs';

export const T = {
  move: [1.1, 1.92], resize: [3.76, 4.68], check: 6.76, widths: [8.1, 9.12, 10.14, 11.16, 12.18],
  drift: 12.76, order: 14, contrast: 15.3, sign: 15.9, still: 17.5, end: 19.1,
};
const step = 'steps(1,end)';
export const glide = 'cubic-bezier(.2,.8,.2,1)';
export const move = (x, y = 0) => `transform:translate(${x}px,${y}px)`;
const styles = [];
export const timeline = () => styles.join('\n');

export function track(points, body) {
  const id = `k${styles.length}`;
  if (points[0][0] !== 0) throw new Error(`${id} needs an opening frame`);
  const base = points.findLast(([at]) => at <= T.still)[1];
  const frames = points.map(([at, value, easing], i) => {
    if (at > T.end || (i && at <= points[i - 1][0])) throw new Error(`${id} out of sequence at ${at}`);
    const curve = easing ? `;animation-timing-function:${easing}` : '';
    return `${+(100 * at / T.end).toFixed(4)}%{${value}${curve}}`;
  });
  styles.push(`.${id}{${base};animation:${id} ${T.end}s ${step} infinite}@keyframes ${id}{${frames.join('')}}`);
  if (typeof body === 'function') return body(id);
  return `<g class="${id}">${body}</g>`;
}

export function show(from, until, body) {
  const points = from ? [[0, 'opacity:0']] : [];
  points.push([from, 'opacity:1'], [until, 'opacity:0']);
  return track(points, body);
}

// The readout and guides switch when the last stitch lands. All tracks reset together at the loop boundary.
export const snap = (at) => at + .2;

// A column is ten stitches. Both ends of an image move on the same tick as its crop and handles.
export function columns(times, body) {
  const shift = (n) => move(n * 20);
  const points = [[0, shift(0)]];
  times.forEach((at, i) => points.push([at, shift(i), 'steps(10,end)'], [snap(at), shift(i + 1)]));
  return track(points, body);
}

export const group = (x, y, body) => `<g transform="translate(${x} ${y})">${body}</g>`;
export const path = (d, color = 'ink') => `<path fill="var(--${color})" d="${d}"/>`;
export const rect = (x, y, w, h, color) => path(`M${x} ${y}h${w}v${h}h-${w}z`, color);
export const glyph = (rows, x, y, color = 'ink', s = 2) => path(stitches(rows, x, y, s), color);
export const repeat = (n, draw) => Array.from({ length: n }, (_, i) => draw(i)).join('');

// A 2 px corner cut with an optional 1 px inset border.
export function box(x, y, w, h, fill, border = '') {
  const cut = (a, b, c, d, color) =>
    path(`M${a + 2} ${b}h${c - 4}v2h2v${d - 4}h-2v2h-${c - 4}v-2h-2V${b + 2}h2z`, color);
  return border ? cut(x, y, w, h, border) + cut(x + 1, y + 1, w - 2, h - 2, fill) : cut(x, y, w, h, fill);
}

export function text(x, y, value, size = 14, weight = 500, color = 'ink', anchor = 'start') {
  return `<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}"`
    + ` fill="var(--${color})"${size === 12 ? ' class="mono"' : ''}>${value}</text>`;
}
