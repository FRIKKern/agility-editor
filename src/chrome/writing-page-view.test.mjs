// Agility's own page mounted in its own order (../element/standalone.js): the header first, View after it. While View
// shows something else than the page as it is, the row says so and stays.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { setImmediate as soon } from 'node:timers/promises';
import { createM1Page } from '../model/m1-page.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

test('the row stays while View shows test text, on the page itself', async () => {
  const { window } = new JSDOM(readFileSync(new URL('../../index.html', import.meta.url), 'utf8')
    .replace(/<script[\s\S]*?<\/script>/g, ''), { url: 'http://localhost/', pretendToBeVisual: true });
  const { document, HTMLElement, customElements, Event, CustomEvent, DOMParser, MutationObserver } = window;
  Object.assign(globalThis, { HTMLElement, customElements, Event, CustomEvent, DOMParser, MutationObserver,
    CSS: { escape: (/** @type {string} */ id) => id } });
  await import('../element/bp-agility.js');
  const { mountHeader, mountMore } = await import('./standalone-header.js');
  const { mountViewport } = await import('./viewport-mount.js');
  const editor = /** @type {any} */ (document.querySelector('bp-agility'));
  editor.section = createM1Page();
  mountMore(document);
  mountHeader({ doc: document, editor, nav: document.querySelector('.top nav') });
  const bar = /** @type {HTMLElement} */ (editor.querySelector('[data-slot=agility-bar]'));
  const view = mountViewport(editor, { parent: bar, stay: true });
  const on = async () => { await soon(); return !!bar.querySelector('[data-slot=agility-view][data-on]'); };
  assert.equal(await on(), false);
  assert.ok(view.setStress('heading-3x'));
  assert.equal(await on(), true);
  view.setStress('off');
  assert.equal(await on(), false);
  const order = [...bar.children].map((node) => /** @type {HTMLElement} */ (node).dataset.slot);
  assert.deepEqual(order.filter((slot) => /toolbar|segmented|view$/.test(slot ?? '')),
    ['toolbar', 'segmented-control', 'agility-view'], 'Undo and Redo first, View last');
  view.destroy();
});
