// Fill from a field names its block, then what fills it: a name that ends a sentence drops its stop before the dash.
import { equal } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { createBindingPanel } from './binding-panel.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

test('a taken name names the field, says where Document field offers it, and a button picks it there', (t) => {
  const { window } = new JSDOM('<!doctype html><main></main>');
  const { document } = window;
  const previous = globalThis.DOMParser;
  globalThis.DOMParser = window.DOMParser;
  t.after(() => { globalThis.DOMParser = previous; });
  const { panel, sync } = createBindingPanel(document, { onBind() {}, onUnbind() {}, onCreateField() {} });
  document.querySelector('main').append(panel);
  const fields = [{ name: 'intro', title: 'Intro', type: 'text' }, { name: 'hero', title: 'Hero', type: 'image' }];
  sync({ block: { id: 'p2', label: 'Paragraph', compatibleTypes: ['text'] }, fields });
  const [name] = panel.querySelectorAll('input');
  const nameField = name.closest('ui-field');
  const error = () => panel.querySelector('ui-field-error').textContent;
  // The button under Field name, before Add field and fill this block.
  const pick = /** @type {HTMLElement} */ (panel.querySelector('[data-slot=agility-field-creation] ui-button'));
  const fill = panel.querySelector('ui-button[aria-label="Fill this block"]');
  const type = (/** @type {string} */ text) => {
    name.value = text;
    name.dispatchEvent(new window.Event('input'));
  };
  equal(pick?.hidden, true, 'no button until the name is taken');
  type('intro');
  equal(error(), '“intro” already exists. Pick Intro from Document field above to fill this block.');
  equal([pick.hidden, pick.textContent, fill.hasAttribute('disabled')].join(), 'false,Pick Intro,true');
  equal(pick.getAttribute('aria-label'), 'Pick Intro from Document field');
  const button = /** @type {HTMLElement} */ (pick.querySelector('[data-slot=button]'));
  equal(button.style.scrollMarginBlock, '8px', 'nearest scroll must include the keyboard focus ring');
  button.dispatchEvent(new window.MouseEvent('click'));
  equal(/** @type {any} */ (panel.querySelector('ui-select')).value, 'intro', 'Document field now has it');
  equal(fill.hasAttribute('disabled'), false, 'one press on Fill this block fills the block from it');
  // Picked, the name has done its work: the box empties, and its error and the button go.
  equal([name.value, nameField.hasAttribute('invalid'), pick.hidden].join(), ',false,true');
  type('hero');
  equal(error(), '“hero” already exists. It can’t fill this block. Choose another name.');
  equal(pick.hidden, true, 'Document field doesn’t offer a field of another type');
});
