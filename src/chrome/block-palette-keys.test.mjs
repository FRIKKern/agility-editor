// Keys and pointer in "+ Block": one row is chosen, the arrows and the pointer choose another, and Enter adds it.
import { deepEqual, equal } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { createM1Page } from '../model/m1-page.js';
import { createBlockPalette } from './block-palette.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

/** @param {import('node:test').TestContext} t */
function mount(t, { section = true } = {}) {
  const { window } = new JSDOM(''), { document } = window, saved = globalThis.Event;
  globalThis.Event = window.Event; // the palette sends its own click in the document's realm
  t.after(() => { globalThis.Event = saved; window.close(); });
  /** @type {string[]} */ const added = [];
  const palette = createBlockPalette(document, { onInsert: ({ label }) => added.push(label.replace('Inserted ', '')) });
  if (section) palette.sync({ section: createM1Page(), frame: 'wide' });
  document.body.append(palette.panel);
  const input = /** @type {HTMLInputElement} */ (palette.panel.querySelector('input'));
  const rows = /** @type {HTMLElement[]} */ ([...palette.panel.querySelectorAll('[data-slot=button]')]);
  for (const row of rows) row.tabIndex = 0; // BarkUI makes them focusable in the browser
  const row = (/** @type {string} */ id) => /** @type {HTMLElement} */ (
    palette.panel.querySelector(`[data-template-id=${id}] [data-slot=button]`));
  input.focus();
  return {
    window, palette, added, input, row, status: palette.panel.querySelector('[role=status]'),
    at: () => document.activeElement?.closest('[data-template-id]')?.getAttribute('data-template-id')
      ?? (document.activeElement === input ? 'filter' : ''),
    chosen: () => rows.filter((each) => each.getAttribute('aria-current') === 'true')
      .map((each) => each.closest('[data-template-id]')?.getAttribute('data-template-id')).join(),
    filter(/** @type {string} */ words) {
      input.focus();
      input.value = words;
      input.dispatchEvent(new window.Event('input', { bubbles: true }));
    },
    /** Presses keys where the focus is, and says whether the last was used. */
    press(/** @type {string} */ key, /** @type {object} */ extra = {}) {
      const event = new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...extra });
      document.activeElement?.dispatchEvent(event);
      return event.defaultPrevented;
    },
    /** Moves the pointer to a place, over a row. */
    point(/** @type {string} */ id, /** @type {number} */ y, pointerType = 'mouse') {
      const event = new window.MouseEvent('pointermove', { bubbles: true, clientX: 5, clientY: y });
      row(id).dispatchEvent(Object.assign(event, { pointerType }));
    },
  };
}

test('the first row is chosen as it opens, Down and Up choose others, and Enter adds the chosen one', (t) => {
  const { added, at, chosen, input, press } = mount(t);
  equal(chosen(), 'heading');
  equal(input.getAttribute('aria-description'), 'Enter adds Heading.');
  for (const id of ['paragraph', 'image', 'quote']) {
    equal(press('ArrowDown'), true);
    deepEqual([chosen(), at()], [id, id], 'one row is chosen, and it has the focus');
  }
  press('ArrowUp');
  equal(chosen(), 'image');
  equal(press('Enter'), true);
  deepEqual(added, ['Image']);
});

test('Up from the first row goes back to the filter, and Down stops at the last', (t) => {
  const { at, chosen, press } = mount(t);
  press('ArrowDown');
  press('ArrowUp');
  deepEqual([chosen(), at()], ['heading', 'heading']);
  press('ArrowUp');
  deepEqual([chosen(), at()], ['heading', 'filter']);
  for (let i = 0; i < 20; i++) press('ArrowDown');
  deepEqual([chosen(), at()], ['form-group', 'form-group']);
});

test('Enter in the filter adds the one block it leaves, as pressing its row would', (t) => {
  const { added, filter, press } = mount(t);
  filter('quo');
  equal(press('Enter'), true);
  filter('text');
  press('Enter');
  deepEqual(added, ['Quote', 'Heading'], 'with more than one, the first');
});

test('the block whose name starts with the filter is chosen before one whose words match', (t) => {
  const { added, chosen, filter, press } = mount(t);
  filter('par');
  equal(chosen(), 'paragraph');
  press('Enter');
  filter('Para ');
  press('Enter');
  deepEqual(added, ['Paragraph', 'Paragraph']);
  filter('');
  equal(chosen(), 'heading');
});

test('Down in the filter goes to the match and adds nothing, and a letter typed there goes on in the filter', (t) => {
  const { added, at, filter, press } = mount(t);
  filter('quo');
  equal(press('ArrowDown'), true);
  equal(at(), 'quote');
  equal(press('t'), false, 'the browser puts the letter in');
  equal(at(), 'filter');
  press('ArrowDown');
  press('Backspace');
  equal(at(), 'filter');
  press('ArrowDown');
  equal(press(' '), false);
  equal(at(), 'quote', 'Space presses the row');
  deepEqual(added, []);
});

test('with no match nothing is chosen, one calm line says so, and the keys do nothing', (t) => {
  const { added, at, chosen, filter, palette, press, status } = mount(t);
  filter('zzz');
  equal(chosen(), '');
  equal(press('Enter'), false);
  equal(press('ArrowDown'), false);
  deepEqual([added, at()], [[], 'filter']);
  equal(status?.textContent, 'No block matches that. Clear the filter to see every block.');
  equal(palette.panel.children[0].contains(status), true, 'right under the filter');
  deepEqual([...palette.panel.children].slice(1).map((group) => group.hasAttribute('hidden')), [true, true, true]);
  filter('');
  equal(chosen(), 'heading');
});

test('a key of a letter being composed does nothing, on a row too', (t) => {
  const { added, at, chosen, filter, press } = mount(t);
  for (const composing of [{ isComposing: true }, { keyCode: 229 }]) {
    filter('quo');
    for (const key of ['Enter', 'ArrowDown', 'ArrowUp']) equal(press(key, composing), false);
    deepEqual([chosen(), at()], ['quote', 'filter']);
    press('ArrowDown');
    for (const key of ['Enter', 'ArrowUp', 'a']) equal(press(key, composing), false);
    deepEqual([chosen(), at()], ['quote', 'quote']);
  }
  deepEqual(added, []);
});

test('the Enter that opened the menu adds nothing while it is held, nor does Enter with Ctrl, Alt or ⌘', (t) => {
  const { added, press } = mount(t);
  equal(press('Enter', { repeat: true }), true);
  for (const held of [{ ctrlKey: true }, { altKey: true }, { metaKey: true }]) equal(press('Enter', held), false);
  deepEqual(added, []);
});

test('where no block can be added none is chosen, and Enter adds none', (t) => {
  const { added, chosen, filter, press, status } = mount(t, { section: false });
  filter('quo');
  deepEqual([chosen(), press('Enter'), press('ArrowDown'), added], ['', false, false, []]);
  equal(status?.textContent, 'Select a section to add blocks.');
});

test('the pointer chooses the row it moves to, and none while it rests and the list scrolls under it', (t) => {
  const { added, at, chosen, point, press } = mount(t);
  point('action', 40);
  equal(chosen(), 'heading', 'it was there as the menu opened');
  point('action', 41);
  deepEqual([chosen(), at()], ['action', 'filter'], 'and the caret stays in the filter');
  press('ArrowDown');
  equal(chosen(), 'two-columns');
  point('list', 41);
  equal(chosen(), 'two-columns');
  point('list', 42);
  deepEqual([chosen(), at()], ['list', 'list'], 'the row with the focus is always the chosen one');
  point('hero', 60, 'touch');
  equal(chosen(), 'list', 'a finger that scrolls chooses nothing');
  press('Enter');
  deepEqual(added, ['List']);
});

test('each opening starts with every block, the first chosen, and a save meanwhile leaves the choice', (t) => {
  const { chosen, filter, input, palette, press } = mount(t);
  press('ArrowDown');
  palette.sync({ section: createM1Page(), frame: 'wide' });
  equal(chosen(), 'paragraph');
  filter('quo');
  palette.reset();
  deepEqual([input.value, chosen()], ['', 'heading']);
  equal(palette.panel.querySelectorAll('[data-template-id]:not([hidden])').length, 13);
});

test('keys scroll the chosen row into sight, and the pointer never moves a row away under itself', (t) => {
  const { palette, point, press, row, window } = mount(t), box = palette.panel.parentElement;
  const drawn = (/** @type {object} */ node, /** @type {number} */ offsetTop, offsetHeight = 36) =>
    Object.defineProperties(node, { offsetTop: { value: offsetTop }, offsetHeight: { value: offsetHeight } });
  Object.defineProperty(box, 'clientHeight', { value: 300 });
  drawn(palette.head, 0, 56);
  drawn(row('list').closest('li'), 480);
  drawn(row('form-group').closest('li'), 516);
  press('ArrowDown'); // focus is on a row from here
  box.scrollTop = 200;
  point('list', 1);
  point('list', 2);
  equal(window.document.activeElement, row('list'));
  equal(box.scrollTop, 200, 'half in sight, and it stays there under the pointer');
  row('form-group').dispatchEvent(new window.Event('pointerdown', { bubbles: true }));
  row('form-group').focus();
  equal(box.scrollTop, 200, 'so does one that is pressed');
  press('ArrowUp');
  equal(box.scrollTop, 216);
  row('form-group').focus();
  equal(box.scrollTop, 252, 'as when Tab goes there');
});
