// Fill from a field names its block, then what fills it: a name that ends a sentence drops its stop before the dash.
import { equal } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { createBindingPanel } from './binding-panel.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

test('a block name that ends a sentence reads "background — not filled from a field"', (t) => {
  const { window } = new JSDOM('<!doctype html><main></main>');
  const { document } = window;
  const previous = globalThis.DOMParser;
  globalThis.DOMParser = window.DOMParser; // the panel parses its markup with the global one
  t.after(() => { globalThis.DOMParser = previous; });
  const panel = createBindingPanel(/** @type {any} */ (document), { onBind() {}, onUnbind() {}, onCreateField() {} });
  document.querySelector('main')?.append(panel.panel);
  const fields = [{ name: 'cover', title: 'Cover', type: 'image' }];
  const block = { id: 'img', label: 'A triangle on a plain background.', compatibleTypes: ['image'] };
  const summary = () => document.querySelector('[data-slot="agility-current-binding"]')?.textContent;
  panel.sync({ block, fields });
  equal(summary(), 'A triangle on a plain background — not filled from a field');
  panel.sync({ block: { ...block, binding: 'cover' }, fields });
  equal(summary(), 'A triangle on a plain background — filled from Cover');
  panel.sync({ block: { ...block, label: 'Wait...' }, fields });
  equal(summary(), 'Wait... — not filled from a field', 'an ellipsis keeps its dots');
});
