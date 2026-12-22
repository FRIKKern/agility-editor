// A page stored as an article with two to four columns, and what lies on what in it.
import { resolvePlaces } from '../src/canvas/frames.js';

const block = (/** @type {string} */ id) => id === 'title' ? { id, type: 'heading', level: 1, heading: id }
  : /^c.p$/.test(id) ? { id, type: 'figure', src: '/media/start-shape.png', alt: id }
    : /^c.h$/.test(id) ? { id, type: 'heading', level: 2, heading: id } : { id, type: 'paragraph', text: id };
/** Title, `n` columns of picture, heading and text, a quote and a button; read column by column. */
export function columnsPage(n = 3, read = 'columns') {
  const width = [16, 8, 6, 4][n - 1], ids = ['title'], wide = { title: { area: [1, 5, 3, 21] } };
  const cell = (/** @type {number} */ c, /** @type {number} */ r) => {
    const id = `c${c}${'pht'[r]}`;
    ids.push(id);
    wide[id] = { area: [3 + r, 5 + c * width, 4 + r, 5 + (c + 1) * width] };
  };
  for (let i = 0; i < n * 3; i++) read === 'columns' ? cell(Math.floor(i / 3), i % 3) : cell(i % n, Math.floor(i / n));
  ids.push('quote', 'button');
  wide.quote = { area: [6, 5, 7, 21] };
  wide.button = { area: [7, 5, 8, 21] };
  const compact = Object.fromEntries(ids.map((id, i) => [id, { area: [i + 1, 1, i + 2, 9] }]));
  return /** @type {any} */ ({ type: 'section', id: 's', blocks: ids.map(block), layout: { mode: 'place', article: true,
    compactOrder: 'article', grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [], frames: {
      wide: { cols: 24, ref: true, places: wide },
      compact: { cols: 8, pin: { by: 'owner', reason: 'Stacked.' }, places: compact } } } });
}

/** Pairs that lie on each other. */
export function overlaps(/** @type {any} */ page, /** @type {string} */ frame) {
  const all = Object.entries(resolvePlaces(page, frame));
  return all.flatMap(([a, { area: p }], i) => all.slice(i + 1).filter(([, { area: q }]) =>
    p[0] < q[2] && q[0] < p[2] && p[1] < q[3] && q[1] < p[3]).map(([b]) => `${a} on ${b}`));
}
