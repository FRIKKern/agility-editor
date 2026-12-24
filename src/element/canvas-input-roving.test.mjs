import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { createCanvas } from './canvas-input.js';
import { createKeyboardLift, handleMoveKey } from './keyboard.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

/** A canvas from createCanvas with three stacked blocks; `lifted` stands in for the controller's lift. */
function canvasOf(lifted = false) {
  const { window } = new JSDOM('<main></main>');
  const { document } = window;
  const canvas = createCanvas(document, /** @type {any} */ ({ lifted: () => lifted, choice: {} }));
  ['a', 'b', 'c'].forEach((id, row) => {
    const node = document.createElement('div');
    Object.assign(node.dataset, { slot: 'agility-block', blockId: id, area: `${row + 1},1,${row + 2},25` });
    node.tabIndex = -1;
    canvas.append(node);
  });
  document.querySelector('main').append(canvas);
  const press = (/** @type {string} */ key, init = {}) => {
    const ev = new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
    document.activeElement.dispatchEvent(ev);
    return { at: document.activeElement.dataset.blockId ?? null, taken: ev.defaultPrevented };
  };
  return { document, canvas, press };
}

test('arrows, Home and End on a block move focus; with nowhere to go they are taken and focus stays', () => {
  const { canvas, press } = canvasOf();
  /** @type {HTMLElement} */ (canvas.firstElementChild).focus();
  assert.deepEqual(press('ArrowDown'), { at: 'b', taken: true });
  assert.deepEqual(press('End'), { at: 'c', taken: true });
  assert.deepEqual(press('ArrowDown'), { at: 'c', taken: true });
  assert.deepEqual(press('ArrowRight'), { at: 'c', taken: true });
  assert.deepEqual(press('Home'), { at: 'a', taken: true });
  assert.deepEqual(press('ArrowUp'), { at: 'a', taken: true });
  assert.deepEqual([...canvas.children].map((node) => /** @type {HTMLElement} */ (node).tabIndex), [0, -1, -1]);
});

test('an arrow right after a click moves focus; one while the pointer is down does not', () => {
  const { document, canvas, press } = canvasOf();
  const first = /** @type {HTMLElement} */ (canvas.firstElementChild);
  first.focus();
  /** @param {string} type */
  const pointer = (type) => first.dispatchEvent(new document.defaultView.Event(type, { bubbles: true }));
  pointer('pointerdown');
  assert.deepEqual(press('ArrowDown'), { at: 'a', taken: false });
  pointer('pointerup');
  assert.deepEqual(press('ArrowDown'), { at: 'b', taken: true });
});

test('modified arrows, and arrows while a block is lifted, are left to the move keys', () => {
  for (const [lifted, init] of [[false, { altKey: true }], [false, { shiftKey: true }], [true, {}]]) {
    const { canvas, press } = canvasOf(/** @type {boolean} */ (lifted));
    /** @type {HTMLElement} */ (canvas.firstElementChild).focus();
    assert.deepEqual(press('ArrowDown', init), { at: 'a', taken: false });
  }
});

test('the canvas is a labelled group that says which keys do what', () => {
  const { canvas } = canvasOf();
  assert.equal(canvas.getAttribute('role'), 'group');
  assert.equal(canvas.getAttribute('aria-label'), 'Canvas');
  assert.match(canvas.getAttribute('aria-description') ?? '', /Arrow keys go from block to block.*Alt with an arrow/);
});

test('not lifted, a plain arrow is left for focus; Alt+arrow moves one cell, Shift or Alt+Shift+arrow resizes', () => {
  /** @type {import('../model/types.js').Section} */
  const section = { type: 'section', id: 's', blocks: [{ id: 'a', type: 'text' }],
    layout: { mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [],
      frames: { wide: { cols: 24, ref: true, pin: { by: 'owner', reason: 'test' },
        places: { a: { area: [2, 2, 4, 6] } } } } } };
  /** @type {[any[], string][]} */ const moves = [];
  const state = { section, ids: ['a'], frame: () => 'wide', drop() {}, cancel() {}, nudge() {}, begin() {},
    move: (/** @type {any[]} */ ops, /** @type {string} */ label) => moves.push([ops, label]) };
  const keys = createKeyboardLift();
  assert.equal(handleMoveKey(keys, { key: 'ArrowUp' }, state), false);
  assert.equal(handleMoveKey(keys, { key: 'ArrowUp', altKey: true }, state), true);
  assert.equal(handleMoveKey(keys, { key: 'ArrowRight', shiftKey: true }, state), true);
  assert.equal(handleMoveKey(keys, { key: 'ArrowUp', altKey: true, shiftKey: true }, state), true);
  assert.deepEqual(moves.map(([ops, label]) => [ops[0].area, label]), [
    [[1, 2, 3, 6], 'Moved Text'], [[2, 2, 4, 7], 'Resized Text'], [[2, 2, 3, 6], 'Resized Text'],
  ]);
});
