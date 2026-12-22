// Go to, for a link that still leads to the template's address: one press opens the link's own field, chosen, also
// when the block's words are the author's own. Where there is no panel, the block has the focus.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { createBlockInspector } from './block-inspector.js';
import { wireInspectorKeyboard } from './block-inspector-keyboard.js';
import { openField } from './open-field.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

/** An editor with one Action, and its panel. @param {any} t @param {string} label */
function mount(t, label) {
  const { window } = new JSDOM('<main></main>'), { document } = window;
  Object.defineProperty(globalThis, 'DOMParser', { configurable: true, value: window.DOMParser });
  t.after(() => { Reflect.deleteProperty(globalThis, 'DOMParser'); window.close(); });
  const block = { id: 'a1', type: 'action', label, href: 'https://example.com/' };
  const editor = document.querySelector('main');
  /** @type {string[]} */ const went = [];
  Object.assign(editor, { selected: [], section: { blocks: [block] }, focusBlock(/** @type {string} */ id) {
    if (id !== block.id) return false;
    went.push(id);
    Object.assign(editor, { selected: [id] });
    return true;
  } });
  const addPanel = () => {
    const { panel, sync } = createBlockInspector(document, { onPatch: () => undefined });
    document.body.append(panel);
    wireInspectorKeyboard(/** @type {any} */ (editor), panel, () => false);
    sync(/** @type {any} */ ({ block }));
    return panel;
  };
  return { document, editor, went, addPanel };
}
const GOAL = { id: 'a1', name: 'Action “Plan your visit”', field: 'href' };

test('the link’s field opens with the address chosen, whatever the words are', (t) => {
  for (const label of ['Plan your visit', 'Name this link']) {
    const { document, editor, went, addPanel } = mount(t, label);
    addPanel();
    equal(openField(editor, GOAL), true);
    const field = /** @type {HTMLTextAreaElement} */ (document.activeElement);
    deepEqual([went, field.name, field.value], [['a1'], 'href', 'https://example.com/'], label);
    deepEqual([field.selectionStart, field.selectionEnd], [0, field.value.length], 'typing takes its place');
  }
});

test('without a panel, or without a field to open, the block alone is gone to', (t) => {
  const { document, editor, went, addPanel } = mount(t, 'Plan your visit');
  equal(openField(editor, GOAL), true);
  ok(document.activeElement === document.body);
  addPanel();
  equal(openField(editor, { id: 'a1', name: GOAL.name }), true);
  ok(document.activeElement === document.body);
  equal(openField(editor, { ...GOAL, id: 'gone' }), false);
  deepEqual(went, ['a1', 'a1']);
});
