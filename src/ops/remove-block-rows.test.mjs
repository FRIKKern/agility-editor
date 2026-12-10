import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createM1Page } from '../model/m1-page.js';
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
