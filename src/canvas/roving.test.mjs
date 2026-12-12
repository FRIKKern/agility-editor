import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { rovingTarget, syncRoving } from './roving.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

/** A canvas of blocks with [rowStart, colStart, rowEnd, colEnd] areas, in the page's order. */
function canvasOf(/** @type {Record<string, number[]>} */ areas) {
  const { document } = new JSDOM('<main></main>').window;
  const canvas = document.createElement('div');
  canvas.dataset.cols = '24';
  for (const [id, area] of Object.entries(areas)) {
    const node = document.createElement('div');
    node.dataset.slot = 'agility-block';
    node.dataset.blockId = id;
    node.dataset.area = area.join(',');
    node.dataset.arrangeable = '';
    node.setAttribute('aria-selected', 'false');
    canvas.append(node);
  }
  document.querySelector('main').append(canvas);
  /** @param {string} id */
  const block = (id) => /** @type {HTMLElement} */ (canvas.querySelector(`[data-block-id=${id}]`));
  /** @param {string} id @param {string} key */
  const to = (id, key) => rovingTarget(canvas, block(id), key)?.dataset.blockId ?? null;
  return { document, canvas, block, to };
}

// The start page's wide frame: a heading over a paragraph that sits beside a figure, then an action.
const PAGE = { h1: [1, 2, 4, 12], p1: [4, 2, 7, 12], img: [4, 14, 8, 22], a1: [8, 2, 10, 8] };

test('Up and Down follow drawn order and stop at the ends; Home and End go to the first and last', () => {
  const { to } = canvasOf(PAGE);
  assert.deepEqual(['h1', 'p1', 'img', 'a1'].map((id) => to(id, 'ArrowDown')), ['p1', 'img', 'a1', null]);
  assert.deepEqual(['h1', 'p1', 'img', 'a1'].map((id) => to(id, 'ArrowUp')), [null, 'h1', 'p1', 'img']);
  assert.deepEqual([to('img', 'Home'), to('img', 'End'), to('h1', 'Home'), to('a1', 'End')], ['h1', 'a1', null, null]);
  assert.equal(to('h1', 'Enter'), null);
});

test('Left and Right cross only to the nearest block whose rows overlap', () => {
  const { to } = canvasOf({ ...PAGE, far: [5, 23, 6, 25] });
  assert.equal(to('p1', 'ArrowRight'), 'img');
  assert.equal(to('img', 'ArrowRight'), 'far');
  assert.equal(to('img', 'ArrowLeft'), 'p1');
  assert.equal(to('far', 'ArrowLeft'), 'img');
  assert.deepEqual([to('h1', 'ArrowRight'), to('h1', 'ArrowLeft'), to('a1', 'ArrowRight')], [null, null, null]);
});

test('one block holds the Tab stop: the focused one, else the first selected, else the first', () => {
  const { canvas, block } = canvasOf(PAGE);
  const stops = () => [...canvas.children].filter((node) => node.tabIndex === 0).map((node) => node.dataset.blockId);
  syncRoving(canvas);
  assert.deepEqual(stops(), ['h1']);
  block('img').setAttribute('aria-selected', 'true');
  block('a1').setAttribute('aria-selected', 'true');
  syncRoving(canvas);
  assert.deepEqual(stops(), ['img']);
  block('a1').focus();
  syncRoving(canvas);
  assert.deepEqual(stops(), ['a1']);
});

test('each block is described by its place and selection, keeping its own note', () => {
  const { document, canvas, block } = canvasOf(PAGE);
  block('p1').setAttribute('aria-selected', 'true');
  block('a1').setAttribute('aria-description', 'Goes to the top');
  syncRoving(canvas);
  const said = (/** @type {string} */ id) => document.getElementById(block(id).getAttribute('aria-describedby'))
    ?.textContent;
  assert.deepEqual(['h1', 'p1', 'a1'].map(said), ['1 of 4', '2 of 4, selected', '4 of 4. Goes to the top']);
  assert.match(block('h1').getAttribute('aria-keyshortcuts'), /^Enter F2 Space Alt\+ArrowLeft .* Shift\+F2$/);
  block('a1').remove();
  syncRoving(canvas);
  assert.equal(said('img'), '3 of 3');
  assert.equal(document.querySelectorAll('[data-slot=agility-block-positions] span').length, 3);
});

// Window 8 (PR 487) left out 3: a move changes the grid, not the block list, so arrows read where blocks are drawn now.
test('blocks side by side go left to right, whatever order the page lists them in', () => {
  const { to, canvas } = canvasOf({ right: [1, 13, 3, 25], left: [1, 1, 3, 12], below: [3, 1, 5, 25] });
  assert.deepEqual(['left', 'right', 'below'].map((id) => to(id, 'ArrowDown')), ['right', 'below', null]);
  assert.deepEqual(['left', 'right', 'below'].map((id) => to(id, 'ArrowUp')), [null, 'left', 'right']);
  assert.deepEqual([to('below', 'Home'), to('left', 'End')], ['left', 'below']);
  syncRoving(canvas);
  assert.equal(canvas.querySelector('[tabindex="0"]')?.getAttribute('data-block-id'), 'left');
});

test('a block moved to the bottom is reached from the block drawn above it, and is last', () => {
  const { to, canvas, document, block } = canvasOf({ ...PAGE, h1: [10, 2, 12, 12] });
  assert.deepEqual([to('a1', 'ArrowDown'), to('h1', 'ArrowUp'), to('h1', 'ArrowDown')], ['h1', 'a1', null]);
  assert.deepEqual([to('p1', 'ArrowUp'), to('img', 'Home'), to('p1', 'End')], [null, 'p1', 'h1']);
  syncRoving(canvas);
  const said = (/** @type {string} */ id) => document.getElementById(block(id).getAttribute('aria-describedby'))
    ?.textContent;
  assert.deepEqual(['p1', 'img', 'a1', 'h1'].map(said), ['1 of 4', '2 of 4', '3 of 4', '4 of 4']);
});

test('overlapping blocks go by the row they start on, then the column, then the page order on a tie', () => {
  const { to } = canvasOf({ lower: [2, 1, 5, 12], upper: [1, 4, 4, 12], twin: [1, 4, 4, 12], left: [1, 1, 3, 6] });
  const order = ['left', 'upper', 'twin', 'lower'];
  assert.deepEqual(order.map((id) => to(id, 'ArrowDown')), ['upper', 'twin', 'lower', null]);
  assert.deepEqual(order.map((id) => to(id, 'ArrowUp')), [null, 'left', 'upper', 'twin']);
});
