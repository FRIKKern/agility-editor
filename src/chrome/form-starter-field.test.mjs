// Opening a form whose intro still says its starter words selects the intro, never a title the author wrote.
import { deepEqual, equal } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { createBlockInspector } from './block-inspector.js';
import { wireInspectorKeyboard } from './block-inspector-keyboard.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const INTRO = 'Add form instructions.';

/** Opens the form as F2 does, and answers the focused field's name and its selected words. `typed` stands in the
 * fields, by name, and is not stored. @param {import('node:test').TestContext} t @param {Record<string, unknown>} form
 * @param {object[]} [fields] @param {Record<string, string>} [typed] */
function opened(t, form, fields = [], typed = {}) {
  const { window } = new JSDOM();
  Object.defineProperty(globalThis, 'DOMParser', { configurable: true, value: window.DOMParser });
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'DOMParser');
    window.close();
  });
  const { document } = window;
  const block = /** @type {any} */ ({ id: 'f', type: 'form', questions: [{ type: 'text', label: 'When?' }], ...form });
  const { panel, sync } = createBlockInspector(document, { onPatch: () => true, onDelete: () => {} });
  document.body.append(panel);
  sync(/** @type {any} */ ({ block, fields }));
  for (const [name, words] of Object.entries(typed)) {
    const field = /** @type {HTMLInputElement} */ (
      panel.querySelector(`[data-block-type]:not([hidden]) [name="${name}"]`));
    field.value = words;
    field.dispatchEvent(new window.Event('input', { bubbles: true }));
  }
  const editor = Object.assign(new window.EventTarget(), { selected: ['f'], section: { blocks: [block] }, fields });
  wireInspectorKeyboard(/** @type {any} */ (editor), panel, () => true);
  editor.dispatchEvent(new window.CustomEvent('bp-agility:edit-block',
    { cancelable: true, detail: { id: 'f', label: 'Form' } }));
  const { name, value, selectionStart, selectionEnd } = /** @type {HTMLInputElement} */ (document.activeElement);
  return [name, value?.slice(selectionStart ?? 0, selectionEnd ?? 0)];
}

test('a title with the same words as the starter intro is not selected; the intro is', (t) => {
  deepEqual(opened(t, { title: INTRO, intro: INTRO }), ['form-intro', INTRO]);
});

test('a locked starter intro leaves the title open with nothing selected', (t) => {
  const bound = { title: INTRO, intro: INTRO, binding: { field: 'details', mode: 'text' } };
  deepEqual(opened(t, bound, [{ name: 'details', type: 'string' }]), ['form-title', '']);
});

test('a starter title opens first, and the intro once the title is written', (t) => {
  equal(opened(t, { title: 'Form title', intro: INTRO })[0], 'form-title');
  deepEqual(opened(t, { title: 'Visit', intro: INTRO }), ['form-intro', INTRO]);
});

test('words typed in one field are not selected for being what another field starts as', (t) => {
  const starter = { title: 'Form title', intro: INTRO };
  deepEqual(opened(t, starter, [], { 'form-title': INTRO }), ['form-intro', INTRO]);
  deepEqual(opened(t, starter, [], { 'form-title': INTRO, 'form-intro': 'Tell us.' }), ['form-title', '']);
  deepEqual(opened(t, starter, [], { 'form-title': 'Visit', 'form-intro': 'Form title' }), ['form-title', '']);
  deepEqual(opened(t, starter), ['form-title', 'Form title']);
});
