// Opening a list selects the first item that still says its starter words, checked or not, so typing replaces them.
import { deepEqual } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { createBlockInspector } from './block-inspector.js';
import { wireInspectorKeyboard } from './block-inspector-keyboard.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const STARTER = 'Second point';

/** Opens a task list as F2 does. Answers the items' words in the panel, the field that opens, by the name it has
 * there, and the words selected in it. The field is the one told what it belongs to: jsdom focuses no checkbox.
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
  const rows = /** @type {HTMLInputElement[]} */ ([...panel.querySelectorAll('[name=list-item]')]);
  const at = panel.querySelector('[aria-describedby*=agility-inspector-context]');
  const row = rows.find((one) => one === at && one === document.activeElement);
  return { rows: rows.map(({ value }) => value), opens: at?.getAttribute('aria-label') ?? at?.textContent,
    selected: row?.value.slice(row.selectionStart ?? 0, row.selectionEnd ?? 0) ?? '' };
}

test('a plain item with starter words opens with them selected', (t) => {
  deepEqual(opened(t, ['Milk', STARTER, 'Bread']),
    { rows: ['Milk', STARTER, 'Bread'], opens: 'Item 2', selected: STARTER });
});

test('a checked item with starter words opens with them selected', (t) => {
  deepEqual(opened(t, ['Milk', { text: STARTER, checked: true }, 'Bread']),
    { rows: ['Milk', STARTER, 'Bread'], opens: 'Item 2', selected: STARTER });
});

test('without starter words to write over, the list opens at its first field', (t) => {
  const nested = { text: 'Pack', children: [{ type: 'list', items: [STARTER] }] };
  for (const [item, words] of /** @type {const} */ ([[{ text: [{ text: STARTER }] }, STARTER], [nested, 'Pack'],
    [{ text: 'Eggs', checked: true }, 'Eggs']])) {
    deepEqual(opened(t, ['Milk', item]), { rows: ['Milk', words], opens: 'Ordered', selected: '' });
  }
});
