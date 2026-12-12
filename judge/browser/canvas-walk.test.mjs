import assert from 'node:assert/strict';
import { test } from 'node:test';
import { drawnOrder, modelOf, placesSaid, stepKey, walkOrder, walkPlan } from './canvas-walk.mjs';

const ORDER = ['h1', 'p1', 'img', 'a1'];
const walk = (/** @type {string} */ model, entry = 'h1') => walkPlan(model, ORDER, entry, 'exit')
  .map(({ key, modifiers, stop }) => `${modifiers ? 'Shift+' : ''}${key}>${stop}`);

test('a canvas is roving only when exactly one block is a Tab stop and every other is -1', () => {
  assert.equal(modelOf(['-1', '0', '-1', '-1']), 'roving');
  assert.equal(modelOf(['0', '0', '0', '0']), 'per-block');
  // Anything else is walked with Tab, which fails on every block that is not a Tab stop.
  for (const broken of [['0', '0', '-1', '-1'], ['-1', '-1', '-1', '-1'], ['0', null, '-1', '-1'], ['0'], []]) {
    assert.equal(modelOf(broken), 'per-block', JSON.stringify(broken));
  }
});

test('drawn order goes top to bottom, then left to right, then by the page\'s order on a tie', () => {
  // The M1 page's wide frame: the paragraph and the figure start on the same row, the paragraph to the left.
  const box = (/** @type {string} */ id, /** @type {number} */ top, /** @type {number} */ left) => ({ id, top, left });
  assert.deepEqual(drawnOrder([box('h1', 0, 10), box('p1', 90, 10), box('img', 90.4, 300), box('a1', 200, 10)]), ORDER);
  // Planted: the action is moved up beside the heading, so drawn order is not the page's order.
  assert.deepEqual(drawnOrder([box('h1', 0, 10), box('p1', 90, 10), box('img', 90, 300), box('a1', 0, 300)]),
    ['h1', 'a1', 'p1', 'img']);
  // A block drawn after another in the page's order but above it comes first; level boxes keep the page's order.
  assert.deepEqual(drawnOrder([box('h1', 50, 10), box('p1', 0, 10)]), ['p1', 'h1']);
  assert.deepEqual(drawnOrder([box('h1', 0, 10), box('p1', 0.5, 10)]), ['h1', 'p1']);
});

test('Tab walks the page\'s order, arrows walk drawn order, and a block not drawn stays in the walk, last', () => {
  const drawn = ['h1', 'a1', 'p1', 'img'];
  assert.deepEqual(walkOrder('per-block', ORDER, drawn), ORDER);
  assert.deepEqual(walkOrder('roving', ORDER, drawn), drawn);
  assert.deepEqual(walkOrder('roving', ORDER, ['a1', 'h1', 'ghost']), ['a1', 'h1', 'p1', 'img']);
});

test('the per-block walk tabs through every block in the page\'s order, then out', () => {
  assert.deepEqual(walk('per-block'), ['Tab>block:h1', 'Tab>block:p1', 'Tab>block:img', 'Tab>block:a1', 'Tab>exit']);
});

test('the roving walk enters once, reaches every block by arrow, and leaves with one Tab', () => {
  assert.deepEqual(walk('roving', 'img'), ['Tab>block:img', 'End>block:a1', 'Home>block:h1', 'ArrowDown>block:p1',
    'ArrowDown>block:img', 'ArrowDown>block:a1', 'Home>block:h1', 'Tab>exit', 'Shift+Tab>block:h1']);
});

test('a step on or back is Tab or Shift+Tab per block, ArrowDown or ArrowUp roving', () => {
  assert.deepEqual([false, true].map((back) => stepKey('per-block', back)),
    [{ key: 'Tab', modifiers: 0 }, { key: 'Tab', modifiers: 8 }]);
  assert.deepEqual([false, true].map((back) => stepKey('roving', back)),
    [{ key: 'ArrowDown', modifiers: 0 }, { key: 'ArrowUp', modifiers: 0 }]);
});

test('a block says its place, and selected only when it is; planted: a missing or wrong place fails', () => {
  const said = (/** @type {Record<string, string | null>} */ change = {}) => new Map(ORDER.map((id, i) =>
    [id, { description: id in change ? change[id] : `${i + 1} of 4${id === 'img' ? ', selected' : ''}` }]));
  const oks = (/** @type {Map<string, any>} */ map) => placesSaid(map, ORDER, ['img']).map(({ ok }) => ok);
  assert.deepEqual(oks(said()), [true, true, true, true]);
  assert.deepEqual(oks(said({ img: '3 of 4, selected with 1 other. Drag to move' })), [true, true, true, true]);
  assert.deepEqual(oks(said({ p1: null })), [true, false, true, true]);
  assert.deepEqual(oks(said({ p1: '' })), [true, false, true, true]);
  assert.deepEqual(oks(said({ p1: '3 of 4' })), [true, false, true, true]);
  assert.deepEqual(oks(said({ p1: '2 of 40' })), [true, false, true, true]);
  assert.deepEqual(oks(said({ img: '3 of 4' })), [true, true, false, true], 'the selection is not said');
  assert.deepEqual(oks(said({ h1: '1 of 4, selected' })), [false, true, true, true], 'said selected, but is not');
  assert.deepEqual(oks(new Map()), [false, false, false, false]);
});
