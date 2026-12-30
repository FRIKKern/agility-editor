// The canvas and its blocks are read once per call, through members no planted prototype key supplies: no getter,
// setter, trap or replaced built-in decides a block, a target or a note, and a canvas that cannot be read gives none.
import assert from 'node:assert/strict';
import test from 'node:test';
import { drawnBlocks } from './roving.js';
/** @typedef {import('./roving-harness.mjs').Fake} Fake */
import { attr, canvasOf, sync, target } from './roving-harness.mjs';

test('article flow walks the page order, a free grid the drawn order, and a long list sorts stably', () => {
  const { canvas, blocks, main } = canvasOf({ a: [3, 1, 4, 5], b: [1, 1, 2, 5], c: [1, 1, 2, 5] });
  const place = (/** @type {Fake} */ block) => {
    const notes = /** @type {Fake[]} */ (/** @type {Fake} */ (main.childNodes[1]).childNodes);
    return notes.find((note) => attr(note, 'id') === attr(block, 'aria-describedby'))?.textContent;
  };
  const walk = () => [target(canvas, blocks.b, 'ArrowDown'), target(canvas, blocks.a, 'Home'),
    target(canvas, blocks.c, 'End')];
  sync(canvas);
  assert.deepEqual(walk(), [blocks.c, blocks.b, blocks.a]);
  assert.deepEqual([place(blocks.a), place(blocks.b), place(blocks.c)], ['3 of 3', '1 of 3', '2 of 3']);
  canvas.setAttribute('data-article-flow', '');
  sync(canvas);
  assert.deepEqual(walk(), [blocks.c, null, null]);
  assert.deepEqual([place(blocks.a), place(blocks.b), place(blocks.c)], ['1 of 3', '2 of 3', '3 of 3']);
  assert.deepEqual(drawnBlocks(/** @type {never} */ (canvas)), [blocks.b, blocks.c, blocks.a]);
  /** @type {Record<string, number[]>} */ const many = {};
  const n = 4000;
  for (let i = 0; i < n; i++) many[`k${i}`] = [n - (i >> 1), 1, n - (i >> 1) + 1, 5];
  const long = canvasOf(many), want = [];
  for (let i = n - 2; i >= 0; i -= 2) want.push(long.blocks[`k${i}`], long.blocks[`k${i + 1}`]);
  assert.deepEqual(drawnBlocks(/** @type {never} */ (long.canvas)), want);
});
