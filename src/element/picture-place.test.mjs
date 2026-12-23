// A dropped picture lands where the line showed, also on a page with things side by side: in an article's column it
// gets that column's edges, and what stands in the other columns stays; below a layout the line shows the picture's own
// columns, not those of the layout's last part.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { open, SRC } from '../../test-support/picture-new-page.mjs';
import { instantiateTemplate } from '../core/block-templates.js';
import { createM1Page } from '../model/m1-page.js';
import { mountPictureDrop } from './picture-drop.js';

const soon = { timeout: 5000 }, COLUMN = 40, GAP = 10, ROW = 50;

/** Three columns, each a heading over a text, and a quote under them all. */
function columns() {
  const page = createM1Page(), wide = /** @type {any} */ ({}), compact = /** @type {any} */ ({});
  const blocks = [1, 2, 3].flatMap((n) => [{ id: `h${n}`, type: 'heading', level: 2, heading: `Column ${n}` },
    { id: `t${n}`, type: 'paragraph', text: 'Words.' }]);
  for (const [i, [left, right]] of [[5, 9], [11, 15], [17, 21]].entries()) {
    wide[`h${i + 1}`] = { area: [1, left, 2, right] };
    wide[`t${i + 1}`] = { area: [2, left, 3, right] };
  }
  const all = [...blocks, { id: 'q', type: 'quote', text: 'Under all.' }];
  wide.q = { area: [3, 5, 4, 21] };
  all.forEach(({ id }, i) => { compact[id] = { area: [i + 1, 1, i + 2, 9] }; });
  const { frames } = page.layout;
  return { ...page, blocks: all, layout: { ...page.layout, article: true, frames: {
    wide: { ...frames.wide, places: wide }, compact: { ...frames.compact, places: compact } } } };
}
/** The start page as a free page, with a layout below it. @param {string} name */
function layout(name) {
  const section = { ...createM1Page() };
  const { state, blockIds } = instantiateTemplate(name, /** @type {any} */ (
    { section, doc: {}, schema: { type: 'page', fields: [] } }));
  return { page: state.section, ids: blockIds };
}
const areas = (/** @type {any} */ i, frame = 'wide') => Object.fromEntries(Object.entries(
  i.el.section.layout.frames[frame].places).map(([id, { area }]) => [id, area.join()]));
const picture = (/** @type {any} */ i) => i.el.section.blocks.find((/** @type {any} */ { src }) => src === SRC)?.id;

/** Drops a picture at a block, by the road a drop takes. @param {any} i @param {string} at */
async function drop(i, at) {
  const done = i.drop(at);
  i.files.at(-1).done({ src: SRC });
  await done;
  return picture(i);
}

/** The line under a file held over a block, as columns, where every column and every row is as wide and as high.
 * @param {any} i @param {string} at */
function line(i, at) {
  const { doc, window, editor, el } = i, canvas = /** @type {HTMLElement} */ (
    doc.querySelector('[data-slot=agility-canvas]'));
  const box = (/** @type {number[]} */ [r0, c0, r1, c1]) => () => ({ left: (c0 - 1) * (COLUMN + GAP),
    right: (c1 - 1) * (COLUMN + GAP) - GAP, top: (r0 - 1) * (ROW + GAP), bottom: (r1 - 1) * (ROW + GAP) - GAP });
  canvas.dataset.cols = '24';
  canvas.dataset.frame = 'wide';
  Object.assign(canvas.style, { display: 'grid', columnGap: `${GAP}px`, rowGap: `${GAP}px`,
    gridTemplateColumns: Array(24).fill(`${COLUMN}px`).join(' '),
    gridTemplateRows: Array(30).fill(`${ROW}px`).join(' ') });
  canvas.getBoundingClientRect = /** @type {any} */ (() => ({ left: 0, top: 0 }));
  canvas.replaceChildren(...el.section.blocks.map((/** @type {any} */ { id }) => {
    const node = doc.createElement('div');
    Object.assign(node.dataset, { slot: 'agility-block', blockId: id });
    node.getBoundingClientRect = box(el.section.layout.frames.wide.places[id].area);
    return node;
  }));
  Object.assign(window, { CSS: { escape: String }, innerWidth: 2000, innerHeight: 3000 });
  mountPictureDrop(doc, editor);
  doc.querySelector(`[data-block-id="${at}"]`)?.dispatchEvent(Object.assign(new window.Event('dragover',
    { bubbles: true, cancelable: true }), { clientX: 5, clientY: 5,
    dataTransfer: { types: ['Files'], items: [{ kind: 'file' }] } }));
  const { style } = /** @type {HTMLElement} */ (doc.querySelector('[data-slot=agility-drop-mark]'));
  const [left, width, top] = [style.left, style.width, style.top].map(parseFloat);
  return { columns: [Math.round(left / (COLUMN + GAP)) + 1, Math.round((left + width + GAP) / (COLUMN + GAP)) + 1],
    row: (top + GAP) / (ROW + GAP) + 1 };
}

test('in an article with columns it goes into the column it is dropped in, and the others stay', soon, async (t) => {
  for (const [at, left, right] of /** @type {const} */ ([['h3', 17, 21], ['h1', 5, 9]])) {
    const i = open(t, columns()), before = areas(i), shown = line(i, at), id = await drop(i, at), now = areas(i);
    equal(now[id], `2,${left},3,${right}`, 'right under the heading');
    deepEqual([shown.columns, Math.round(shown.row)], [[left, right], 2], 'where the line showed');
    const under = at.replace('h', 't');
    deepEqual(now, { ...before, [id]: now[id], [under]: `3,${left},4,${right}`, q: '4,5,5,21' });
    equal(areas(i, 'compact')[id], `${Number(at[1]) * 2},1,${Number(at[1]) * 2 + 1},9`, 'and in its place on a phone');
    ok(i.el.undo());
    deepEqual(areas(i), before, 'one Undo');
  }
});

test('at the foot of a column only what is in the way moves', soon, async (t) => {
  const i = open(t, columns()), before = areas(i), id = await drop(i, 't2'), now = areas(i);
  deepEqual(now, { ...before, [id]: '3,11,4,15', q: '4,5,5,21' });
});

test('two in one column lie as they were dropped', soon, async (t) => {
  const i = open(t, columns()), one = i.drop('h3', '1.jpg'), two = i.drop('h3', '2.jpg');
  i.files[0].done({ src: SRC + '1' });
  await one;
  i.files[1].done({ src: SRC + '2' });
  await two;
  const now = areas(i), [a, b] = ['1', '2'].map((n) => i.el.section.blocks.find(
    (/** @type {any} */ { src }) => src === SRC + n).id);
  deepEqual([now[a], now[b], now.t3, now.t1], ['2,17,3,21', '3,17,4,21', '4,17,5,21', '2,5,3,9']);
});

for (const name of ['split-feature', 'metric-strip']) {
  test(`below a layout (${name}) on a free page the line stands where the picture lands`, soon, async (t) => {
    const { page, ids } = layout(name);
    // On its picture a dropped one takes that one's place.
    const parts = ids.filter((id) => page.blocks.find((/** @type {any} */ one) => one.id === id)?.type !== 'figure');
    ok(parts.length > 1);
    for (const at of parts) {
      const i = open(t, page), shown = line(i, at), id = await drop(i, at);
      const [row, left, , right] = areas(i)[id].split(',').map(Number);
      deepEqual([shown.columns, Math.round(shown.row)], [[left, right], row]);
    }
  });
}
