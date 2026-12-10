import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { applyBlockPatch } from '../ops/patch-block.js';
import { createBlockInspector } from './block-inspector.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

/** An inspector wired like the editor: an accepted patch updates the block and syncs it back at once. */
function mount(t, items, { refuse = false } = {}) {
  const { window } = new JSDOM('<div id=outside tabindex=-1>Outside</div>');
  Object.defineProperty(globalThis, 'DOMParser', { configurable: true, value: window.DOMParser });
  t.after(() => Reflect.deleteProperty(globalThis, 'DOMParser'));
  const doc = window.document;
  const patches = [];
  /** @type {import('../model/types.js').Block} */ let block = { id: 'l', type: 'list', items };
  const other = { id: 'p', type: 'paragraph', text: 'Elsewhere' };
  const available = new Set(['l', 'p']);
  const inspector = createBlockInspector(doc, {
    onPatch: (patch) => {
      if (refuse) return false;
      patches.push(patch);
      block = applyBlockPatch({ id: 's', blocks: [block], layout: [] }, patch).section.blocks[0];
      inspector.sync({ block }, available, false);
      return true;
    },
  });
  doc.body.append(inspector.panel);
  inspector.sync({ block }, available);
  const panel = inspector.panel;
  const tabbable = () => {
    for (const slot of panel.querySelectorAll('[data-slot=button]')) slot.setAttribute('tabindex', '0');
  };
  tabbable();
  const slot = (label) => /** @type {HTMLElement} */ (
    panel.querySelector(`ui-button[aria-label="${label}"] [data-slot=button]`));
  const box = (label) => /** @type {HTMLInputElement} */ (panel.querySelector(`input[aria-label="${label}"]`));
  return {
    panel, patches, doc, slot, box, tabbable,
    items: () => block.items,
    leaveBlock: () => inspector.sync({ block: other }, available),
    note: () => panel.querySelector('[data-slot=agility-list-note]').textContent,
    status: () => panel.querySelector('[data-slot=agility-block-errors]').textContent,
    disabled: () => slot('Apply').hasAttribute('data-disabled'),
    type(label, value) {
      const input = box(label);
      input.focus();
      input.value = value;
      input.dispatchEvent(new window.Event('input'));
      return input;
    },
    enter: (label) => box(label).dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', cancelable: true })),
    click: (label) => slot(label).dispatchEvent(new window.Event('click')),
  };
}

test('leaving an edited item for Move down applies it and keeps the row, its typing and focus', (t) => {
  const i = mount(t, ['One', 'Two', 'Three']);
  const input = i.type('Item 1', ' First ');
  const down = i.slot('Move down item 1');
  down.focus();
  deepEqual(i.items(), ['First', 'Two', 'Three'], 'Tab to Move down applies the edit');
  equal(i.doc.activeElement, down, 'focus stays on Move down');
  equal(i.box('Item 1'), input, 'the row was kept, not redrawn');
  equal(i.disabled(), true);
  i.click('Move down item 1');
  equal(i.doc.activeElement.getAttribute('aria-label'), 'Move down item 2', 'focus follows the moved row');
  equal(i.disabled(), false);
  i.doc.getElementById('outside').focus();
  deepEqual(i.items(), ['Two', 'First', 'Three'], 'leaving the inspector from a row action applies the move');
  equal(i.patches.length, 2);
});

test('Enter applies, then opens the next item; Enter on that blank item drops it without blocking Apply', (t) => {
  const i = mount(t, ['One', 'Two']);
  i.type('Item 2', 'Second');
  equal(i.enter('Item 2'), false);
  deepEqual(i.items(), ['One', 'Second'], 'Enter applies the list');
  equal(i.doc.activeElement, i.box('Blank item 1'), 'the new item takes focus');
  match(i.note(), /^Blank item 1 is empty, so it will be dropped when the list is applied\.$/);
  equal(i.disabled(), true, 'a blank item alone leaves nothing to apply');
  i.enter('Blank item 1');
  equal(i.box('Blank item 1'), null);
  equal(i.doc.activeElement, i.slot('Add item'), 'Enter on the last, blank item moves on to Add item');
  equal(i.note(), 'Removed the blank item.');
  equal(i.patches.length, 1);

  i.type('Item 1', 'First');
  equal(i.enter('Item 1'), false);
  i.type('Blank item 1', '');
  i.enter('Blank item 1');
  equal(i.doc.activeElement, i.box('Item 2'), 'Enter on a blank item between others moves to the next item');
  deepEqual(i.items(), ['First', 'Second']);

  i.click('Add item');
  i.click('Add item');
  i.tabbable();
  i.type('Item 2', 'Last');
  equal(i.disabled(), false, 'two blank items do not block Apply');
  match(i.note(), /^2 blank items are empty, so they will be dropped/);
  i.doc.getElementById('outside').focus();
  deepEqual(i.items(), ['First', 'Last'], 'blur out of the inspector applies and drops the blanks');
  equal(i.box('Blank item 1'), null);
  equal(i.note(), 'Dropped 2 blank items when the list was applied.');
});

test('a list edit the editor refuses names the item whose words changed, not a blank one', (t) => {
  const i = mount(t, ['One', 'Two'], { refuse: true });
  i.click('Add item');
  i.type('Item 2', 'Changed');
  i.leaveBlock();
  const status = i.status();
  match(status, /^Your edit to Item 2 on “.+” wasn’t applied\. The editor could not apply the change\./);
  ok(!status.includes('Blank item'), status);
});

test('an item that keeps a sublist still needs words, and that names the refusal', (t) => {
  const children = [{ type: 'list', items: ['Nested'] }];
  const i = mount(t, ['One', { text: 'Two', children }]);
  i.type('Item 2', '');
  equal(i.disabled(), true);
  match(i.panel.textContent, /Enter item text or remove this item\./);
  i.leaveBlock();
  match(i.status(), /^Your edit to Item 2 on “.+” wasn’t applied\. Enter item text or remove this item\./);
});
