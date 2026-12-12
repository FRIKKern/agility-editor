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

test('a valid field name with a blank title explains why adding is disabled', (t) => {
  const { window } = new JSDOM('<!doctype html><main></main>');
  const { document } = window;
  const previous = globalThis.DOMParser;
  globalThis.DOMParser = window.DOMParser;
  t.after(() => { globalThis.DOMParser = previous; });
  const { panel, sync } = createBindingPanel(document, { onBind() {}, onUnbind() {}, onCreateField() {} });
  document.querySelector('main').append(panel);
  const block = { id: 'p', label: 'Paragraph', compatibleTypes: ['text'] };
  sync({ block });

  const [name, title] = panel.querySelectorAll('input');
  const add = panel.querySelector('ui-button[aria-label="Add field and fill this block"] [data-slot=button]');
  const change = (/** @type {HTMLInputElement} */ input, /** @type {string} */ text) => {
    input.value = text;
    input.dispatchEvent(new window.Event('input'));
  };
  const description = () => document.getElementById(add.getAttribute('aria-describedby'));
  const disabled = () => add.hasAttribute('data-disabled');
  equal(disabled(), true);
  equal(description(), null);
  change(name, '1summary');
  equal(description(), null, 'the invalid name has its own error');
  change(name, 'summary');
  change(title, '   ');
  equal(disabled(), true);
  equal(description()?.textContent, 'Add a field title to add this field.');
  equal(description()?.getAttribute('role'), 'status');
  change(title, 'Summary');
  equal(disabled(), false);
  equal(description(), null);
  change(title, '');
  equal(disabled(), true);
  equal(description()?.textContent, 'Add a field title to add this field.');
  sync({ block, readOnly: true });
  equal(disabled(), true);
  equal(description(), null, 'typing cannot enable the action while it is read-only');
});
