// A focused block taller than the room above the pinned sheet (an image at phone width and 200 % text) is brought in
// by its top, with room for its ring: its name, words and picture start there. On main it was aligned by its bottom,
// or, already ending above the sheet, left 469 px above the window, so only an empty box and its handles showed.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { createM1Page } from '../model/m1-page.js';
import { mountBlockInspector } from './block-inspector-row.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

test('a block taller than the room shows its top with ring room, a short one comes in by its nearest edge', () => {
  const { window } = new JSDOM('<bp-agility></bp-agility><aside class="inspector"></aside><div class="details"></div>');
  const { document: doc } = window;
  const host = /** @type {any} */ (doc.querySelector('bp-agility'));
  const editor = Object.defineProperties(host, Object.getOwnPropertyDescriptors({
    section: createM1Page(), selected: /** @type {string[]} */ ([]), readOnly: false,
    apply: () => true, focusBlock: () => true,
  }));
  const inspector = /** @type {HTMLElement} */ (doc.querySelector('.inspector'));
  const details = doc.querySelector('.details');
  Object.defineProperty(globalThis, 'DOMParser', { configurable: true, value: window.DOMParser });
  try {
    mountBlockInspector(/** @type {any} */ ({ doc, editor, details, inspector, nav: details,
      getDraft: () => undefined, isBusy: () => false, onBusy: () => () => {}, setFields: () => {} }));
  } finally { Reflect.deleteProperty(globalThis, 'DOMParser'); }
  const block = editor.appendChild(doc.createElement('div'));
  Object.assign(block.dataset, { slot: 'agility-block', blockId: 'img1' });
  /** @type {[object, string][]} */ const lifts = [];
  block.scrollIntoView = (/** @type {object} */ options) => lifts.push([options, block.style.scrollMarginTop]);
  let rect = { top: -469, bottom: 267 };
  block.getBoundingClientRect = () => rect;
  inspector.getBoundingClientRect = () => /** @type {DOMRect} */ ({ top: 520 });
  const style = window.getComputedStyle;
  window.getComputedStyle = (node) => node === inspector ? /** @type {any} */ ({ position: 'sticky', bottom: '0px' })
    : style(node);
  const select = (/** @type {string} */ id) => {
    editor.selected = [id];
    editor.dispatchEvent(new window.Event('bp-agility:select'));
  };

  // After Delete: 736 px tall, over a 520 px room, ending above the sheet. Its top comes in, 16 px down.
  select('img1');
  assert.deepEqual(lifts, [[{ block: 'start', behavior: 'instant' }, '16px']]);
  assert.equal(block.style.scrollMarginTop, '', 'the block\'s own scroll margin is back');
  // Under the sheet too (ArrowUp onto it from below).
  rect = { top: 300, bottom: 1036 };
  select('img1');
  assert.deepEqual(lifts[1], [{ block: 'start', behavior: 'instant' }, '16px']);
  // A block that fits comes in by its nearest edge, as before, above the window as well as under the sheet.
  rect = { top: -120, bottom: 60 };
  select('img1');
  rect = { top: 480, bottom: 600 };
  select('img1');
  assert.deepEqual(lifts.slice(2).map(([options]) => options), [{ block: 'nearest' }, { block: 'nearest' }]);
  // From 1660 px the panel is a column and covers nothing. Pressed with the mouse, a block that is partly in the window
  // stays where it is; chosen by key it comes in, and one that is wholly outside does by mouse too.
  const sheet = window.getComputedStyle, count = lifts.length;
  window.getComputedStyle = (node) => node === inspector ? /** @type {any} */ ({ position: 'static' }) : style(node);
  const press = () => {
    window.dispatchEvent(Object.assign(new window.Event('pointerdown'), { pointerType: 'mouse' }));
    select('img1');
    window.dispatchEvent(new window.Event('pointerup'));
  };
  rect = { top: -100, bottom: 5000 };
  press();
  rect = { top: 700, bottom: 5000 };
  press();
  assert.equal(lifts.length, count, 'the page stays');
  rect = { top: -900, bottom: -20 };
  press();
  assert.equal(lifts.length, count + 1);
  rect = { top: -100, bottom: 5000 };
  window.dispatchEvent(new window.Event('keydown'));
  select('img1');
  assert.equal(lifts.length, count + 2);
  lifts.length = count;
  window.getComputedStyle = sheet;
  // Whole in the room: nothing moves.
  rect = { top: 40, bottom: 500 };
  select('img1');
  assert.equal(lifts.length, 4);
  // At 390 px and 200 % text the 431 px starter image fits after ArrowUp and Delete. Leave it in place.
  for (const [top, room] of [[4, 523], [16, 472]]) {
    inspector.getBoundingClientRect = () => /** @type {DOMRect} */ ({ top: room });
    rect = { top, bottom: top + 431 };
    select('img1');
    assert.equal(lifts.length, 4);
  }
  window.close();
});
