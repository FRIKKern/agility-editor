// From 1660 px the inspector is a column beside the canvas, not a sheet. The editor focuses a block without scrolling,
// so a block selected or focused outside the window (a new one added at the end, or one reached by the arrows) is
// brought into it here; one already in the window stays where it is.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { createM1Page } from '../model/m1-page.js';
import { mountBlockInspector } from './block-inspector-row.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

test('beside the column, a block focused outside the window, such as a new one at the end, is brought into it', (t) => {
  const { window } = new JSDOM('<bp-agility><div data-slot="agility-canvas"><div data-slot="agility-block" '
    + 'data-block-id="p1" tabindex="0"></div></div></bp-agility><aside class="inspector"></aside>');
  t.after(() => window.close());
  const { document: doc } = window;
  const editor = Object.assign(/** @type {any} */ (doc.querySelector('bp-agility')), {
    section: createM1Page(), selected: ['p1'], fields: [], readOnly: false,
  });
  const inspector = /** @type {HTMLElement} */ (doc.querySelector('.inspector'));
  const style = window.getComputedStyle.bind(window);
  window.getComputedStyle = /** @type {any} */ ((/** @type {Element} */ node) => node === inspector
    ? { position: 'sticky', bottom: 'auto' } : style(node));
  Object.defineProperty(globalThis, 'DOMParser', { configurable: true, value: window.DOMParser });
  try {
    mountBlockInspector(/** @type {any} */ ({ doc, editor, inspector, getDraft: () => undefined }));
  } finally {
    Reflect.deleteProperty(globalThis, 'DOMParser');
  }
  const block = /** @type {HTMLElement} */ (doc.querySelector('[data-block-id=p1]'));
  /** @type {unknown[]} */ const brought = [];
  block.scrollIntoView = /** @type {any} */ ((/** @type {unknown} */ options) => brought.push(options));
  for (const [top, bottom] of [[884, 934], [-120, -70], [300, 350]]) {
    block.getBoundingClientRect = () => /** @type {DOMRect} */ ({ top, bottom });
    block.dispatchEvent(new window.FocusEvent('focusin', { bubbles: true }));
  }
  // jsdom's window is 768 high: below it and above it are brought in; in it, the block stays put.
  assert.deepEqual(brought, [{ block: 'nearest' }, { block: 'nearest' }]);
});
