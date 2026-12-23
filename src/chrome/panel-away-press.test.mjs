// A press on a block brings the panel, and a second press may follow it: that one opens the text, finds the words where
// they were, and never lands on the panel. Over the real editor (test-support/panel-page.mjs).
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { wholePage } from '../../test-support/whole-page.mjs';
import { mountPanelAway } from './panel-away.js';

/** @param {import('node:test').TestContext} t */
function open(t) {
  const i = wholePage(t), { doc, editor, aside } = i, win = /** @type {any} */ (doc.defaultView);
  return { ...i, win, mount: () => mountPanelAway({ doc, editor, inspector: aside }),
    fire: (/** @type {Element} */ at, /** @type {string} */ type) =>
      at.dispatchEvent(new win.Event(type, { bubbles: true, cancelable: true })),
    text: () => doc.querySelector('[data-slot=agility-text]'),
    away: () => aside.style.visibility === 'hidden' };
}

/** A press as a mouse or a finger gives it, at one place in the window. @param {ReturnType<typeof open>} i
 * @param {Element} at @param {string[]} types @param {number} [x] */
const hand = (i, at, types, x = 100) => { for (const type of types) at.dispatchEvent(
  new i.win.MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: 800 })); };
const DOWN = ['pointerdown', 'mousedown'], UP = ['pointerup', 'mouseup', 'click'];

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

test('the second press of a double-click never meets the panel that the first one brings', async (t) => {
  const i = open(t), words = /** @type {Element} */ (i.doc.querySelector('[data-block-id=p1]'));
  i.mount();
  const had = i.doc.createElement('p');
  had.tabIndex = 0;
  i.main.append(had);
  had.focus();
  hand(i, words, DOWN);
  had.blur(); // the press takes the focus from where it was
  i.select('p1');
  await sleep(20);
  equal(i.away(), true, 'the first press is down');
  const lifts = scrolls(t, i, words);
  hand(i, words, UP);
  await sleep(150);
  equal(i.away(), true, 'a second press may still come');
  equal(lifts(), 0, 'and it finds the words where they were');
  hand(i, words, DOWN);
  await sleep(350);
  equal(i.away(), true, 'and it is down');
  hand(i, words, UP);
  i.fire(words, 'dblclick');
  await sleep(350);
  ok(i.text());
  equal(i.away(), true, 'the text is open');
  equal(lifts(), 0, 'and stays where it was pressed');
});

test('one press on a block brings the panel, and then the page scrolls the block clear of it', async (t) => {
  const i = open(t), words = /** @type {Element} */ (i.doc.querySelector('[data-block-id=p1]'));
  i.mount();
  const lifts = scrolls(t, i, words);
  hand(i, words, DOWN);
  i.select('p1');
  hand(i, words, UP);
  await sleep(100);
  equal(lifts(), 0);
  await sleep(280);
  deepEqual([i.away(), lifts() > 0], [false, true]);
});

test('a slower second press, where the panel has come up, is no press on it. Elsewhere, or later, it is', async (t) => {
  const i = open(t), words = /** @type {Element} */ (i.doc.querySelector('[data-block-id=p1]'));
  i.mount();
  const first = async () => {
    i.select();
    await sleep(5);
    equal(i.away(), true);
    hand(i, words, DOWN);
    i.select('p1');
    hand(i, words, UP);
    await sleep(340);
    equal(i.away(), false);
  };
  await first();
  hand(i, i.button('Delete block'), [...DOWN, ...UP]);
  ok(i.block('p1'), 'nothing is deleted');
  // A screen reader's or a voice user's press has no pointer. It counts at once, anywhere.
  await sleep(120);
  let clicks = 0;
  i.check.addEventListener('click', () => { clicks++; });
  i.check.click();
  equal(clicks, 1, 'elsewhere on the page');
  i.button('Details').click();
  equal(i.open(), true, 'and on the panel');
  i.button('Details').click();
  hand(i, i.button('Details'), [...DOWN, ...UP], 300);
  equal(i.open(), true, 'a press at another place counts');
  i.press('Details');
  await first();
  await sleep(500);
  hand(i, i.button('Details'), [...DOWN, ...UP]);
  equal(i.open(), true, 'and so does a later one');
});

test('chosen by key it comes at once, also right after a press', async (t) => {
  const i = open(t), words = /** @type {HTMLElement} */ (i.doc.querySelector('[data-block-id=p1]'));
  i.mount();
  hand(i, words, [...DOWN, ...UP]);
  i.key(words, 'ArrowDown');
  i.select('p1');
  await sleep(5);
  equal(i.away(), false);
});
