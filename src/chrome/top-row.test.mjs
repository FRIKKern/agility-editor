// The row at the top of Agility's own page: it stays while the page scrolls and says how much of the window it takes;
// nothing in it is filled before the check has passed, and then Publish request alone; and where only the next step has
// room, a press meant for Check page never goes on to publish.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { setImmediate as soon } from 'node:timers/promises';
import { keepBarInView } from './calm-bar.js';
import { keepRowInView, REST, showNextStep } from './top-row.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

/** A row `high` px tall, with Undo's row at `undo` and the messages at `line`, in a window `tall` px high. */
function row({ high = 53, undo = 8, line = 16, tall = 900, small = false, wide = 48 } = {}) {
  const { window: win } = new JSDOM('<header style="padding-top:6px"><button>Name</button><i>Undo</i><p><b></b></p>'
    + '</header><main><section><div id=bar><button>Wide</button></div></section></main>'), doc = win.document;
  let scrollY = 0;
  const gone = /** @type {number[]} */ ([]);
  Object.defineProperty(win, 'scrollY', { get: () => scrollY });
  Object.assign(win, { innerHeight: tall, scrollTo: (/** @type {{ top: number }} */ { top }) => gone.push(top) });
  const find = (/** @type {string} */ part) => /** @type {HTMLElement} */ (doc.querySelector(part));
  const [header, steps, said, bar, editor] = ['header', 'i', 'p', '#bar', 'section'].map(find);
  const at = (/** @type {HTMLElement} */ node, /** @type {number} */ top, /** @type {number} */ height) => {
    node.getBoundingClientRect = () => /** @type {DOMRect} */ ({ top, height, bottom: top + height, left: 0 });
    node.getClientRects = () => /** @type {any} */ ([1]);
    Object.defineProperty(node, 'offsetHeight', { value: height, configurable: true });
  };
  at(header, 0, high);
  at(steps, undo, 36);
  at(said, line, 20);
  at(bar, high, wide);
  at(editor, high, 2000);
  keepRowInView({ doc, header, bar, steps, said, small: () => small });
  keepBarInView(editor, bar);
  const scroll = (/** @type {number} */ to) => {
    scrollY = to;
    at(editor, high - to, 2000);
    win.dispatchEvent(new win.Event('scroll'));
  };
  return { win, doc, header, bar, gone, scroll,
    says: () => [header.style.top, doc.documentElement.style.scrollPaddingTop] };
}

test('the row stays at the window’s top, and the page scrolls no block in under it', () => {
  const { says, scroll, doc } = row(), under = () => doc.documentElement.hasAttribute('data-under');
  assert.deepEqual([says(), under()], [['0px', '53px'], false]);
  scroll(1);
  assert.deepEqual([says(), under()], [['0px', '53px'], true], 'with a line once the page runs under it');
});

test('the bar under it counts only while it is asked for', async () => {
  const { bar, says, scroll } = row();
  scroll(400);
  assert.equal(bar.style.insetBlockStart, '53px');
  bar.setAttribute('data-wanted', '');
  await soon();
  assert.equal(says()[1], '101px');
  bar.removeAttribute('data-wanted');
  await soon();
  assert.equal(says()[1], '53px');
  bar.querySelector('button').focus();
  assert.equal(says()[1], '101px', 'Tab brings it');
});

test('a phone keeps the row with Undo and the messages, and lets the first one go', () => {
  assert.deepEqual(row({ high: 110, undo: 46, line: 86, small: true, tall: 844 }).says(), ['-40px', '70px']);
});

test('in a low window the messages alone stay, or nothing when they stand beside a button', () => {
  assert.deepEqual(row({ high: 110, undo: 46, line: 86, small: true, tall: 200 }).says(), ['-84px', '26px']);
  const { says, bar } = row({ high: 90, line: 30, tall: 400 });
  assert.deepEqual(says(), ['auto', '48px'], 'nothing is cut: the row goes with the page');
  assert.equal(bar.style.insetBlockStart, '0px');
});

test('a button that went out over the top comes back with the focus', () => {
  const { header, gone } = row({ small: true }), button = header.querySelector('button');
  button.getBoundingClientRect = () => /** @type {DOMRect} */ ({ top: -30 });
  button.focus();
  assert.deepEqual(gone, [0]);
});

function steps({ alone = false } = {}) {
  const { window: win } = new JSDOM('<header><b id=check><button>Check page</button></b><div><u>'
    + '<span data-slot=button tabindex=0 data-disabled>Publish request</span></u></div></header>');
  const doc = win.document, header = /** @type {HTMLElement} */ (doc.querySelector('header'));
  const [check, group] = /** @type {HTMLElement[]} */ ([...header.children]);
  const button = check.querySelector('button'), publish = /** @type {HTMLElement} */ (group.querySelector('span'));
  let published = 0;
  publish.addEventListener('click', () => { if (!publish.hasAttribute('data-disabled')) published += 1; });
  showNextStep({ doc, header, check, group, alone: () => alone });
  const passes = async (on = true) => { publish.toggleAttribute('data-disabled', !on); await soon(); };
  return { doc, header, button, publish, passes, published: () => published,
    look: () => [button.dataset.variant, publish.dataset.variant, header.dataset.next],
    seen: () => [check, group].map(({ style }) => style.display !== 'none') };
}

test('nothing is filled before this version has passed, and then Publish request alone', async () => {
  const { look, passes } = steps();
  assert.deepEqual(look(), ['ghost', 'ghost', 'check']);
  await passes();
  assert.deepEqual(look(), ['ghost', 'solid', 'publish']);
  await passes(false);
  assert.deepEqual(look(), ['ghost', 'ghost', 'check'], 'an edit makes it unchecked again');
});

test('where it takes Check page’s place, a second press on that place does nothing', async (t) => {
  let now = 5000;
  t.mock.method(performance, 'now', () => now);
  const one = steps({ alone: true }), both = steps();
  for (const { button, passes, publish } of [one, both]) {
    button.focus();
    await passes();
    publish.click();
  }
  assert.deepEqual([one.published(), both.published()], [0, 1], 'beside Check page it is a press like any other');
  assert.deepEqual([one.seen(), both.seen()], [[false, true], [true, true]]);
  assert.ok(one.doc.activeElement === one.publish, 'focus goes on to what took the place');
  now += REST;
  one.publish.click();
  assert.equal(one.published(), 1);
  await one.passes(false);
  assert.ok(one.doc.activeElement === one.button, 'and back');
});

test('while the author hasn’t seen the result, that is the next step', async () => {
  const { button, header, passes } = steps({ alone: true });
  button.textContent = 'Show result';
  await passes();
  assert.equal(header.dataset.next, 'check');
  button.textContent = 'Check page';
  await soon();
  assert.equal(header.dataset.next, 'publish');
});
