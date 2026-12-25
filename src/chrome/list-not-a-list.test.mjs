// A list stored with something else than a list in the place of its items says so in the panel, takes no item, and
// keeps what is stored. A list stored with null, or without items, takes a first one.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { applyBlockPatch } from '../ops/patch-block.js';
import { createBlockInspector } from './block-inspector.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const LINE = 'You can’t add items to this list. What is stored in their place isn’t a list. It stays as it is.';
const WAITS = 'What is stored isn’t a list, so this item can’t go in. Remove it to apply other changes.';
/** What isn't a list, and isn't null. */
const OTHERS = ['Milk, Bread', '', 7, false, { 0: 'Milk', length: 1 }];
const PARAGRAPH = { id: 'p', type: 'paragraph', text: 'Elsewhere' };

/** The panel over this list, and an app that takes an edit at once.
 * @param {import('node:test').TestContext} t @param {Record<string, unknown>} more */
function mount(t, more) {
  const { window } = new JSDOM('<div id=outside tabindex=-1>Outside</div>'), doc = window.document;
  Object.defineProperty(globalThis, 'DOMParser', { configurable: true, value: window.DOMParser });
  t.after(() => Reflect.deleteProperty(globalThis, 'DOMParser'));
  /** @type {any} */ let block = { id: 'l', type: 'list', ...more };
  const available = new Set(['l', 'p']);
  /** @type {any[]} */ const undo = [];
  const show = (/** @type {any} */ one = block, readOnly = false) =>
    inspector.sync({ block: one, readOnly }, available, one !== block);
  const apply = (/** @type {any} */ patch) => {
    const { section, inverse } = applyBlockPatch({ id: 's', blocks: [block], layout: [] }, patch);
    [block] = section.blocks;
    show();
    return inverse;
  };
  const inspector = createBlockInspector(doc, { onPatch(patch) {
    undo.push(apply(patch));
    return true;
  } });
  const { panel } = inspector;
  doc.body.append(panel);
  show();
  const slot = (/** @type {string} */ label) => /** @type {HTMLElement} */ (panel.querySelector(
    `ui-button[aria-label="${label}"] [data-slot=button]`));
  const boxes = () => /** @type {HTMLInputElement[]} */ ([...panel.querySelectorAll('input[name=list-item]')]);
  const add = () => slot('Add item');
  return {
    inspector, show,
    block: () => block, sent: () => undo.length,
    /** Somebody else stores this. @param {Record<string, unknown>} theirs */
    theirs(theirs) { block = { ...block, ...theirs }; show(); },
    undo() { apply(undo.pop()); },
    rows: () => boxes().map(({ value }) => value),
    off: () => add().hasAttribute('data-disabled'),
    applyOff: () => slot('Apply').hasAttribute('data-disabled'),
    /** What Add item says when it takes no more, or ''. */
    says() {
      const line = doc.getElementById(add().getAttribute('aria-describedby') ?? '');
      const lines = [...panel.querySelectorAll('p')].filter((each) => each.textContent === LINE);
      equal(lines.length, line ? 1 : 0, 'the line stands once, and only while the button names it');
      return line?.textContent ?? '';
    },
    marks: () => [...panel.querySelectorAll('ui-field-error:not([hidden])')].map((each) => each.textContent),
    status: () => panel.querySelector('[data-slot=agility-block-errors]')?.textContent ?? '',
    press(/** @type {string} */ label) { slot(label).click(); },
    type(/** @type {string} */ value) {
      const input = /** @type {HTMLInputElement} */ (boxes().at(-1));
      input.focus();
      input.value = value;
      input.dispatchEvent(new window.Event('input'));
    },
    enter() {
      boxes().at(-1)?.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', cancelable: true }));
    },
    /** BarkUI's checkbox isn't defined here, so a click on it does nothing: this is what it does when pressed. */
    order() {
      const box = /** @type {HTMLElement} */ ([...panel.querySelectorAll('ui-checkbox')].find(
        ({ textContent }) => textContent === 'Ordered'));
      box.toggleAttribute('default-checked', true);
      box.dispatchEvent(new window.Event('change'));
    },
    start(/** @type {string} */ value) {
      const input = /** @type {HTMLInputElement} */ (panel.querySelector('input[name=list-start]'));
      input.value = value;
      input.dispatchEvent(new window.Event('input'));
    },
  };
}

for (const items of OTHERS) test(`${JSON.stringify(items)}: no item can be added, and it says why`, (t) => {
  const i = mount(t, { items });
  deepEqual([i.off(), i.says(), i.rows()], [true, LINE, []]);
  i.press('Add item');
  deepEqual([i.rows(), i.inspector.unfinished()], [[], null]);
  i.order();
  i.start('4');
  i.press('Apply');
  deepEqual(i.block(), { id: 'l', type: 'list', items, ordered: true, start: 4 });
});

for (const more of [{ items: null }, {}]) test(`${JSON.stringify(more)}: a first item goes in`, (t) => {
  const i = mount(t, more);
  deepEqual([i.off(), i.says()], [false, '']);
  i.press('Add item');
  i.type('Eggs');
  i.press('Apply');
  deepEqual([i.block().items, i.marks()], [['Eggs'], []]);
  i.undo();
  deepEqual(i.block(), { id: 'l', type: 'list', ...more });
});

for (const items of OTHERS) test(`${JSON.stringify(items)} comes in while an item is written`, (t) => {
  const i = mount(t, { items: ['Milk'] });
  i.press('Add item');
  i.type('Eggs');
  i.theirs({ items });
  deepEqual([i.rows(), i.off(), i.says(), i.marks()], [['Milk', 'Eggs'], true, LINE, [WAITS]]);
  i.enter();
  i.order();
  i.press('Apply');
  deepEqual([i.rows(), i.applyOff(), i.sent()], [['Milk', 'Eggs'], true, 0], 'no row more, and nothing is sent');
  ok(i.inspector.unfinished(), 'the words are named as not in the page');
  i.show(PARAGRAPH);
  match(i.status(), /^Your edit to Item 2 on “.+” wasn’t applied\. What is stored isn’t a list/);
  i.show();
  deepEqual([i.rows(), i.marks(), i.block().items], [['Milk', 'Eggs'], [WAITS], items], 'they are there again');
  i.press('Remove item 2');
  i.press('Apply');
  deepEqual([i.block(), i.marks()], [{ id: 'l', type: 'list', items, ordered: true }, []]);
});

test('rows that are only moved and removed stay out too, also when Ordered goes in', (t) => {
  const i = mount(t, { items: ['Milk', 'Bread', 'Tea'] });
  i.press('Move down item 1');
  i.press('Remove item 3');
  i.theirs({ items: 'Milk, Bread' });
  i.order();
  i.press('Apply');
  deepEqual(i.block(), { id: 'l', type: 'list', items: 'Milk, Bread', ordered: true });
});

test('a list comes back: the line and the mark go, and the item goes in', (t) => {
  const i = mount(t, { items: [] });
  i.press('Add item');
  i.type('Eggs');
  i.theirs({ items: 'Milk' });
  i.theirs({ items: [] });
  deepEqual([i.off(), i.says(), i.marks(), i.rows()], [false, '', [], ['Eggs']]);
  i.press('Apply');
  deepEqual(i.block().items, ['Eggs']);
});

test('no line on a list that is filled from a field, or on a good list', (t) => {
  const i = mount(t, { items: 'Milk', binding: { field: 'shop' } });
  equal(i.says(), '');
  i.theirs({ binding: undefined });
  deepEqual([i.off(), i.says()], [true, LINE]);
  i.theirs({ binding: { field: 'shop' } });
  equal(i.says(), '');
  i.theirs({ binding: undefined, items: ['Milk'] });
  deepEqual([i.off(), i.says(), i.rows()], [false, '', ['Milk']]);
  i.type('Oat milk');
  i.enter();
  deepEqual([i.block().items, i.rows()], [['Oat milk'], ['Oat milk', '']], 'Enter opens the next row as before');
});

test('on a locked page the line stays', (t) => {
  const i = mount(t, { items: 'Milk' });
  i.show(undefined, true);
  deepEqual([i.off(), i.says()], [true, LINE]);
  i.show();
  deepEqual([i.off(), i.says()], [true, LINE]);
});
