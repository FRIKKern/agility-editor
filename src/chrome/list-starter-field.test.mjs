// Opening a list selects the first item that still says its starter words, checked or not, so typing replaces them.
import { deepEqual } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { createBlockInspector } from './block-inspector.js';
import { wireInspectorKeyboard } from './block-inspector-keyboard.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const STARTER = 'Second point';

/** Opens a task list as F2 does. Answers which item has focus, from 0 (-1: none), and its selected words.
 * @param {import('node:test').TestContext} t @param {unknown[]} items */
function opened(t, items) {
  const { window } = new JSDOM();
  Object.defineProperty(globalThis, 'DOMParser', { configurable: true, value: window.DOMParser });
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'DOMParser');
    window.close();
  });
  const { document } = window;
  const block = /** @type {any} */ ({ id: 'l', type: 'list', task: true, items });
  const { panel, sync } = createBlockInspector(document, { onPatch: () => true, onDelete: () => {} });
  document.body.append(panel);
  sync(/** @type {any} */ ({ block, fields: [] }));
  const editor = Object.assign(new window.EventTarget(), { selected: ['l'], section: { blocks: [block] }, fields: [] });
  wireInspectorKeyboard(/** @type {any} */ (editor), panel, () => true);
  editor.dispatchEvent(new window.CustomEvent('bp-agility:edit-block',
    { cancelable: true, detail: { id: 'l', label: 'List' } }));
  const at = /** @type {HTMLInputElement} */ (document.activeElement);
  return [[...panel.querySelectorAll('[name=list-item]')].indexOf(at),
    at.value?.slice(at.selectionStart ?? 0, at.selectionEnd ?? 0) ?? ''];
}

test('a plain item with starter words opens with them selected', (t) => {
  deepEqual(opened(t, ['Milk', STARTER, 'Bread']), [1, STARTER]);
});

test('a checked item with starter words opens with them selected', (t) => {
  deepEqual(opened(t, ['Milk', { text: STARTER, checked: true }, 'Bread']), [1, STARTER]);
});

test('no item opens for starter words that can\'t be written over in its field', (t) => {
  const nested = { text: 'Pack', children: [{ type: 'list', items: [STARTER] }] };
  for (const item of [{ text: [{ text: STARTER }] }, nested, { text: 'Eggs', checked: true }]) {
    deepEqual(opened(t, ['Milk', item]), [-1, ''], JSON.stringify(item));
  }
});
