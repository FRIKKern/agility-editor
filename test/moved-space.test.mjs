// The space round a row of columns depends on what stands next to it, so it moves with the blocks. While a block is
// carried or moved by keys only the places are painted again: the space must be the one the page gets once the block is
// there, or it lands elsewhere than it was shown.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { rehearsal } from '../src/canvas/drop-shown.js';
import { renderCanvas } from '../src/canvas/grid.js';
import { runSteps } from '../src/ops/run-steps.js';
import { previewPlaces } from '../src/element/canvas-input.js';
import { columnsPage } from '../test-support/columns-page.mjs';

Object.assign(globalThis, { CSS: { escape: String } });
const { document } = new JSDOM('<x-host><div data-slot="agility-canvas"></div></x-host>').window;
/** @param {any} page @param {string} frame */
function drawn(page, frame) {
  const canvas = document.createElement('div');
  document.querySelector('x-host')?.append(canvas);
  renderCanvas(canvas, page, frame, { selected: [], lifted: null, fitContent: true });
  return canvas;
}
/** @param {Element} canvas */
const space = (canvas) => Object.fromEntries(Array.from(canvas.children, (node) =>
  [node.getAttribute('data-block-id'), /** @type {HTMLElement} */ (node).style.marginBlockStart])
  .filter(([id]) => id));

/** Columns, then a quote and a button, and the same with those two the other way round. */
const PAGES = { columns: columnsPage(3), numbers: columnsPage(3), captions: columnsPage(3) };
for (const block of PAGES.numbers.blocks) {
  if (/^c/.test(block.id)) Object.assign(block, { type: 'callout', tone: 'metric', title: '42', text: 'plots' });
}
for (const block of PAGES.captions.blocks) if (/^c.p$/.test(block.id)) block.caption = 'By the river';
/** @param {any} page @param {string} frame */
function swapped(page, frame) {
  const next = structuredClone(page), { places } = next.layout.frames[frame];
  [places.quote.area, places.button.area] = [places.button.area, places.quote.area];
  return next;
}

for (const [name, page] of Object.entries(PAGES)) for (const frame of ['wide', 'compact']) {
  const after = space(drawn(swapped(page, frame), frame));

  test(`${name}, ${frame}: the page behind a drop has the space the block will land in`, () => {
    const canvas = drawn(page, frame), shown = rehearsal(canvas, () => {});
    canvas.getBoundingClientRect = () => /** @type {any} */ ({ left: 0, top: 0, width: 800 });
    // Held over the upper half of a block, the button goes above it.
    const over = (/** @type {string} */ id) => {
      const { area } = page.layout.frames[frame].places[id];
      const { ops } = shown.propose(/** @type {any} */ ({ section: page, frame, ids: ['button'], flow: false }),
        /** @type {any} */ ({ target: area, ghost: { y: (area[0] - 1) * 10 }, m: { pitch: 10 }, copy: false }));
      const stage = canvas.nextElementSibling?.firstElementChild;
      assert.ok(ops.length && stage, 'it is drawn');
      return [space(stage), space(drawn(runSteps(page, ops), frame))];
    };
    // The copy is drawn for the first place, and only painted for the next.
    const [first, there] = over('quote'), [next, landed] = over('c0p');
    assert.deepEqual(first, there);
    assert.notDeepEqual(landed, there, 'the space moves');
    assert.deepEqual(next, landed);
    shown.end();
  });

  test(`${name}, ${frame}: so has the canvas while a block is moved by keys`, () => {
    const canvas = drawn(page, frame);
    previewPlaces(canvas, swapped(page, frame), frame, ['quote', 'button']);
    assert.deepEqual(space(canvas), after);
    previewPlaces(canvas, page, frame, ['quote', 'button']);
    assert.deepEqual(space(canvas), space(drawn(page, frame)), 'and back');
  });
}
