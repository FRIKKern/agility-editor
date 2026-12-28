// Show in the note under Check page leads to the list item that has the starter words, as Show in the Email and
// Terminal previews does. Over the real editor, its panel, the surface switch and the note (panel-page.mjs).
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { panelPage } from '../../test-support/panel-page.mjs';
import { instantiateTemplate } from '../core/block-templates.js';
import { createM1Page } from '../model/m1-page.js';
import { mountBindingPanel } from './binding-mount.js';
import { mountSurfaceSwitch } from './surface-switch.js';

const MINE = 'Water seedlings', LAST = 'Label pots';
/** How the note's line about a list starts, by the list's first words. */
const LIST = `List “${MINE}” still says its starter words.`;

/** The starting page with a List from + Block that has `items`, saved and compared.
 * @param {import('node:test').TestContext} t @param {(string | { text: string }[])[]} items
 * @param {Record<string, object>} [set] what another block has, by its id */
function open(t, items, set = {}) {
  const i = panelPage(t), { doc, editor } = i, win = /** @type {any} */ (doc.defaultView);
  const { state, blockIds: [list] } = instantiateTemplate('list',
    { section: createM1Page(), doc: {}, schema: { type: 'document', fields: [] } });
  const { section } = state, own = /** @type {Record<string, object>} */ ({ ...set, [list]: { items } });
  editor.section = { ...section, blocks: section.blocks.map((block) => ({ ...block, ...own[block.id] })) };
  const main = /** @type {Element} */ (doc.querySelector('main'));
  const [nav, dock, note] = ['nav', 'div', 'div'].map((name) => main.appendChild(doc.createElement(name)));
  const aside = /** @type {HTMLElement} */ (doc.querySelector('.inspector'));
  /** @type {(() => void)[]} */ const idle = [];
  win.requestIdleCallback = (/** @type {() => void} */ run) => idle.push(run);
  t.after(() => { delete win.requestIdleCallback; });
  const surfaces = mountSurfaceSwitch(nav, dock, editor, note, aside);
  const save = () => {
    surfaces.sync(editor.section, editor.fields, editor.values);
    for (const run of idle.splice(0)) run();
  };
  save();
  /** The one Show on a line with these words. @param {Element} at @param {string} lines @param {string} words */
  const showOn = (at, lines, words) => {
    const found = [...at.querySelectorAll(lines)].filter((line) => line.textContent?.includes(words));
    equal(found.length, 1, `one line says ${words}: ${at.textContent}`);
    const show = /** @type {HTMLElement | null} */ (found[0].querySelector('ui-button [data-slot=button]'));
    ok(show, `${words} has Show`);
    return show;
  };
  return { ...i, list, note, save,
    /** Show on the note's line. @param {string} words */
    inNote: (words) => showOn(note, 'p', words),
    /** Show on the list's row in a preview. @param {'email' | 'tui'} surface */
    inPreview: (surface) => showOn(surfaces.previews[surface].region, 'li', 'Still uses starter words.'),
    /** Presses Show, and tells the field that has the focus: its label and its words. @param {HTMLElement} show */
    land(show) {
      show.focus();
      show.click();
      const at = /** @type {HTMLInputElement} */ (doc.activeElement);
      return [at.getAttribute('aria-label'), at.value];
    },
    rows: () => /** @type {HTMLInputElement[]} */ ([...aside.querySelectorAll('input[name=list-item]')]),
    /** The words in the panel's rows. */
    words() { return this.rows().map(({ value }) => value); },
    /** The author writes in a row. @param {number} row @param {string} words */
    put(row, words) {
      const input = this.rows()[row];
      input.focus();
      input.value = words;
      input.dispatchEvent(new win.Event('input', { bubbles: true }));
    },
    /** Presses each Show for the list, in the note and in both previews. @param {string} line @param {string[]} item */
    everyShow(line, item) {
      for (const show of [this.inNote(line), this.inPreview('email'), this.inPreview('tui')]) {
        deepEqual(this.land(show), item);
      }
    },
    back: () => /** @type {HTMLElement} */ (
      aside.querySelector('[data-slot=agility-difference-return] [data-slot=button]')).click() };
}

/** @type {[string[], string[]][]} a list's items, and the one that has starter words, as the panel names it */
const ONE = [[[MINE, 'Second point', LAST], ['Item 2', 'Second point']],
  [[MINE, LAST, 'Third point'], ['Item 3', 'Third point']]];
for (const [items, item] of ONE) {
  test(`Show in the note opens ${item[0]}, which has the starter words, as Email and Terminal do`, (t) => {
    const i = open(t, items);
    for (const surface of /** @type {const} */ (['email', 'tui'])) {
      deepEqual(i.land(i.inPreview(surface)), item, `Show in ${surface}`);
    }
    const show = i.inNote(LIST);
    deepEqual(i.land(show), item, 'Show in the note');
    deepEqual(i.editor.selected, [i.list]);
    i.back();
    equal(i.doc.activeElement, show, 'Back to Proof returns to that Show');
  });
}

test('Show opens the plain item even when a read-only item above says the same words', (t) => {
  const text = 'Third point', i = open(t, [MINE, [{ text }], text]);
  const shows = [i.inPreview('email'), i.inPreview('tui'), i.inNote(LIST)];
  const landed = shows.map((show) => i.land(show));
  deepEqual(i.words(), [MINE, text, text]);
  deepEqual(i.rows().map((row) => row.readOnly), [false, true, false]);
  deepEqual(landed, [['Item 3', text], ['Item 3', text], ['Item 3', text]]);
});

test('when the item moves and the note says the same, its Show stays, and leads to where the item is now', (t) => {
  const i = open(t, [MINE, 'Second point', LAST]), show = i.inNote(LIST), said = i.note.textContent;
  i.editor.apply({ op: 'patch-block', id: i.list, set: { items: [MINE, LAST, 'Second point'] } });
  deepEqual(i.block(i.list).items, [MINE, LAST, 'Second point']);
  show.focus();
  i.save();
  equal(i.note.textContent, said);
  equal(i.inNote(LIST), show, 'the note is not written again');
  equal(i.doc.activeElement, show, 'so its Show keeps the focus');
  deepEqual(i.land(show), ['Item 3', 'Second point']);
});

test('a blank row the author has opened in the panel is not counted', (t) => {
  const i = open(t, [MINE, 'Second point', LAST]);
  i.select(i.list);
  i.press('Details');
  i.key(i.rows()[0], 'Enter');
  const rows = [MINE, '', 'Second point', LAST];
  deepEqual(i.words(), rows, 'Enter opens a row under the first');
  i.everyShow(LIST, ['Item 2', 'Second point']);
  deepEqual(i.words(), rows, 'and the row is still there');
  equal(i.steps.length, 0, 'nothing has gone into the page');
});

const FIRST = 'List “First point” still says its starter words.';

test('an item removed and written again in a new row is found there', (t) => {
  const i = open(t, ['First point', MINE]);
  i.select(i.list);
  i.press('Details');
  i.key(i.rows()[0], 'Enter');
  i.press('Remove item 1');
  deepEqual(i.words(), ['', MINE]);
  i.put(0, 'First point');
  /** @type {HTMLElement} */ (i.doc.activeElement).blur();
  deepEqual(i.words(), i.block(i.list).items, 'the panel says what the page says');
  equal(i.steps.length, 0, 'so nothing went into the page');
  i.everyShow(FIRST, ['Item 1', 'First point']);
});

test('a row that was emptied, and stays while the focus is in it, is not counted', (t) => {
  const i = open(t, [MINE, 'Second point', LAST]);
  i.select(i.list);
  i.press('Details');
  i.put(0, '');
  const remove = i.button('Remove blank item 1');
  remove.tabIndex = 0; // as BarkUI makes it
  remove.focus();
  equal(i.doc.activeElement, remove);
  deepEqual(i.block(i.list).items, ['Second point', LAST], 'the item is gone from the page');
  deepEqual(i.words(), ['', 'Second point', LAST], 'and its row is left');
  i.save();
  i.everyShow('List “Second point” still says its starter words.', ['Item 1', 'Second point']);
});

test('a row that was opened, written and applied is an item like the others, also under a blank row', (t) => {
  const i = open(t, [MINE, LAST]);
  i.select(i.list);
  i.press('Details');
  i.key(i.rows()[1], 'Enter');
  i.put(2, 'Third point');
  i.key(i.rows()[2], 'Enter');
  deepEqual(i.block(i.list).items, [MINE, LAST, 'Third point']);
  i.key(i.rows()[0], 'Enter');
  deepEqual(i.words().slice(0, 4), [MINE, '', LAST, 'Third point']);
  i.save();
  i.everyShow(LIST, ['Item 3', 'Third point']);
});

test('changes that can’t go into the page yet: Show finds the item where it stands in the panel', (t) => {
  const i = open(t, [MINE, 'Second point', LAST]);
  i.editor.apply({ op: 'patch-block', id: i.list, set: { ordered: true } });
  i.save();
  i.select(i.list);
  i.press('Details');
  i.type('list-start', '1.5');
  i.press('Move up item 2');
  deepEqual(i.words(), ['Second point', MINE, LAST]);
  i.everyShow(LIST, ['Item 1', 'Second point']);
  i.put(0, 'Sow the seeds');
  i.everyShow(LIST, ['Item 1', 'Sow the seeds']);
  i.press('Remove item 1');
  for (const show of [i.inNote(LIST), i.inPreview('email'), i.inPreview('tui')]) {
    i.land(show);
    equal(i.focused(), i.list, 'with its row removed only the list is chosen');
  }
  deepEqual(i.words(), [MINE, LAST]);
  deepEqual(i.block(i.list).items, [MINE, 'Second point', LAST], 'the page is as it was');
});

test('Show opens the first item when that has the starter words, and only the list when two items do', (t) => {
  const first = open(t, ['First point', MINE, LAST]);
  deepEqual(first.land(first.inNote(FIRST)), ['Item 1', 'First point']);
  const two = open(t, [MINE, 'Second point', 'Third point']);
  two.land(two.inNote(LIST));
  equal(two.focused(), two.list);
});

test('Show on a heading, a dead link and a missing picture leads where it did', (t) => {
  const i = open(t, [MINE, 'Second point', LAST],
    { h1: { heading: 'Write a heading' }, a1: { href: '#gone' }, img: { src: '' } });
  const name = () => i.doc.activeElement?.getAttribute('name');
  equal(i.land(i.inNote('Heading “Write a heading” still says its starter words.'))[1], 'Write a heading');
  deepEqual([i.editor.selected, name()], [['h1'], 'heading']);
  equal(i.land(i.inNote(' links to #gone, but no heading'))[1], '#gone');
  deepEqual([i.editor.selected, name()], [['a1'], 'href']);
  i.land(i.inNote(' has no picture yet.'));
  equal(i.focused(), 'img');
});

const BOOK = 'Action “Book” still links to example.com.';
const action = { label: 'Book', href: 'https://example.com/' };

test('Show opens Link URL when only the starter address remains, and editing it keeps the label', (t) => {
  const i = open(t, [MINE, 'Second point'], { a1: action });
  const show = i.inNote(BOOK);
  deepEqual(i.land(show), ['Link URL', action.href]);
  equal(i.doc.activeElement, i.box('href'));
  deepEqual(i.editor.selected, ['a1']);
  i.type('href', '/tickets');
  i.key(i.box('href'), 'Enter');
  deepEqual([i.block('a1').label, i.block('a1').href], ['Book', '/tickets']);
  i.back();
  equal(i.doc.activeElement, show);
  // The list is the only starter row in each preview of the saved page.
  i.everyShow(LIST, ['Item 2', 'Second point']);
  i.save();
  equal(i.note.textContent.includes(BOOK), false);
  ok(i.inNote(LIST));
});

test('Show follows a starter address supplied by a document field to Fill from a field', (t) => {
  const i = open(t, [MINE], { a1: { label: 'Book', href: '/stored', binding: { field: 'booking', mode: 'link' } } });
  const { host } = mountBindingPanel(i.editor, i.note.parentElement, {
    fields: [{ name: 'booking', title: 'Booking', type: 'url' }], values: { booking: action.href },
  });
  i.save();
  i.land(i.inNote(BOOK));
  deepEqual([i.box('href').readOnly, i.box('href').value], [true, action.href]);
  equal(host.contains(i.doc.activeElement), true);
  equal(i.block('a1').href, '/stored');
});

test('Show leaves a locked starter address alone', (t) => {
  const i = open(t, [MINE], { a1: action });
  i.editor.readOnly = true;
  i.land(i.inNote(BOOK));
  equal(i.box('href').readOnly, true);
  equal(i.focused(), 'a1');
});
