// A block a pinned frame does not place has no place there, whatever its id. An id that names an Object.prototype
// member (`constructor`, `toString`, `__proto__`) read the prototype's member as its place: the canvas then crashed
// drawing its resize handles, and the move and drop words crashed on its area. Proved without a browser.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { validateSection } from '../src/model/place.js';
import { moveSaid } from '../src/element/move-said.js';
import { placeOf, renderCanvas, resolvePlaces } from '../src/canvas/grid.js';
import { landedSaid, landingSaid, overlapSaid } from '../src/canvas/landed-said.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const { document } = new JSDOM('<!doctype html>').window;

/** @typedef {import('../src/model/types.js').Section} Section */

const IDS = ['constructor', 'toString', 'valueOf', 'hasOwnProperty', '__proto__'];
const FRAMES = /** @type {const} */ ([['wide', 24], ['compact', 8]]);
const OVERLAP = 'Covers Paragraph. Undo takes it back.';

/** Block `a` across both pinned frames' first two rows, then block `id`, placed only where `box` gives its area (the
 * same in both frames). Parsed from JSON, so a placed `__proto__` is an own key, as on a loaded page.
 * @param {string} id @param {number[]} [box] @returns {Section} */
function page(id, box) {
  const key = JSON.stringify(id);
  const places = (/** @type {number} */ cols) =>
    `{ "a": { "area": [1, 1, 3, ${cols + 1}] }${box ? `, ${key}: { "area": ${JSON.stringify(box)} }` : ''} }`;
  return JSON.parse(`{ "type": "section", "id": "s", "blocks": [{ "type": "paragraph", "id": "a", "text": "First" },
    { "type": "paragraph", "id": ${key}, "text": "Second" }], "layout": { "mode": "place", "relations": [],
    "grid": { "row": "token:row.m", "gap": "token:gap.m" }, "frames": {
      "wide": { "cols": 24, "ref": true, "places": ${places(24)} },
      "compact": { "cols": 8, "pin": { "by": "owner", "reason": "Stacked." }, "places": ${places(8)} } } } }`);
}

/** Each block the canvas draws for `section` in `frame`: id, painted area, resize handles, z-index and words.
 * @param {Section} section @param {string} frame */
function drawn(section, frame) {
  const canvas = document.createElement('section');
  assert.equal(renderCanvas(canvas, section, frame, { selected: [], lifted: null }), true, 'the render commits');
  assert.equal(canvas.dataset.frame, frame);
  return [...canvas.querySelectorAll('[data-slot="agility-block"]')].map((node) => [
    node.getAttribute('data-block-id'), node.getAttribute('data-area'), node.hasAttribute('data-arrangeable'),
    node.querySelectorAll('[data-resize]').length, /** @type {HTMLElement} */ (node).style.zIndex, node.textContent,
  ]);
}

test('placeOf reads own places only', () => {
  const places = JSON.parse('{ "a": { "area": [1, 1, 2, 2] }, "__proto__": { "area": [2, 1, 3, 2] } }');
  assert.deepEqual(placeOf(places, 'a'), { area: [1, 1, 2, 2] });
  assert.deepEqual(placeOf(places, '__proto__'), { area: [2, 1, 3, 2] });
  for (const id of IDS.slice(0, 4)) assert.equal(placeOf(places, id), undefined, id);
  for (const id of IDS) assert.equal(placeOf({}, id), undefined, id);
});

for (const id of IDS) {
  test(`a pinned frame draws an unplaced block named ${id} after the placed ones, without handles`, () => {
    const section = page(id);
    assert.deepEqual(validateSection(section), []);
    for (const [frame, cols] of FRAMES) {
      assert.equal(Object.hasOwn(resolvePlaces(section, frame), id), false, frame);
      assert.deepEqual(drawn(section, frame), [
        ['a', `1,1,3,${cols + 1}`, true, 3, '', 'First'],
        [id, `3,1,4,${cols + 1}`, false, 0, '', 'Second'],
      ], frame);
    }
  });

  test(`a pinned frame still draws a block named ${id} at its own place`, () => {
    const section = page(id, [3, 2, 5, 6]);
    assert.deepEqual(validateSection(section), []);
    for (const [frame] of FRAMES) assert.deepEqual(drawn(section, frame)[1], [id, '3,2,5,6', true, 3, '', 'Second']);
  });

  test(`the move and drop words skip an unplaced block named ${id}, and still see it once placed`, () => {
    const loose = page(id), over = page(id, [2, 1, 4, 5]);
    for (const [frame] of FRAMES) {
      assert.equal(overlapSaid(loose, frame, ['a']), '', frame);
      assert.equal(overlapSaid(loose, frame, [id]), '', frame);
      assert.equal(landedSaid(loose, frame, id, loose), '', frame);
      assert.equal(landingSaid(loose, frame, 'a', loose, loose), '', frame);
      assert.equal(moveSaid(loose, frame, ['a'], false), 'Row 1, column 1.', frame);
      assert.equal(moveSaid(loose, frame, [id], false), '', frame);
      assert.equal(overlapSaid(over, frame, ['a'], loose, undefined, true), OVERLAP.replace('Covers', 'Lies under'),
        frame);
      assert.equal(landingSaid(over, frame, id, over, loose), `Row 2, column 1. ${OVERLAP}`, frame);
    }
  });
}
