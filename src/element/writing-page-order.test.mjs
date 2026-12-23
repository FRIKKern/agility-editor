// Agility's own page mounted in its own order (standalone.js): the header, View, and then the writing page. The row is
// Undo, Redo, Wide, Compact, View. While View shows something else than the page as it is, the row says so and stays.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { setImmediate as soon } from 'node:timers/promises';
import { createM1Page } from '../model/m1-page.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

test('on the page itself the row stands in order, and stays while View shows test text', async () => {
  const { window } = new JSDOM(readFileSync(new URL('../../index.html', import.meta.url), 'utf8')
    .replace(/<script[\s\S]*?<\/script>/g, ''), { url: 'http://localhost/', pretendToBeVisual: true });
  const { document, HTMLElement, customElements, Event, CustomEvent, DOMParser, MutationObserver } = window;
  Object.assign(globalThis, { HTMLElement, customElements, Event, CustomEvent, DOMParser, MutationObserver,
    CSS: { escape: (/** @type {string} */ id) => id } });
  await import('./bp-agility.js');
  const { mountHeader, mountMore } = await import('../chrome/standalone-header.js');
  const { mountViewport } = await import('../chrome/viewport-mount.js');
  const editor = /** @type {any} */ (document.querySelector('bp-agility'));
  editor.section = createM1Page();
  mountMore(document);
  mountHeader({ doc: document, editor, nav: document.querySelector('.top nav') });
  const bar = /** @type {HTMLElement} */ (editor.querySelector('[data-slot=agility-bar]'));
  const view = mountViewport(editor, { parent: bar, stay: true });
  const { mountWritingPage } = await import('../chrome/writing-page.js');
  mountWritingPage(document, editor);
  // The buttons in the order they stand, which is Tab's too.
  const row = [...bar.querySelectorAll('ui-button, ui-segmented-control-item, ui-popover-trigger')]
    .filter((node) => !node.closest('ui-popover-content, [data-slot=agility-said]'))
    .map((node) => node.textContent?.trim());
  assert.deepEqual(row, ['Undo', 'Redo', 'Wide', 'Compact', 'View']);
  const on = async () => { await soon(); return !!bar.querySelector('[data-slot=agility-view][data-on]'); };
  assert.equal(await on(), false);
  assert.ok(view.setStress('heading-3x'));
  assert.equal(await on(), true);
  view.setStress('off');
  assert.equal(await on(), false);
  editor.readOnly = false; // as once the page is loaded
  // The first letters in a text are no step yet, and Undo is on for them all the same, for as long as it is open.
  const canvas = bar.parentElement?.querySelector('[data-slot=agility-canvas]');
  const undo = bar.querySelector('ui-button[aria-label=Undo] [data-slot=button]');
  const text = canvas?.appendChild(document.createElement('div'));
  assert.ok(text && undo?.hasAttribute('data-disabled'));
  text.dataset.slot = 'agility-text';
  text.dispatchEvent(new window.Event('input', { bubbles: true }));
  assert.equal(undo.hasAttribute('data-disabled'), false);
  text.remove();
  await soon();
  assert.equal(undo.hasAttribute('data-disabled'), true);
  view.destroy();
});
