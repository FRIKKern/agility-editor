// In an article a block whose lower edge or corner is pulled down never stops the others from passing each other. On
// the wide page the edge stops where the next block begins. On the phone the blocks below move down.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { startPage } from '../../scripts/lib/start-page.mjs';
import { articleFlow, stepArticle } from '../canvas/article-flow.js';
import { pulled } from '../canvas/drop-shown.js';
import { startResize, updateResize } from '../core/gesture/resize.js';
import { runSteps } from '../ops/run-steps.js';
import { closeGestureRows } from './commit.js';
import { dispatchFrom, mount } from './embed-harness.mjs';

/** @typedef {import('../model/types.js').Section} Section */
const ORDER = ['h1', 'p1', 'img', 'a1'], ROW = 60, COLUMN = 30;
const starts = Array.from({ length: 24 }, (_, i) => i * COLUMN);
const GRID = /** @type {any} */ (
  { colStart: starts, colEnd: starts.map((at) => at + COLUMN), cg: 0, rg: 0, pitch: ROW });
const areaOf = (/** @type {Section} */ page, /** @type {string} */ id) =>
  /** @type {number[]} */ (page.layout.frames.wide.places[id].area);

/** @param {Record<string, number>} aside how many columns each stands to the side @param {number} [air] empty rows
 * above the picture and the button */
function article(aside = {}, air = 0) {
  const page = startPage();
  for (const [id, cols] of Object.entries(aside)) for (const n of [1, 3]) areaOf(page, id)[n] += cols;
  for (const id of ['img', 'a1']) for (const n of [0, 2]) areaOf(page, id)[n] += air;
  return page;
}

/** The page once an edge is let go, as the editor stores it.
 * @param {Section} page @param {string} id @param {string} dir @param {number} rows @param {number} [cols] */
function pull(page, id, dir, rows, cols = 0) {
  const state = updateResize(startResize(page, 'wide', id, dir, { x: 0, y: 0 }, GRID),
    { x: cols * COLUMN, y: rows * ROW });
  const { ops, why } = pulled(/** @type {any} */ ({ section: page, frame: 'wide', ids: [id] }), state);
  equal(why, null);
  return ops.length ? runSteps(page, /** @type {any} */ (closeGestureRows(page, ops))) : page;
}

/** Every block can still pass the next one, both ways, and none lies in the rows of another.
 * @param {Section} page @param {string} why */
function passes(page, why) {
  ORDER.forEach((id, i) => {
    equal(articleFlow(page, 'wide', [id]), true, `${why}: ${id}`);
    for (const step of [-1, 1]) {
      const at = i + step, order = runSteps(page, /** @type {any} */ (stepArticle(page, [id], step))).blocks
        .map((block) => block.id);
      equal(order[ORDER[at] ? at : i], id, `${why}: ${id} by ${step}`);
    }
    if (i) ok(areaOf(page, id)[0] >= areaOf(page, ORDER[i - 1])[2], `${why}: ${id} begins below`);
  });
}

for (const [what, aside] of /** @type {[string, Record<string, number>][]} */ ([['in the column', {}],
  ['with one aside', { p1: 3 }], ['with two aside', { h1: -3, img: 3 }]])) {
  test(`${what}: any edge pulled any way down, and the others pass each other`, () => {
    for (const id of ORDER) for (const dir of ['s', 'se']) for (const rows of [1, 2, 7]) {
      const page = article(aside), next = pull(page, id, dir, rows), why = `${id} ${dir} ${rows}`;
      if (id !== 'a1') deepEqual(next, page, `${why}: there is no room, and nothing is stored`);
      passes(next, why);
    }
  });
}

test('a corner still changes the width, and an edge fills the empty rows there are', () => {
  const page = article({}, 2);
  deepEqual(areaOf(pull(page, 'p1', 'se', 5, -4), 'p1'), [4, 5, 8, 17], 'two rows, and four columns less');
  passes(pull(page, 'p1', 'se', 5, -4), 'with air');
  deepEqual(areaOf(pull(page, 'p1', 's', 1), 'p1'), [4, 5, 7, 21]);
  deepEqual(areaOf(pull(page, 'a1', 's', 3), 'a1'), [11, 5, 15, 21], 'under the last there is always room');
});

test('a page that has such a block already is not changed as it is opened, and pulling the edge up mends it', () => {
  const page = article();
  areaOf(page, 'p1')[2] += 1;
  const { el, details } = mount({ frame: 'wide' }, page);
  deepEqual([el.section, details('ops')], [page, []]);
  deepEqual(pull(page, 'p1', 's', -1), article());
  passes(pull(page, 'p1', 's', -1), 'pulled up again');
});

test('a page that is no article, or has columns, is pulled as before', () => {
  const free = article(), columns = article();
  delete free.layout.article;
  Object.assign(columns.layout.frames.wide.places, { p1: { area: [4, 5, 6, 13] }, img: { area: [4, 13, 9, 21] } });
  for (const page of [free, columns]) equal(areaOf(pull(page, 'p1', 's', 4), 'p1')[2], 10);
});

test('by hand: the lower edge of a text let go over the picture stores nothing, and then the picture passes it', () => {
  const { el, doc, details } = mount({ frame: 'wide' }, article()), before = el.section;
  const block = (/** @type {string} */ id) => /** @type {any} */ (el.querySelector(`[data-block-id="${id}"]`));
  const canvas = /** @type {any} */ (el.querySelector('[data-slot="agility-canvas"]'));
  doc.defaultView.getComputedStyle = () => ({ gridTemplateColumns: '30px '.repeat(24),
    gridTemplateRows: '60px '.repeat(9), borderLeftWidth: '0px', borderTopWidth: '0px' });
  /** @type {number | null} */ let held = null;
  Object.assign(canvas, { getBoundingClientRect: () => ({ left: 0, top: 0, width: 720, height: 540 }),
    setPointerCapture: (/** @type {number} */ n) => { held = n; },
    hasPointerCapture: (/** @type {number} */ n) => held === n, releasePointerCapture: () => { held = null; } });
  for (const id of ORDER) {
    const [top, left, bottom, right] = areaOf(before, id);
    block(id).getBoundingClientRect = () => ({ left: (left - 1) * 30, top: (top - 1) * 60, width: (right - left) * 30,
      height: (bottom - top) * 60, right: (right - 1) * 30, bottom: (bottom - 1) * 60 });
  }
  el.select(['p1']);
  const edge = block('p1').querySelector('[data-resize="s"]');
  ok(edge, 'it has a lower edge to pull');
  const point = (/** @type {string} */ type, /** @type {any} */ at, /** @type {number} */ clientY) => dispatchFrom(at,
    type, { isPrimary: true, button: 0, buttons: 1, pointerId: 7, clientX: 300, clientY });
  point('pointerdown', edge, 300);
  for (const y of [330, 420]) point('pointermove', canvas, y);
  point('pointerup', canvas, 420);
  deepEqual([details('error'), details('ops'), el.section], [[], [], before]);
  el.focusBlock('img');
  dispatchFrom(block('img'), 'keydown', { key: 'ArrowUp', altKey: true });
  deepEqual(el.section.blocks.map((/** @type {{ id: string }} */ { id }) => id), ['h1', 'img', 'p1', 'a1']);
});

test('on the phone, with a text aside on the wide page, a taller block moves those below down, as without', () => {
  const [aside, straight] = [{ p1: 3 }, {}].map((each) => {
    const { el } = mount({ frame: 'compact' }, article(each));
    el.focusBlock('p1');
    const node = () => /** @type {any} */ (el.querySelector('[data-block-id="p1"]'));
    dispatchFrom(node(), 'keydown', { key: 'ArrowDown', altKey: true, shiftKey: true });
    dispatchFrom(node(), 'keyup', { key: 'Shift' });
    return el.section.layout.frames.compact.places;
  });
  deepEqual(aside, straight);
  deepEqual([aside.p1.area, aside.img.area], [[3, 1, 7, 9], [7, 1, 13, 9]]);
});
