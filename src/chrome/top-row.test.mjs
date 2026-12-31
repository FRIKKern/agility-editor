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
  const { window: win } = new JSDOM('<header style="padding-top:6px">'
    + '<ui-button><button data-slot=button>Name</button></ui-button><i>Undo</i><p><b></b></p></header>'
    + '<main><section><div id=bar><ui-button><button data-slot=button>Wide</button></ui-button>'
    + '</div></section></main>');
  const doc = win.document;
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
  return { win, doc, header, bar, said, gone, scroll, jump: (/** @type {number} */ to) => { scrollY = to; },
    says: () => [header.style.top, doc.documentElement.style.scrollPaddingTop] };
}

test('the row stays at the window’s top, and the page scrolls no block in under it', () => {
  const { says, scroll, doc } = row(), under = () => doc.documentElement.hasAttribute('data-under');
  assert.deepEqual([says(), under()], [['0px', '57px'], false]);
  scroll(1);
  assert.deepEqual([says(), under()], [['0px', '57px'], true], 'with a line once the page runs under it');
});

test('the bar under it counts only while it is asked for', async () => {
  const { bar, says, scroll } = row();
  scroll(400);
  assert.equal(bar.style.insetBlockStart, '53px');
  bar.setAttribute('data-wanted', '');
  await soon();
  assert.equal(says()[1], '105px');
  bar.removeAttribute('data-wanted');
  await soon();
  assert.equal(says()[1], '57px');
  bar.querySelector('button').focus();
  await soon();
  assert.equal(says()[1], '105px', 'Tab brings it');
});

test('only on a phone does the page make room for the bar; else it has its place already', async () => {
  const room = [];
  for (const small of [false, true]) {
    const { doc, bar } = row({ small });
    bar.setAttribute('data-wanted', '');
    await soon();
    room.push(doc.documentElement.hasAttribute('data-room'));
  }
  assert.deepEqual(room, [false, true]);
});

test('a phone keeps the row with Undo and the messages, and lets the first one go', () => {
  assert.deepEqual(row({ high: 110, undo: 46, line: 86, small: true, tall: 844 }).says(), ['-40px', '74px']);
});

test('the bar never lies under what hangs, and doesn’t go up from under a press', async () => {
  const { win, doc, bar, said } = row({ high: 110, undo: 46, line: 110, small: true, tall: 844 });
  const over = () => doc.documentElement.style.getPropertyValue('--over');
  said.setAttribute('data-hang', '');
  await soon();
  assert.equal(over(), '0px', 'while nobody asked for it');
  bar.setAttribute('data-wanted', '');
  await soon();
  assert.equal(over(), '20px', 'the row ends at 110, where the bar begins, and the words at 130');
  doc.dispatchEvent(new win.Event('pointerdown'));
  bar.getBoundingClientRect = () => /** @type {DOMRect} */ ({ top: 130, height: 48, bottom: 178, left: 0 });
  bar.removeAttribute('data-wanted');
  await soon();
  assert.equal(over(), '20px');
});

test('in a low window the row goes with the page, and a message alone stays', async () => {
  const { says, bar, said } = row({ high: 90, line: 90, tall: 400 });
  assert.deepEqual(says(), ['auto', '0px']);
  assert.equal(bar.style.insetBlockStart, '0px');
  said.setAttribute('data-hang', '');
  await soon();
  assert.equal(says()[0], '-90px');
});

test('a page that is scrolled goes back to where it was when the browser moves it for the focus', () => {
  const { header, gone, scroll, jump } = row();
  scroll(500);
  jump(50);
  header.querySelector('button').focus();
  assert.deepEqual(gone, [500]);
});

test('a button that went out over the top comes back with the focus', () => {
  const { header, gone } = row({ small: true }), button = header.querySelector('button');
  button.getBoundingClientRect = () => /** @type {DOMRect} */ ({ top: -30 });
  button.focus();
  assert.deepEqual(gone, [0]);
});

test('the whole row stays for the focus only where it takes at most a third of the window', async () => {
  const gone = [];
  for (const tall of [945, 640]) { // 320 px wide at 200 % text it is 315 px high, and covered the page's middle
    const { header, scroll, gone: went } = row({ high: 315, undo: 160, line: 315, small: true, tall });
    const button = header.querySelector('button');
    scroll(300);
    button.getBoundingClientRect = () => /** @type {DOMRect} */ ({ top: header.style.top === '0px' ? 6 : -30 });
    button.focus();
    gone.push([header.style.top, went]);
  }
  assert.deepEqual(gone, [['0px', []], ['auto', [0]]]);
});

test('a window that comes back with a press doesn’t bring the row down under it', async () => {
  const { win, header, gone } = row({ small: true }), button = header.querySelector('button');
  button.focus();
  button.getBoundingClientRect = () => /** @type {DOMRect} */ ({ top: -30 });
  const focus = () => button.dispatchEvent(new win.FocusEvent('focusin', { bubbles: true }));
  win.dispatchEvent(new win.Event('focus'));
  focus();
  assert.deepEqual([gone, header.style.top], [[], '-2px']);
  await new Promise((done) => win.setTimeout(done, 5));
  focus();
  assert.deepEqual(gone, [0], 'an author who goes there gets it');
});

function steps({ alone = false } = {}) {
  const { window: win } = new JSDOM('<header><b id=check><ui-button><button data-slot=button>Check page</button>'
    + '</ui-button></b><div><u><span data-slot=button tabindex=0 data-disabled>Publish request</span></u></div>'
    + '</header>');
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

/** A press on `node` that was made at `at`. @param {HTMLElement} node @param {number} at */
function down(node, at) {
  const event = new (/** @type {any} */ (node.ownerDocument.defaultView)).Event('pointerdown', { bubbles: true });
  Object.defineProperty(event, 'timeStamp', { value: at });
  node.dispatchEvent(event);
}

test('nothing is filled before this version has passed, and then Publish request alone', async () => {
  const { look, passes } = steps();
  assert.deepEqual(look(), ['ghost', 'ghost', 'check']);
  await passes();
  assert.deepEqual(look(), ['ghost', 'solid', 'publish']);
  await passes(false);
  assert.deepEqual(look(), ['ghost', 'ghost', 'check'], 'an edit makes it unchecked again');
});

test('neither word gets another weight or another room, so nothing in the row moves for the next step', async () => {
  const { button, publish, passes } = steps();
  const room = () => [button.style.fontWeight, publish.style.fontWeight, publish.style.marginInlineEnd,
    button.parentElement.parentElement.children.length];
  const before = room();
  await passes();
  assert.deepEqual([before, room()], [['600', '600', '', 1], ['600', '600', '', 1]]);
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

test('it is a press on that place that waits, from when it changed', async (t) => {
  let now = 5000;
  t.mock.method(performance, 'now', () => now);
  const { doc, button, passes, publish, published } = steps({ alone: true });
  button.focus();
  await passes(); // for a moment it has the place, before the page says that there is a result
  button.textContent = 'Show result';
  await soon();
  assert.ok(doc.activeElement === button);
  now += 10 * REST; // the author reads what the page says
  button.focus();
  button.textContent = 'Check page';
  await soon();
  publish.click();
  assert.equal(published(), 0, 'the second press of a double one on Show result');
  publish.blur();
  down(publish, now);
  publish.click();
  assert.equal(published(), 0, 'and by hand');
  publish.click();
  assert.equal(published(), 1, 'the result’s own Publish request presses it at once');
});

test('each press on that place makes it wait anew, however many come', async (t) => {
  let now = 5000;
  t.mock.method(performance, 'now', () => now);
  const { passes, publish, published } = steps({ alone: true });
  const press = (held = 0) => {
    down(publish, now);
    now += held;
    publish.click();
  };
  await passes();
  for (let i = 0; i < 6; i++) {
    now += 0.7 * REST;
    press();
  }
  now += 0.7 * REST;
  press(2 * REST);
  assert.equal(published(), 0, 'nor one that is held, or heard, first when the wait is over');
  now += REST;
  press();
  assert.equal(published(), 1);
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
