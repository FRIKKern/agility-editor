// A block a pinned frame does not place has no place there, whatever its id. An id that names an Object.prototype
// member (`constructor`, `toString`, `__proto__`) read the prototype's member as its place: the canvas then crashed
// drawing its resize handles, and the move and drop words crashed on its area. Proved without a browser.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { validateSection } from '../src/model/place.js';
import { renderCanvas, resolvePlaces } from '../src/canvas/grid.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const { document } = new JSDOM('<!doctype html>').window;
const FRAMES = /** @type {const} */ ([['wide', 24], ['compact', 8]]);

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

for (const id of ['__proto__']) {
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
}
