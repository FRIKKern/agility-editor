// What a drag says about other words: only the blocks it covers and didn't cover before, or that it left them clear.
import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { dropWords } from './drop-words.js';
import { dispatchFrom, mount } from './embed-harness.mjs';

const PLACES = { a: [1, 1, 3, 10], b: [1, 5, 3, 14], c: [4, 1, 6, 5], d: [4, 16, 6, 20] };
const page = (/** @type {Record<string, number[]>} */ places) =>
  /** @type {any} */ ({ type: 'section', id: 's', blocks: Object.keys(places).map((id) =>
  ({ id, type: 'paragraph', text: `Words ${id}` })), layout: { mode: 'place', relations: [],
  grid: { row: 'token:row.m', gap: 'token:gap.m' }, frames: { wide: { cols: 24, ref: true,
    places: Object.fromEntries(Object.entries(places).map(([id, area]) => [id, { area: [...area] }])) } } } });

/** Drags `id`, or its right edge, by whole columns and rows of 40 px, with all of `chosen`.
 * @returns {string} the note */
function drag(/** @type {string} */ id, /** @type {number} */ cols, /** @type {number} */ rows,
  { chosen = [id], edge = false, places = /** @type {Record<string, number[]>} */ (PLACES) } = {}) {
  return pull(mount({ frame: 'wide' }, page(places)), id, cols, rows, { chosen, edge });
}

/** @param {ReturnType<typeof mount>} mounted @returns {string} the note */
function pull({ el, doc }, /** @type {string} */ id, /** @type {number} */ cols, /** @type {number} */ rows,
  { chosen = [id], edge = false } = {}) {
  const canvas = /** @type {any} */ (el.querySelector('[data-slot="agility-canvas"]'));
  const block = /** @type {any} */ (el.querySelector(`[data-block-id="${id}"]`));
  doc.defaultView.getComputedStyle = () => ({ gridTemplateColumns: '30px '.repeat(24), columnGap: '10px',
    rowGap: '10px', gridTemplateRows: '30px '.repeat(8), borderLeftWidth: '0px', borderTopWidth: '0px' });
  let held;
  Object.assign(canvas, { getBoundingClientRect: () => ({ left: 0, top: 0 }), setPointerCapture: (n) => { held = n; },
    hasPointerCapture: (n) => held === n, releasePointerCapture: () => { held = null; } });
  for (const each of el.section.blocks) Object.assign(el.querySelector(`[data-block-id="${each.id}"]`),
    { getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 70 }) });
  el.select(chosen);
  const from = edge ? block.querySelector('[data-resize="e"]') : block;
  const send = (type, target, x, y) => dispatchFrom(target, type, { isPrimary: true, button: 0, pointerId: 7,
    clientX: x, clientY: y, shiftKey: false });
  send('pointerdown', from, 500, 440);
  send('pointermove', canvas, 500 + cols * 40, 440 + rows * 40);
  send('pointerup', canvas, 500 + cols * 40, 440 + rows * 40);
  return el.querySelector('[data-slot="agility-key-note"]')?.textContent ?? '';
}

test('an overlap that was there before is not said again: moved, pulled at the edge, or with another block', () => {
  equal(drag('a', 1, 0), '');
  equal(drag('a', 1, 0, { edge: true }), '');
  equal(drag('a', 1, 0, { chosen: ['a', 'c'] }), '');
});

test('a block it did not cover before is said, alone, and so is leaving the others clear', () => {
  const only = (/** @type {string} */ name, how = 'Covers') =>
    `${how} Paragraph “Words ${name}”. Undo takes it back.`;
  equal(drag('c', 0, -3), `Moved Paragraph “Words c”. ${only('a')}`);
  equal(drag('b', 5, 2), `Moved Paragraph “Words b”. ${only('d', 'Lies under')}`,
    'from one to another: only the new one');
  equal(drag('b', 9, 0), 'Moved Paragraph “Words b”. No longer overlaps Paragraph “Words a”.');
  equal(drag('d', 1, 0), '');
});

test('an app says no to a free drop, and then yes to the next: the no is no longer said', async () => {
  const mounted = mount({ frame: 'wide', contract: '0.2' }, page(PLACES)), { el } = mounted;
  const note = () => el.querySelector('[data-slot="agility-key-note"]')?.textContent ?? '';
  const area = () => el.section.layout.frames.wide.places.d.area;
  el.accept = async () => { throw new Error('No room'); };
  pull(mounted, 'd', 1, 0);
  await setImmediate();
  deepEqual([area(), note()], [PLACES.d, 'Could not move Paragraph “Words d”. No room']);
  el.accept = async () => ({ rev: '2', field_revs: {} });
  pull(mounted, 'd', 1, 0);
  await setImmediate();
  deepEqual([area(), note()], [[4, 17, 6, 21], '']);
});

test('each of several blocks counts for itself: a new pair is said, an old one is not, not even more of it', () => {
  const on = 'Moved selected blocks. Covers Paragraph “Words b”. Undo takes it back.';
  const said = (/** @type {number[]} */ a, /** @type {number[]} */ b, /** @type {number[]} */ c,
    /** @type {number} */ cols, chosen = ['a', 'c']) => drag('a', cols, 0, { chosen, places: { a, b, c } });
  equal(said([1, 4, 3, 13], [1, 11, 3, 17], [1, 18, 3, 23], -3), on, 'one lay on it, and now both do');
  equal(said([1, 5, 3, 10], [1, 9, 3, 14], [1, 16, 3, 20], -4), on, 'one leaves it, the other comes');
  equal(said([1, 1, 3, 6], [1, 5, 3, 14], [4, 1, 5, 3], 4, ['a']), '', 'the same pair, more of it');
});

test('only the overlap is shown, and in little room without names: one by its type, several by their number', () => {
  const shown = (/** @type {number[]} */ to) => {
    const before = page(PLACES), now = structuredClone(before);
    now.layout.frames.wide.places.c.area = to;
    const said = dropWords(before, now, 'wide', ['c'], [{ op: 'place', id: 'c' }], 'Moved Paragraph “Words c”', {});
    equal(said?.text, `Moved Paragraph “Words c”. ${said?.how?.shown}`);
    return [said?.how?.shown, said?.how?.short];
  };
  const back = 'Undo takes it back.';
  deepEqual(shown([1, 1, 3, 4]), [`Covers Paragraph “Words a”. ${back}`, `Covers Paragraph. ${back}`]);
  deepEqual(shown([1, 4, 3, 8]), [`Covers Paragraph “Words a” and Paragraph “Words b”. ${back}`,
    `Covers 2 blocks. ${back}`]);
  deepEqual(shown([1, 8, 7, 18]), [
    `Covers Paragraph “Words a” and Paragraph “Words b”. Lies under Paragraph “Words d”. ${back}`,
    `Overlaps 3 blocks. ${back}`]);
});
