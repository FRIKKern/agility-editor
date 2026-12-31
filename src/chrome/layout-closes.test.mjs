// Layout under the page goes as it came: with Escape, and with a press on the page. No number goes without a word.
import { deepEqual, equal, match } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { panelPage } from '../../test-support/panel-page.mjs';

/** How high the page is. The window is 768 px. @param {Document} doc @param {number} value */
const high = (doc, value) => Object.defineProperty(doc.documentElement, 'scrollHeight', { value, configurable: true });

/** @param {import('node:test').TestContext} t @param {string} id @param {boolean} [form] the author had it open */
function opened(t, id, form = false) {
  const i = panelPage(t), win = /** @type {Window & typeof globalThis} */ (i.doc.defaultView);
  high(i.doc, 5000);
  i.editor.focusBlock(id);
  if (form) i.press('Details');
  const layout = () => i.button('Layout').getAttribute('aria-expanded') === 'true';
  const node = (/** @type {string} */ at) => i.doc.querySelector(`[data-block-id=${at}]`);
  /** @param {string} type @param {Element | null} at */
  const point = (type, at) => at?.dispatchEvent(Object.assign(new win.MouseEvent(type,
    { bubbles: true, cancelable: true, button: 0, detail: 1 }),
  { pointerType: 'mouse', pointerId: 1, isPrimary: true }));
  /** Presses the page. @param {string} at a block @param {string[]} [how] */
  const pressPage = async (at, how = ['pointerdown', 'pointerup', 'click']) => {
    for (const type of how) point(type, node(at));
    await pause(20);
  };
  /** Opens Layout by mouse, where the button takes no focus here. */
  const open = () => { point('pointerdown', i.button('Layout')); i.button('Layout').click(); };
  const area = (/** @type {string} */ of) => i.editor.section.layout.frames.wide.places[of].area.join();
  return { ...i, open_: i.open, win, layout, pressPage, open, area };
}

test('Escape closes Layout and the form it opened; the block has the focus again', (t) => {
  const i = opened(t, 'p1');
  i.open();
  deepEqual([i.layout(), i.open_()], [true, true]);
  i.key(i.box('row'), 'Escape');
  deepEqual([i.layout(), i.open_(), i.focused()], [false, false, 'p1']);
});

test('opened by key, Escape goes back to the button', (t) => {
  const i = opened(t, 'p1'), slot = i.button('Layout');
  slot.tabIndex = 0;
  slot.focus();
  slot.dispatchEvent(new i.win.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  slot.click();
  equal(i.doc.activeElement?.getAttribute('name'), 'row');
  i.key(i.box('row'), 'Escape');
  equal(i.layout(), false);
  equal(i.doc.activeElement?.textContent, 'Layout');
});

test('its own button closes it too, with the form it opened', (t) => {
  const i = opened(t, 'p1');
  for (const on of [true, false, true]) {
    i.open();
    deepEqual([i.layout(), i.open_()], [on, on]);
  }
  i.key(i.box('row'), 'Escape');
  deepEqual([i.layout(), i.open_()], [false, false]);
});

test('a form the author had open stays, and only Layout goes', async (t) => {
  for (const how of ['Escape', 'press']) {
    const i = opened(t, 'p1', true);
    i.open();
    if (how === 'Escape') i.key(i.box('row'), 'Escape');
    else await i.pressPage('p1');
    deepEqual([i.layout(), i.open_()], [false, true], how);
  }
});

test('Escape on the block closes it, and the focus stays', async (t) => {
  const i = opened(t, 'p1');
  i.open();
  i.key(/** @type {any} */ (i.doc.querySelector('[data-block-id=p1]')), 'Escape');
  await pause(5);
  deepEqual([i.layout(), i.open_()], [false, false]);
});

test('a press on another block chooses it and closes Layout, which stays closed for the next', async (t) => {
  const i = opened(t, 'p1');
  i.open();
  await i.pressPage('h1');
  deepEqual([i.layout(), i.open_(), i.editor.selected], [false, false, ['h1']]);
  i.select('p1');
  deepEqual([i.layout(), i.open_()], [false, false]);
});

test('at the page’s end, where the page would move under the pointer, the next press closes it', async (t) => {
  const i = opened(t, 'p1');
  high(i.doc, 700);
  i.open();
  await i.pressPage('p1');
  equal(i.layout(), true);
  await i.pressPage('p1');
  deepEqual([i.layout(), i.open_()], [false, false]);
});

test('a finger that scrolls the page closes nothing', async (t) => {
  const i = opened(t, 'p1');
  i.open();
  await i.pressPage('p1', ['pointerdown', 'pointercancel']);
  equal(i.layout(), true);
});

test('numbers that are typed go into the page at a press, as one step', async (t) => {
  for (const at of ['p1', 'h1']) {
    const i = opened(t, 'p1'), was = i.area('p1');
    i.open();
    i.type('colSpan', '8');
    await i.pressPage(at);
    equal(i.layout(), false);
    equal(i.steps.length, 1, at);
    equal(i.area('p1') === was, false);
    i.editor.undo();
    equal(i.area('p1'), was);
  }
});

test('a half-written number at a press on its own block stays in its field, and the bar leads to it', async (t) => {
  const i = opened(t, 'p1');
  i.open();
  i.type('row', '');
  await i.pressPage('p1');
  deepEqual([i.layout(), i.open_(), i.steps.length], [false, false, 0]);
  equal(await i.said(), 'Row not saved. | Go to Row');
  i.press('Go to Row');
  deepEqual([i.layout(), i.doc.activeElement?.getAttribute('name'), i.box('row').value], [true, 'row', '']);
});

test('a half-written number at a press on another block is named', async (t) => {
  const i = opened(t, 'p1');
  i.open();
  i.type('colSpan', '99');
  await i.pressPage('h1');
  match(await i.said(), /^Not applied on “.+”: Column span 99\./);
});

test('numbers that Escape gives up are named, and a block’s own words in the form are not given up', async (t) => {
  const i = opened(t, 'img');
  i.open();
  i.type('src', 'javascript:bad');
  i.type('row', '40');
  i.key(i.box('row'), 'Escape');
  equal(i.steps.length, 0);
  equal(i.box('src').value, 'javascript:bad');
  const said = await i.said();
  match(said, /You pressed Esc, so numbers you hadn’t applied are gone: Row 40\./);
  match(said, /Image URL not saved\./);
});

test('beside the page Layout covers nothing, and stays', async (t) => {
  const i = opened(t, 'p1');
  /** @type {any} */ (i.doc.querySelector('main')).style.display = 'grid';
  i.select('h1');
  i.select('p1');
  i.open();
  await i.pressPage('p1');
  i.key(i.box('row'), 'Escape');
  equal(i.layout(), true);
});

// With Details opened first the form stays as Layout goes, so the bar must say what Layout still holds.
const HELD = /** @type {[string, string, (i: any) => void][]} */ ([
  ['an empty number', '', () => {}],
  ['a number the app refuses', '40', (i) => { i.editor.apply = () => false; }],
  ['a number typed while the page is locked', '40', (i) => { i.editor.readOnly = true; }],
]);
for (const [what, value, meanwhile] of HELD) {
  test(`${what}, with Details open: the bar leads to it after a press, and Escape elsewhere leaves it`, async (t) => {
    const i = opened(t, 'img', true);
    i.open();
    i.type('row', value);
    meanwhile(i);
    await i.pressPage('img');
    deepEqual([i.layout(), i.open_(), i.steps.length], [false, true, 0]);
    equal(await i.said(), 'Row not saved. | Go to Row');
    i.key(i.box('alt'), 'Escape');
    deepEqual([i.box('row').value, await i.said()], [value, 'Row not saved. | Go to Row']);
    i.press('Go to Row');
    deepEqual([i.layout(), i.doc.activeElement?.getAttribute('name')], [true, 'row']);
    equal(await i.said(), '', 'in view, it is not said');
  });
}

test('Details pressed instead of “Go to Row”: the bar still says it, and Escape in a field leaves it', async (t) => {
  const i = opened(t, 'img');
  i.open();
  i.type('row', '');
  await i.pressPage('img');
  i.press('Details');
  equal(await i.said(), 'Row not saved. | Go to Row');
  i.key(i.box('alt'), 'Escape');
  deepEqual([i.box('row').value, await i.said()], ['', 'Row not saved. | Go to Row']);
});
