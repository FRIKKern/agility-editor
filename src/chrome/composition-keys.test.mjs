// Safari can send the key that finished a composition after compositionend, with only keyCode 229 left.
import { deepEqual, equal } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { createM1Page } from '../model/m1-page.js';
import { createBlockPalette } from './block-palette.js';
import { createCommentsPanel } from './comments-panel.js';
import { createPlaceInspector } from './place-inspector.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const composing = [{ isComposing: true }, { keyCode: 229, isComposing: false }];

function field(t, part) {
  const { window } = new JSDOM();
  t.after(() => window.close());
  const { panel, sync } = part(window.document);
  window.document.body.append(panel);
  const type = (selector, value) => {
    const input = panel.querySelector(selector);
    input.focus();
    input.value = value;
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    return input;
  };
  const press = (input, key, options = {}) => {
    const event = new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options });
    input.dispatchEvent(event);
    return event.defaultPrevented;
  };
  return { window, panel, sync, type, press };
}

test('Filter blocks leaves focus and insertion to the author while composing', (t) => {
  const labels = [];
  const { window, panel, sync, type, press } = field(t, (doc) =>
    createBlockPalette(doc, { onInsert: ({ label }) => labels.push(label) }));
  // The palette dispatches its own click in the document's realm.
  const saved = globalThis.Event;
  globalThis.Event = window.Event;
  t.after(() => { globalThis.Event = saved; });
  sync({ section: createM1Page(), frame: 'wide' });
  const input = type('input', 'quo');
  const quote = panel.querySelector('[data-template-id=quote] [data-slot=button]');
  quote.tabIndex = 0; // BarkUI makes the button focusable in the browser.
  for (const options of composing) {
    equal(press(input, 'Enter', options), false);
    equal(press(input, 'ArrowDown', options), false);
    deepEqual(labels, []);
    equal(window.document.activeElement, input);
    equal(input.value, 'quo');
  }
  equal(press(input, 'Enter'), true);
  deepEqual(labels, ['Inserted Quote']);
  equal(press(input, 'ArrowDown'), true);
  equal(window.document.activeElement, quote);
  deepEqual(labels, ['Inserted Quote']);
});

test('Enter finishing a number leaves the row pending until an ordinary Enter', (t) => {
  const ops = [];
  const { sync, type, press } = field(t, (doc) => createPlaceInspector(doc, { onOp: (op) => ops.push(op) }));
  const section = createM1Page();
  sync({ section, frame: 'wide', block: section.blocks[0] });
  const row = type('[name=row]', '9');
  for (const options of composing) {
    equal(press(row, 'Enter', options), false);
    deepEqual(ops, []);
    equal(row.value, '9');
  }
  press(row, 'Enter');
  deepEqual(ops, [{ op: 'place', section: 's1', frame: 'wide', id: 'h1', area: [9, 2, 12, 12] }]);
});

test('a comment keeps its words when the input method uses the post shortcut', (t) => {
  const posted = [];
  const { sync, type, press } = field(t, (doc) => createCommentsPanel(doc, { onAddComment: (c) => posted.push(c) }));
  sync({ section: createM1Page(), selectedIds: ['h1'] });
  const input = type('textarea', ' 庭 ');
  for (const options of composing) {
    for (const shortcut of [{ ctrlKey: true }, { metaKey: true }]) {
      equal(press(input, 'Enter', { ...shortcut, ...options }), false);
      deepEqual(posted, []);
      equal(input.value, ' 庭 ');
    }
  }
  equal(press(input, 'Enter'), false);
  equal(input.value, ' 庭 ');
  equal(press(input, 'Enter', { ctrlKey: true }), true);
  deepEqual(posted, [{ blockId: 'h1', text: '庭', anchor: { kind: 'block', blockId: 'h1' } }]);
  equal(input.value, '');
});
