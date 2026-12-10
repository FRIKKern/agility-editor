// Terminal's stacking note is one note for the page, listing each group of side-by-side Web blocks that stacks.
import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { richLetterSection } from '../../test-support/rich-letter-page.mjs';
import { webStackGroups } from '../ops/web-placement-loss.js';
import { STACKED, surfaceParity } from './surface-parity-checks.js';

const STACK = 'Web placement becomes a single-column stack.';

test('Terminal says once for the page which groups stack, never pinned to one block', () => {
  const { tui } = surfaceParity(richLetterSection(), 80);
  deepEqual(tui.differences.filter(({ message }) => message === STACKED || message === STACK), [{ message: STACKED,
    groups: [['read', 'also'], ['pic', 'plots'], ['m1', 'm2', 'm3'], ['specs', 'past']] }]);
  equal(tui.differences.filter(({ groups }) => groups).every(({ blockId }) => blockId === undefined), true);
});

test('a group joins every block that shares rows with another, and a group held as columns is not listed', () => {
  const placed = (/** @type {Record<string, number[]>} */ areas) => ({ type: 'section', id: 's',
    blocks: Object.keys(areas).map((id) => ({ id, type: 'paragraph', text: id })),
    layout: { mode: 'place', frames: { wide: { cols: 24, ref: true, places: Object.fromEntries(
      Object.entries(areas).map(([id, area]) => [id, { area }])) } } } });
  // A tall block beside two stacked ones makes one group of three; a block alone makes none.
  const page = placed({ tall: [1, 1, 5, 12], top: [1, 13, 3, 24], low: [3, 13, 5, 24], alone: [5, 1, 7, 24],
    left: [7, 1, 9, 12], right: [7, 13, 9, 24] });
  deepEqual(webStackGroups(page), [['tall', 'top', 'low'], ['left', 'right']]);
  deepEqual(webStackGroups(page, new Set(['tall', 'top', 'low'])), [['left', 'right']]);
  deepEqual(webStackGroups({ type: 'section', blocks: [] }), []);
});

test('a row too narrow to split still reports the stack in both surfaces', () => {
  const ids = ['a', 'b', 'c', 'd', 'e', 'f'];
  const places = Object.fromEntries(ids.map((id, i) => [id, { area: [1, 1 + 4 * i, 3, 5 + 4 * i] }]));
  const narrow = { type: 'section', id: 's', blocks: ids.map((id) => ({ id, type: 'paragraph', text: id })),
    layout: { mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' },
      frames: { wide: { cols: 24, ref: true, places } }, relations: [] } };
  for (const cols of [80, 120]) {
    const { email, tui } = surfaceParity(narrow, cols);
    deepEqual(email.differences.filter(({ message }) => message === STACK), [{ blockId: 'a', message: STACK }]);
    deepEqual(tui.differences.filter(({ message }) => message === STACKED), [{ message: STACKED, groups: [ids] }]);
  }
});
