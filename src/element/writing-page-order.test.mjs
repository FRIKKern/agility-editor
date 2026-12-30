// Agility's own page mounted in its own order (standalone.js): the header, View, and then the writing page. Undo and
// Redo stand in the header; Wide, Compact and View in the bar under it. While View shows something else than the page
// as it is, the bar says so and stays.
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
  const row = (/** @type {string} */ part) => [...document.querySelector(part)
    .querySelectorAll('ui-button, ui-segmented-control-item, ui-popover-trigger')]
    .filter((node) => !node.closest('ui-popover-content, [data-slot=agility-said]'))
    .map((node) => node.querySelector('[data-slot=button]')?.textContent?.trim() ?? node.textContent?.trim());
  assert.deepEqual(row('[data-slot=agility-bar]'), ['Wide', 'Compact', 'View']);
  assert.deepEqual(row('.top'), ['Undo', 'Redo', 'More', 'Check page', 'Publish request']);
  // What the page says stands where it is drawn, so Tab reaches Retry save right after Undo and Redo.
  const beforeSaid = document.querySelector('.top [data-slot=agility-said]')?.previousElementSibling;
  assert.equal(beforeSaid?.getAttribute('data-slot'), 'toolbar');
  const on = async () => { await soon(); return !!bar.querySelector('[data-slot=agility-view][data-on]'); };
  assert.equal(await on(), false);
  assert.ok(view.setStress('heading-3x'));
  assert.equal(await on(), true);
  view.setStress('off');
  assert.equal(await on(), false);
  view.destroy();
});
