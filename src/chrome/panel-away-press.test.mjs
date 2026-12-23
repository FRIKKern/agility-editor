// A press on a block brings the panel, and a second press may follow it: that one opens the text, finds the words where
// they were, and never lands on the panel. Over the real editor (test-support/panel-page.mjs).
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { wholePage } from '../../test-support/whole-page.mjs';
import { mountPanelAway, PLACE } from './panel-away.js';

/** @param {import('node:test').TestContext} t */
function open(t) {
  const i = wholePage(t), { doc, editor, aside } = i, win = /** @type {any} */ (doc.defaultView);
  return { ...i, win, mount: () => mountPanelAway({ doc, editor, inspector: aside }),
    fire: (/** @type {Element} */ at, /** @type {string} */ type) =>
      at.dispatchEvent(new win.Event(type, { bubbles: true, cancelable: true })),
    text: () => doc.querySelector('[data-slot=agility-text]'),
    away: () => aside.style.visibility === 'hidden' };
}

/** What a mouse or a finger does, at one place in the window. @param {ReturnType<typeof open>} i
 * @param {Element} at @param {string[]} types @param {number} [x] @param {string} [pointerType] */
const hand = (i, at, types, x = 100, pointerType = 'mouse') => { for (const type of types) at.dispatchEvent(
  Object.assign(new i.win.MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: 800, detail: 1 }),
    { pointerType })); };
const DOWN = ['pointerdown', 'mousedown'], UP = ['pointerup', 'mouseup', 'click'];
/** The pointer is gone from the page: the mouse out of the window, or a finger that is lifted, each time.
 * @param {ReturnType<typeof open>} i @param {string} pointerType */
const leaves = (i, pointerType) => i.doc.documentElement.dispatchEvent(
  Object.assign(new i.win.Event('pointerleave'), { pointerType }));

// One click with the mouse in words opens them (src/element/one-click.js), so one press alone is on the picture.

/** Counts the page's scrolls, with the block under where the panel comes. @param {import('node:test').TestContext} t
 * @param {ReturnType<typeof open>} i @param {Element} words */
function scrolls(t, i, words) {
  let count = 0;
  const { scrollBy } = i.win;
  t.after(() => { i.win.scrollBy = scrollBy; });
  i.win.scrollBy = words.scrollIntoView = () => { count++; };
  i.aside.getBoundingClientRect = () => /** @type {any} */ ({ top: -50 });
  i.aside.style.position = 'sticky';
  return () => count;
}

for (const [pointerType, gap] of /** @type {const} */ ([['mouse', 700], ['touch', 300]])) {
  test(`by ${pointerType} the second press finds the words where they were, and never the panel`, async (t) => {
    const i = open(t), words = /** @type {Element} */ (i.doc.querySelector('[data-block-id=p1]'));
    i.mount();
    const had = i.doc.createElement('p');
    had.tabIndex = 0;
    i.main.append(had);
    had.focus();
    const press = (/** @type {string[]} */ types) => hand(i, words, types, 100, pointerType);
    press(DOWN);
    had.blur(); // the press takes the focus from where it was
    i.select('p1');
    await sleep(20);
    equal(i.away(), true, 'the first press is down');
    const lifts = scrolls(t, i, words);
    press(UP);
    if (pointerType === 'touch') leaves(i, 'touch');
    if (pointerType === 'mouse') hand(i, words, ['pointermove'], 104); // a hand is never quite still
    await sleep(gap);
    deepEqual([i.away(), lifts()], [true, 0], 'a second press may still come');
    press(DOWN);
    await sleep(600);
    equal(i.away(), true, 'and it is down');
    press(UP);
    i.fire(words, 'dblclick');
    await sleep(600);
    hand(i, words, ['pointermove'], 300);
    await sleep(5);
    ok(i.text());
    equal(i.away(), true, 'the text is open');
    if (pointerType === 'mouse') equal(lifts(), 0, 'and stays where it was pressed');
    i.key(/** @type {HTMLElement} */ (i.text()), 'Escape');
    await sleep(5);
    equal(i.away(), false);
  });
}

test('one press on a block brings the panel once the mouse is on its way, and the page stays where it is',
  async (t) => {
    const i = open(t), words = /** @type {Element} */ (i.doc.querySelector('[data-block-id=img]'));
    i.mount();
    const lifts = scrolls(t, i, words);
    hand(i, words, DOWN);
    i.select('img');
    hand(i, words, UP);
    await sleep(700);
    deepEqual([i.away(), lifts()], [true, 0], 'the mouse lies still');
    hand(i, words, ['pointermove'], 109);
    deepEqual([i.away(), lifts()], [false, 0]);
    hand(i, i.button('Details'), [...DOWN, ...UP], 109);
    equal(i.open(), true, 'a press on it counts from the first');
  });

test('after a tap the panel comes by itself, when a second tap would be too late', async (t) => {
  const i = open(t), words = /** @type {Element} */ (i.doc.querySelector('[data-block-id=p1]'));
  i.mount();
  const lifts = scrolls(t, i, words);
  hand(i, words, DOWN, 100, 'touch');
  i.select('p1');
  hand(i, words, UP, 100, 'touch');
  await sleep(300);
  deepEqual([i.away(), lifts()], [true, 0]);
  await sleep(300);
  deepEqual([i.away(), lifts() > 0], [false, true], 'and the page scrolls the block clear of it');
});

/** The panel comes up at 780 to 832 px of the window, and the block stands from `top` to `bottom`.
 * @param {ReturnType<typeof open>} i @param {Element} words */
function low(i, words) {
  Object.defineProperty(i.win, 'innerHeight', { configurable: true, value: 832 });
  const at = (/** @type {number} */ top, /** @type {number} */ bottom) => /** @type {any} */ (
    { left: 0, right: 1000, top, bottom, height: bottom - top });
  i.aside.getBoundingClientRect = () => at(780, 832);
  return (/** @type {number} */ top, /** @type {number} */ bottom) => {
    words.getBoundingClientRect = () => at(top, bottom);
  };
}
const move = (/** @type {ReturnType<typeof open>} */ i, /** @type {number} */ x, /** @type {number} */ y) =>
  i.doc.body.dispatchEvent(Object.assign(new i.win.MouseEvent('pointermove', { bubbles: true, clientX: x, clientY: y }),
    { pointerType: 'mouse' }));

test('it never comes up under the mouse: pressed where it stands, it waits until the mouse has left', async (t) => {
  const i = open(t), words = /** @type {Element} */ (i.doc.querySelector('[data-block-id=img]'));
  i.mount();
  low(i, words)(300, 900);
  hand(i, words, DOWN); // at 800 px
  i.select('img');
  hand(i, words, UP);
  move(i, 400, 810);
  await sleep(5);
  equal(i.away(), true, 'the mouse is still there');
  move(i, 400, 770);
  await sleep(5);
  equal(i.away(), false);
});

test('and it comes as the mouse goes out of the window at its foot', async (t) => {
  const i = open(t), words = /** @type {Element} */ (i.doc.querySelector('[data-block-id=img]'));
  i.mount();
  low(i, words)(300, 900);
  hand(i, words, DOWN);
  i.select('img');
  hand(i, words, UP);
  await sleep(5);
  equal(i.away(), true);
  leaves(i, 'mouse');
  await sleep(5);
  equal(i.away(), false);
});

for (const [what, on] of /** @type {const} */ ([['the author scrolls it up', 'scroll'], ['a key', 'key']])) {
  test(`it never covers all that is seen of a block pressed with the mouse: it waits for ${what}`, async (t) => {
    const i = open(t), words = /** @type {HTMLElement} */ (i.doc.querySelector('[data-block-id=img]'));
    i.mount();
    const stand = low(i, words);
    stand(790, 1200);
    hand(i, words, DOWN);
    i.select('img');
    hand(i, words, UP);
    move(i, 100, 600);
    await sleep(5);
    equal(i.away(), true);
    if (on === 'key') i.key(words, 'Shift');
    else {
      stand(770, 1180);
      i.fire(i.doc.documentElement, 'scroll');
      await sleep(5);
      equal(i.away(), true, '10 px over it is too little');
      stand(700, 1110);
      i.fire(i.doc.documentElement, 'scroll');
    }
    await sleep(5);
    equal(i.away(), false);
  });
}

for (const type of ['wheel', 'scroll']) {
  test(`an author who scrolls away after a press isn't taken back to the block: ${type}`, async (t) => {
    const i = open(t), words = /** @type {Element} */ (i.doc.querySelector('[data-block-id=img]'));
    i.mount();
    const lifts = scrolls(t, i, words);
    hand(i, words, DOWN);
    i.select('img');
    hand(i, words, UP);
    i.fire(type === 'wheel' ? words : i.doc.documentElement, type);
    hand(i, words, ['pointermove'], 300);
    await sleep(5);
    deepEqual([i.away(), lifts()], [false, 0]);
  });
}

/** @type {[string, (i: ReturnType<typeof open>, words: HTMLElement) => void][]} */
const ENDS = [['a key', (i, words) => i.key(words, 'ArrowDown')], ['a wheel', (i, words) => i.fire(words, 'wheel')],
  ['a press without a pointer, as from a screen reader', (i) => i.check.click()]];
for (const [what, end] of ENDS) {
  test(`${what} brings it at once, with the mouse still where it pressed`, async (t) => {
    const i = open(t), words = /** @type {HTMLElement} */ (i.doc.querySelector('[data-block-id=img]'));
    i.mount();
    hand(i, words, DOWN);
    i.select('img');
    hand(i, words, UP);
    await sleep(5);
    equal(i.away(), true);
    let clicks = 0;
    i.check.addEventListener('click', () => { clicks++; });
    end(i, words);
    await sleep(5);
    equal(i.away(), false);
    i.check.click();
    ok(clicks, 'and no press is ever lost');
  });
}

test('the place of the panel stays for a screen reader, with what it is for, and there is never more than one',
  async (t) => {
    const i = open(t);
    i.aside.setAttribute('aria-label', 'Inspector'); // as in index.html
    i.mount();
    const places = () => [...i.main.querySelectorAll('[aria-label=Inspector]')].filter((at) =>
      !(/** @type {HTMLElement} */ (at).hidden) && i.win.getComputedStyle(at).visibility !== 'hidden');
    deepEqual(places().map((at) => at.textContent), [PLACE]);
    i.select('p1');
    await sleep(5);
    deepEqual(places().map((at) => at.localName), ['aside']);
    i.fire(/** @type {Element} */ (i.doc.querySelector('[data-block-id=p1]')), 'dblclick');
    await sleep(5);
    ok(i.text());
    deepEqual(places().map((at) => at.textContent), [PLACE]);
  });
