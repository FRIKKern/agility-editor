import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBesidePage } from '../../test-support/beside-page.mjs';
import { createM1Page } from '../model/m1-page.js';
import { closeGestureRows } from './close-rows.js';
import { applyRemoveBlock, closeEmptyRows } from './remove-block.js';

// Loose arrays, as stored drafts hold them.
const close = (/** @type {any} */ places) => closeEmptyRows(places);

test('closeEmptyRows moves whole rows, never columns, and leaves a frame it cannot read alone', () => {
  const places = { a: { area: [3, 1, 5, 7] }, b: { area: [3, 7, 4, 13] }, c: { area: [7, 1, 8, 13] } };
  assert.deepEqual(close(places), { a: [3, 1, 5, 7], b: [3, 7, 4, 13], c: [7, 1, 8, 13] });
  assert.deepEqual(places, { a: { area: [1, 1, 3, 7] }, b: { area: [1, 7, 2, 13] }, c: { area: [3, 1, 4, 13] } });
  assert.deepEqual(close(places), {}, 'nothing left to close');
  const odd = { a: { area: [4, 1, 5, 2] }, b: { area: 'top' } };
  assert.deepEqual(close(odd), {});
  assert.deepEqual(odd.a.area, [4, 1, 5, 2]);
});

test('a Patch host cannot delete the block that starts the page, since Undo could not put it back', () => {
  const page = createM1Page();
  assert.throws(() => applyRemoveBlock(page, { op: 'remove-block', id: 'h1' }),
    { message: 'Heading starts the page. Deleting it here would prevent Undo.' });
});

test('a gesture closes the rows it leaves, but never carries the moved block back up onto another block', () => {
  const page = createM1Page();
  const plan = (/** @type {string} */ id, /** @type {number[]} */ area) => Object.fromEntries(closeGestureRows(page,
    [/** @type {any} */ ({ op: 'place', frame: 'compact', id, area })]).map((op) => [op.id, op.area]));
  // Alt+Down (or a drag one row down) on the top heading: it lands a row down, over the paragraph, and row 1 stays.
  // On main row 1 closed, so the heading stayed in row 1 and the paragraph slid up under it.
  assert.deepEqual(plan('h1', [2, 1, 4, 9]), { h1: [2, 1, 4, 9] });
  // Past the last block it lands clear: the two rows it left close, and every block moves up by them.
  assert.deepEqual(plan('h1', [14, 1, 16, 9]), { h1: [12, 1, 14, 9], p1: [1, 1, 4, 9], img: [4, 1, 10, 9],
    a1: [10, 1, 12, 9] });
  // Moved up onto the heading, the paragraph keeps its place and the rows it left close under it, as before.
  assert.deepEqual(plan('p1', [1, 1, 4, 9]), { p1: [1, 1, 4, 9], img: [4, 1, 10, 9], a1: [10, 1, 12, 9] });
});

test('a move down that passes no block keeps its rows open rather than move the blocks beside it up', () => {
  const page = createBesidePage();
  const plan = (/** @type {string} */ id, /** @type {number[]} */ area) => Object.fromEntries(closeGestureRows(page,
    [/** @type {any} */ ({ op: 'place', frame: 'wide', id, area })]).map((op) => [op.id, op.area]));
  // Alt+Down (or a drag one row down) on the heading. On main row 1 closed: the heading went back to row 1 and the
  // paragraph, the image and the action moved up a row instead.
  assert.deepEqual(plan('h1', [2, 1, 3, 3]), { h1: [2, 1, 3, 3] });
  // Two rows down it is wholly below the paragraph, so row 1 closes, as it does for a block that lands clear.
  assert.deepEqual(plan('h1', [3, 1, 4, 3]), { h1: [2, 1, 3, 3], p1: [1, 3, 2, 5], img: [2, 5, 4, 9],
    a1: [4, 5, 5, 9] });
  // The bottom block's row still closes back under it, and nothing else moves.
  assert.deepEqual(plan('a1', [6, 5, 7, 9]), { a1: [5, 5, 6, 9] });
});
