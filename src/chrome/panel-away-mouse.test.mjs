// Where the panel comes up there may still be the mouse, or all that is seen of the pressed block: then it waits.
// Each press here does what a browser does with one: it moves the focus, and the editor chooses the block itself.
import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { wholePage } from '../../test-support/whole-page.mjs';
import { mountPanelAway } from './panel-away.js';

const WAIT = 8;
/** The window is 832 px high. The line stands from 780, and its open form from 516.
 * @param {import('node:test').TestContext} t */
function open(t) {
  const i = wholePage(t), { doc, editor, aside } = i, win = /** @type {any} */ (doc.defaultView);
  Object.defineProperty(win, 'innerHeight', { configurable: true, value: 832 });
  const box = (/** @type {number} */ top, /** @type {number} */ bottom) => /** @type {any} */ (
    { left: 0, right: 1000, top, bottom, height: bottom - top });
  aside.getBoundingClientRect = () => box(aside.hasAttribute('data-open') ? 516 : 780, 832);
  // jsdom scrolls nothing.
  for (const node of editor.querySelectorAll('[data-block-id]')) node.scrollIntoView = () => {};
  mountPanelAway({ doc, editor, inspector: aside });
  const picture = () => /** @type {HTMLElement} */ (doc.querySelector('[data-block-id=img]'));
  const event = (/** @type {Element} */ at, /** @type {string} */ type, /** @type {number} */ y, x = 100,
    pointerType = 'mouse', buttons = 0, button = 0) => at.dispatchEvent(Object.assign(new win.MouseEvent(type, {
    bubbles: true, cancelable: true, clientX: x, clientY: y, detail: 1, buttons, button }),
  { pointerType, isPrimary: true, pointerId: 1 }));
  const me = { ...i, win, picture, event,
    away: () => aside.style.visibility === 'hidden',
    stand: (/** @type {number} */ top, /** @type {number} */ bottom) => {
      picture().getBoundingClientRect = () => box(top, bottom);
    },
    down(/** @type {number} */ y, pointerType = 'mouse', button = 0) {
      event(picture(), 'pointerdown', y, 100, pointerType, 1, button);
      picture().focus();
    },
    async up(/** @type {number} */ y, x = 100, pointerType = 'mouse') {
      for (const type of ['pointerup', 'click']) event(picture(), type, y, x, pointerType);
      await sleep(WAIT);
    },
    async press(/** @type {number} */ y, pointerType = 'mouse') {
      me.down(y, pointerType);
      await me.up(y, 100, pointerType);
      deepEqual(editor.selected, ['img']);
    },
    async move(/** @type {number} */ y, x = 100, pointerType = 'mouse', buttons = 0) {
      event(doc.body, 'pointermove', y, x, pointerType, buttons);
      await sleep(WAIT);
    } };
  return me;
}

test('pressed where it stands, it waits until the mouse has left, up or out of the window', async (t) => {
  for (const out of [false, true]) {
    const i = open(t);
    i.stand(300, 900);
    await i.press(800);
    await i.move(810, 400);
    equal(i.away(), true, 'the mouse is still there');
    if (out) i.doc.documentElement.dispatchEvent(Object.assign(new i.win.Event('pointerleave'),
      { pointerType: 'mouse' }));
    else await i.move(770);
    await sleep(WAIT);
    equal(i.away(), false);
  }
});

test('pressed just over it, a small move into its place does not bring it there', async (t) => {
  const i = open(t);
  i.stand(300, 900);
  await i.press(774);
  await i.move(786);
  equal(i.away(), true);
  await i.move(760);
  equal(i.away(), false);
});

test('pressed well over it, it is there for a mouse that goes straight to it', async (t) => {
  const i = open(t);
  i.stand(300, 700);
  await i.press(600);
  await i.move(800, 500);
  equal(i.away(), false);
});

test('with the form left open, the place of the form counts', async (t) => {
  const i = open(t);
  i.select('img');
  i.button('Details').click();
  await sleep(WAIT);
  equal(i.open(), true);
  i.select();
  await sleep(WAIT);
  equal(i.away(), true);
  i.stand(200, 700);
  await i.press(600);
  await i.move(612);
  equal(i.away(), true, 'the mouse stands where the form comes');
  await i.move(480);
  equal(i.away(), false);
});

for (const [what, from, stands] of /** @type {const} */ ([['a drop', 400, 700], ['a shake with the button down', 800,
  900]])) {
  test(`after ${what} where it stands, it waits until the mouse has left`, async (t) => {
    const i = open(t);
    i.stand(300, stands);
    i.down(from);
    await i.move(800, 111, 'mouse', 1);
    await i.up(800, 111);
    if (!i.editor.selected.length) i.select('img');
    await sleep(WAIT);
    equal(i.away(), true);
    await i.move(700);
    equal(i.away(), false);
  });
}

test('a pen that hovers between two taps does not bring it', async (t) => {
  const i = open(t);
  i.stand(300, 900);
  await i.press(800, 'pen');
  await i.move(800, 112, 'pen');
  equal(i.away(), true);
  await sleep(600);
  equal(i.away(), false, 'a second tap would be too late');
});

test('a menu that takes the end of a press does not keep it away', async (t) => {
  const i = open(t);
  i.stand(100, 400);
  i.down(200, 'mouse', 2);
  i.select('img');
  await sleep(WAIT);
  equal(i.away(), true);
  await i.move(300);
  equal(i.away(), false);
});

/** Pressed with 37 px of it in sight, all of them where the panel comes. @param {ReturnType<typeof open>} i */
async function little(i) {
  i.stand(795, 1200);
  await i.press(800);
  await i.move(500);
  equal(i.away(), true, 'it would cover all that is seen of the picture');
}

test('it never covers all that is seen of a block pressed with the mouse: it waits for the author to scroll',
  async (t) => {
    const i = open(t), scroll = async () => {
      i.doc.documentElement.dispatchEvent(new i.win.Event('scroll', { bubbles: true }));
      await sleep(WAIT);
    };
    await little(i);
    i.stand(770, 1180);
    await scroll();
    equal(i.away(), true, '10 px over it is too little');
    i.stand(700, 1110);
    await scroll();
    equal(i.away(), false);
  });

for (const key of ['Shift', 'Escape', 'a', 'PageUp']) {
  test(`or for a key, with the focus where the press put it: ${key}`, async (t) => {
    const i = open(t);
    await little(i);
    i.doc.activeElement?.dispatchEvent(new i.win.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    await sleep(WAIT);
    equal(i.away(), false);
  });
}

test('beside the page nothing keeps it away: a window made wide while it waits, or while a press rests', async (t) => {
  for (const waits of [true, false]) {
    const i = open(t);
    if (waits) await little(i);
    else {
      i.stand(100, 400);
      await i.press(200);
      equal(i.away(), true);
    }
    i.aside.removeAttribute('data-line');
    await sleep(WAIT);
    equal(i.away(), false);
  }
});
