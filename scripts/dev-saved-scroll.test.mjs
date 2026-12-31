// The answer to a save comes after the author has scrolled on, in headless Chrome, by real keys and a real wheel or
// finger: the page stays where they scrolled it. It used to go back to the chosen block. A block the author has not
// scrolled away from is whole in view once its save is answered, as before (#933).
import { equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { startPage } from './lib/start-page.mjs';
import { author, EDITOR, TOP } from '../test-support/article-author.mjs';
import { lookName } from '../test-support/dev-looks.mjs';
import { findChrome } from './lib/chrome.mjs';

/** @typedef {import('../test-support/dev-looks.mjs').LOOKS[number]} Look */
const skip = !findChrome();
const LOOKS = /** @type {Look[]} */ ([[1440, 'wide', 'light', 16], [390, 'compact', 'light', 16]]);
const ALT = 1;
/** From now on the answer to each save waits in `window.held` until `window.go()`. */
const HOLD = `(() => {
  const real = fetch;
  window.held = [];
  window.fetch = async (to, init) => {
    const answer = await real(to, init);
    if (init?.method === 'PUT' && String(to) === '/api/draft') await new Promise((done) => window.held.push(done));
    return answer;
  };
  window.go = () => window.held.shift()?.();
})()`;
const WRITING = "document.activeElement.matches('[data-block-id=paragraph-block-1] [data-slot=agility-text]')";
/** The block with the focus: its id, where it stands, and the room between the bar's words and the panel. */
const FOCUSED = `(() => {
  const focus = document.activeElement;
  const at = ${WRITING} ? focus.closest('[data-slot=agility-block]') : focus;
  const r = at.getBoundingClientRect();
  const aside = document.querySelector('.inspector'), style = getComputedStyle(aside);
  const sheet = style.position === 'sticky' && style.bottom !== 'auto';
  const from = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
  const end = sheet ? aside.getBoundingClientRect().top : innerHeight;
  return { id: at.matches('[data-slot=agility-block]') ? at.dataset.blockId : at.localName, top: r.top,
    bottom: r.bottom, from, end, whole: r.top >= from && r.bottom <= end, y: scrollY };
})()`;

/** Lets the one held answer come, and waits until the page has it and is at rest.
 * @param {{ evaluate: (js: string) => Promise<any>, saved: (was: string) => Promise<void>,
 *   settle: () => Promise<void> }} me @param {string} was the revision before the save */
async function answer(me, was) {
  equal(await me.evaluate('window.held.length'), 1, 'the save is sent, and its answer is held');
  // Not by its `rev`: the editor counts its own step at once, before the page is sent (src/element/commit.js).
  equal(await me.evaluate(`${EDITOR}.getAttribute('draft-saving')`), 'save', 'the page has no answer yet');
  await me.evaluate('window.go()');
  await me.saved(was);
  await me.settle();
}

/** Three swipes up, from a place beside the blocks: a finger on one would choose it. @param {any} me */
async function swipe({ evaluate, send, settle }) {
  const x = await evaluate(`[...Array(97)].map((_, i) => 2 + i * 4).find((x) => {
    const on = document.elementFromPoint(x, 420);
    return on && !on.closest('.inspector, [data-slot=agility-block]'); })`);
  ok(x, 'there is a place to swipe from');
  await send('Emulation.setTouchEmulationEnabled', { enabled: true });
  for (let n = 0; n < 3; n++) {
    await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: 420 }] });
    for (let y = 390; y >= 30; y -= 30) {
      await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] });
    }
    await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await settle();
  }
}

for (const [look, hand] of /** @type {[Look, string][]} */ ([[LOOKS[0], 'wheel'], [LOOKS[1], 'wheel'],
  [LOOKS[1], 'finger']])) {
  test(`at ${lookName(look)} the author moves a block by key and scrolls on by ${hand}: the answer leaves the page`, {
    skip, timeout: 90000,
  }, async (t) => {
    const me = await author(t, look), { evaluate, send, wait } = me;
    await me.choose('p1-1');
    // By key: after a press with the mouse in its words the page stays anyway (src/chrome/press-stays.test.mjs).
    await me.key('ArrowDown');
    await wait(`${EDITOR}.selected.join() === 'p1-2' && document.activeElement?.dataset.blockId === 'p1-2'`);
    await evaluate(HOLD);
    const was = await evaluate(`${EDITOR}.rev`);
    await me.key('ArrowDown', 'ArrowDown', ALT);
    await wait('window.held.length === 1');
    await me.settle();
    const before = await evaluate(FOCUSED);
    ok(before.id === 'p1-2' && before.whole, `the moved block is in view: ${JSON.stringify(before)}`);

    if (hand === 'finger') await swipe(me);
    else await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: Math.round(look[0] / 3), y: 250, deltaX: 0,
      deltaY: 1200 });
    await wait(`${FOCUSED}.bottom < 0`);
    // Until the wheel's own movement is over.
    await evaluate(`new Promise((done) => { let y = scrollY, still = 0; const look = () => {
      still = y === scrollY ? still + 1 : 0; y = scrollY;
      if (still < 10) requestAnimationFrame(look); else done(); }; look(); })`);
    const away = await evaluate(FOCUSED);
    equal(away.id, 'p1-2', 'the focus stays on the block');
    await me.shot(`saved-scroll-${hand}-before`);
    await answer(me, was);
    const after = await evaluate(FOCUSED);
    console.log(`SCROLLED ${lookName(look)} ${hand} ${JSON.stringify({ before, away, after })}`);
    await me.shot(`saved-scroll-${hand}-after`);
    equal(after.id, 'p1-2', 'and is still there after the answer');
    equal(after.y, away.y, 'the page stays where the author scrolled it');

    // A key is about the block again.
    await me.key('ArrowDown');
    await wait(`${FOCUSED}.whole`);
  });
}

for (const look of LOOKS) {
  test(`at ${lookName(look)} a new paragraph at the end is whole in view once its save is answered`, {
    skip, timeout: 90000,
  }, async (t) => {
    const me = await author(t, look, startPage()), { evaluate, wait } = me;
    await evaluate(HOLD);
    const was = await evaluate(`${EDITOR}.rev`);
    await me.openWith(TOP);
    await me.type('par');
    await me.press('Enter');
    await wait(WRITING);
    await wait(`window.held.length === 1 && ${FOCUSED}.id === 'paragraph-block-1'`);
    await me.settle();
    const before = await evaluate(FOCUSED);
    await answer(me, was);
    const after = await evaluate(FOCUSED);
    console.log(`ADDED ${lookName(look)} ${JSON.stringify({ before, after })}`);
    equal(after.id, 'paragraph-block-1', 'the focus is in it');
    ok(await evaluate(WRITING), 'the answer leaves the author in the new paragraph');
    ok(after.whole, `whole in its room: ${JSON.stringify(after)}`);
  });
}
