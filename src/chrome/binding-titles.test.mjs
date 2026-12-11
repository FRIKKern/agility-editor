import { deepEqual, equal } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { createBindingPanel } from './binding-panel.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

test('binding labels shorten long titles, say filled from in words and show a path when titles collide', () => {
  const { window } = new JSDOM();
  Object.defineProperty(globalThis, 'DOMParser', { configurable: true, value: window.DOMParser });
  let inspector;
  try {
    inspector = createBindingPanel(window.document, { onBind() {}, onUnbind() {}, onCreateField() {} });
  } finally {
    Reflect.deleteProperty(globalThis, 'DOMParser');
  }
  const { panel, sync } = inspector;
  const title = 'A very long field title for the trail guide that keeps going beyond the space available';
  const short = 'A very long field title for the trail guide…';
  const fields = [
    { name: 'long', title, type: 'text' },
    { name: 'page.title', title: 'Title', type: 'string' },
    { name: 'form.title', title: 'Title', type: 'string' },
  ];
  const block = { id: 'heading', label: 'Heading', compatibleTypes: ['string', 'text'] };
  const summary = panel.querySelector('[data-slot=agility-current-binding]').lastElementChild;
  const picker = /** @type {HTMLElement & { items: { label: string }[] }} */ (panel.querySelector('ui-select'));

  sync({ block: { ...block, binding: 'long' }, fields });
  equal(summary.textContent.trimStart(), short);
  // In words, and the hover names the field as the author named it, never its internal `doc.` path.
  equal(summary.parentElement.textContent, `Heading — filled from ${short}`);
  equal(summary.getAttribute('title'), title);
  deepEqual(picker.items.map(({ label }) => label), [short, 'Title (page.title)', 'Title (form.title)']);
  equal(panel.querySelector('input[aria-label="Field title"]').getAttribute('maxlength'), '120');

  sync({ block: { ...block, binding: 'form.title' }, fields });
  equal(summary.textContent.trimStart(), 'Title (form.title)');
});
