// Taking blocks up costs the browser one layout, however many they are: everything is read before anything is written,
// and then once more. In jsdom, where nothing is laid out: a read counts when the page has changed since the last one.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { holdBlocks } from './held-blocks.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

/** `count` blocks, each 100 px under the one before. `corner`: where a fixed box starts, in an app that moves it.
 * @param {number} count @param {number} [corner] */
function page(count, corner = 0) {
  const blocks = Array.from({ length: count }, (_, i) =>
    `<div data-slot="agility-block" data-block-id="b${i}"><p><textarea>old</textarea></p></div>`).join('');
  const { window } = new JSDOM(`<main><div data-slot="agility-canvas" id="c">${blocks}</div></main>`);
  const doc = window.document, canvas = /** @type {HTMLElement} */ (doc.querySelector('#c'));
  const nodes = /** @type {HTMLElement[]} */ ([...canvas.children]);
  let layouts = 0;
  const written = new window.MutationObserver(() => {});
  written.observe(doc, { attributes: true, characterData: true, childList: true, subtree: true });
  const read = () => { if (written.takeRecords().length) layouts++; };
  window.Element.prototype.getBoundingClientRect = function () {
    read();
    const i = nodes.findIndex((node) => node.contains(this));
    if (this === canvas) return new window.DOMRect(40, 60, 600, 900);
    if (i < 0) return new window.DOMRect(corner, corner, 600, 0);
    return new window.DOMRect(this === nodes[i] ? 50 : 55, 70 + 100 * i, 300, 80);
  };
  for (const [name, value] of Object.entries({ scrollY: 0, innerWidth: 1280 })) {
    Object.defineProperty(window, name, { get() { read(); return value; } });
  }
  return { doc, canvas, nodes, layouts: () => layouts };
}
const layerOf = (/** @type {Document} */ doc) => /** @type {HTMLElement} */ (doc.querySelector('[data-held]'));

for (const count of [1, 5]) {
  for (const copy of [false, true]) {
    test(`${count} taken up${copy ? ' to be copied' : ''}: the page is laid out once, also to follow the hand`, () => {
      const { doc, canvas, nodes, layouts } = page(count);
      holdBlocks(canvas, nodes, copy).follow(12, 7, false);
      assert.equal(layouts(), 1);
      assert.equal(layerOf(doc).style.transform, 'translate(12px, 7px)');
    });
  }
}

test('each picture is where its block is, with what is written in it and not yet in the page', () => {
  const { doc, canvas, nodes } = page(2);
  nodes[1].querySelector('textarea').value = 'new';
  const { beside } = holdBlocks(canvas, nodes, false), layer = layerOf(doc);
  const places = /** @type {HTMLElement[]} */ ([...layer.children]);
  assert.deepEqual(places.map(({ style }) => [style.left, style.top, style.width]),
    [['50px', '70px', '300px'], ['50px', '170px', '300px']]);
  assert.deepEqual([...layer.querySelectorAll('textarea')].map(({ value }) => value), ['old', 'new']);
  assert.deepEqual([layer.style.left, beside], ['0px', { left: 15, right: 395 }]);
});

test('in an app that moves the editor the layer goes back to the corner of the window', () => {
  const { doc, canvas, nodes } = page(1, 30);
  holdBlocks(canvas, nodes, false);
  const { left, top } = layerOf(doc).style;
  assert.deepEqual([left, top], ['-30px', '-30px']);
});

test('let go of at once, as with Escape, the page is as it was', () => {
  const { doc, canvas, nodes } = page(3);
  holdBlocks(canvas, nodes, false).release();
  assert.ok(!doc.querySelector('[data-held], [data-above]'));
  assert.deepEqual(nodes.map((node) => node.querySelector('p').style.visibility), ['', '', '']);
});
