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
 * @param {import('node:test').TestContext} t @param {unknown[]} items */
function open(t, items) {
  const i = panelPage(t), { doc, editor } = i, win = /** @type {any} */ (doc.defaultView);
  const { state: { section }, blockIds: [list] } = instantiateTemplate('list',
    { section: createM1Page(), doc: {}, schema: { type: 'document', fields: [] } });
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
    inNote: () => press(note, 'p', 'List “Milk” still says its starter words.'),
    inPreview: (/** @type {'email' | 'tui'} */ surface) =>
      press(surfaces.previews[surface].region, 'li', 'Still uses starter words.'),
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
