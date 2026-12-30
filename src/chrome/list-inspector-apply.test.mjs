import { equal, match, ok } from 'node:assert/strict';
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
