// Show for a list with a checked item that still says its starter words, over the real editor, its panel, the surface
// switch and the note (panel-page.mjs): it never opens another item, which has the author's own words.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { panelPage } from '../../test-support/panel-page.mjs';
import { instantiateTemplate } from '../core/block-templates.js';
import { createM1Page } from '../model/m1-page.js';
import { mountSurfaceSwitch } from './surface-switch.js';

const SECOND = 'Second point', PREVIEWS = /** @type {const} */ (['email', 'tui']);

/** The starting page with a task list that has `items`, saved and compared.
 * @param {import('node:test').TestContext} t @param {unknown[]} items @param {boolean} [withPlain] */
function open(t, items, withPlain = false) {
  const i = panelPage(t), { doc, editor } = i, win = /** @type {any} */ (doc.defaultView);
  const { state: { section }, blockIds: [list] } = instantiateTemplate('list',
    { section: createM1Page(), doc: {}, schema: { type: 'document', fields: [] } });
  if (withPlain) section.blocks[1] = { id: 'p1', type: 'list', items: ['Bread', SECOND] };
  editor.section = { ...section, blocks: section.blocks.map((block) =>
    block.id === list ? { ...block, task: true, items } : block) };
  const main = /** @type {Element} */ (doc.querySelector('main'));
  const [nav, dock, note] = ['nav', 'div', 'div'].map((name) => main.appendChild(doc.createElement(name)));
  /** @type {(() => void)[]} */ const idle = [];
  win.requestIdleCallback = (/** @type {() => void} */ run) => idle.push(run);
  t.after(() => { delete win.requestIdleCallback; });
  const surfaces = mountSurfaceSwitch(nav, dock, editor, note,
    /** @type {HTMLElement} */ (doc.querySelector('.inspector')));
  surfaces.sync(editor.section, editor.fields, editor.values);
  for (const run of idle.splice(0)) run();
  /** Presses the one Show on a line with these words.
   * @param {Element} at @param {string} lines @param {string} words */
  const press = (at, lines, words) => {
    const found = [...at.querySelectorAll(lines)].filter((line) => line.textContent?.includes(words));
    equal(found.length, 1, `one line says ${words}: ${at.textContent}`);
    const show = /** @type {HTMLElement | null} */ (found[0].querySelector('ui-button [data-slot=button]'));
    ok(show, `${words} has Show`);
    show.focus();
    show.click();
  };
  return { ...i, list,
    inNote: (first = 'Milk') => press(note, 'p', `List “${first}” still says its starter words.`),
    inPreview: (/** @type {'email' | 'tui'} */ surface, first = 'Milk') =>
      press(surfaces.previews[surface].region, 'li', `${first} — Still uses starter words.`),
    field: () => {
      const at = /** @type {HTMLInputElement} */ (doc.activeElement);
      return [at.getAttribute('aria-label'), at.value];
    } };
}

test('Show for a checked item leads to its list, never to the item before it', (t) => {
  const i = open(t, ['Milk', { text: SECOND, checked: true }]);
  for (const press of [i.inNote, ...PREVIEWS.map((surface) => () => i.inPreview(surface))]) {
    press();
    deepEqual([i.focused(), i.editor.selected], [i.list, [i.list]], `focus is on ${i.field()}`);
  }
});

test('Show in the previews opens the plain item with starter words, alone or beside a checked one', (t) => {
  for (const items of [['Milk', SECOND], ['Milk', SECOND, { text: 'Third point', checked: true }]]) {
    const i = open(t, items);
    for (const surface of PREVIEWS) {
      i.inPreview(surface);
      deepEqual(i.field(), ['Item 2', SECOND], `Show in ${surface}`);
    }
  }
});

test('an inherited fieldIndex cannot clear the note or either preview when a checked list joins a plain one', (t) => {
  let reads = 0;
  try {
    Object.defineProperty(Object.prototype, 'fieldIndex', {
      configurable: true, get() { reads++; throw new Error('inherited fieldIndex'); },
    });
    const i = open(t, ['Milk', { text: SECOND, checked: true }], true);
    i.inNote('Bread');
    deepEqual(i.editor.selected, ['p1']);
    i.inNote();
    equal(i.focused(), i.list);
    for (const surface of PREVIEWS) {
      i.inPreview(surface, 'Bread');
      deepEqual(i.field(), ['Item 2', SECOND]);
      i.inPreview(surface);
      equal(i.focused(), i.list);
    }
  } finally {
    Reflect.deleteProperty(Object.prototype, 'fieldIndex');
  }
  equal(reads, 0);
});

test('an inherited fix cannot send Show for a checked starter to Milk', (t) => {
  try {
    Object.defineProperty(Object.prototype, 'fix', { value: 'list-item', writable: true, configurable: true });
    const i = open(t, ['Milk', { text: SECOND, checked: true }]);
    for (const press of [i.inNote, ...PREVIEWS.map((surface) => () => i.inPreview(surface))]) {
      press();
      deepEqual([i.focused(), i.editor.selected], [i.list, [i.list]], `focus is on ${i.field()}`);
    }
  } finally {
    Reflect.deleteProperty(Object.prototype, 'fix');
  }
});
