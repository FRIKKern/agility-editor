// With nothing chosen the panel at the window's foot is away. A drag chooses the block, but the panel doesn't come up
// in the middle of it, nor under the hand that lets go, nor while the block is still on its way.
import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { wholePage } from '../../test-support/whole-page.mjs';
import { mountPanelAway } from './panel-away.js';

const WAIT = 8;
/** The window is 832 px high, and the panel's place is from 780. @param {import('node:test').TestContext} t */
function open(t) {
  const { doc, editor, aside } = wholePage(t), win = /** @type {any} */ (doc.defaultView);
  Object.defineProperty(win, 'innerHeight', { configurable: true, value: 832 });
  const box = (/** @type {number} */ top, /** @type {number} */ bottom) => /** @type {any} */ (
    { left: 0, right: 1000, top, bottom, height: bottom - top });
  aside.getBoundingClientRect = () => box(780, 832);
  mountPanelAway({ doc, editor, inspector: aside });
  const block = /** @type {HTMLElement} */ (doc.querySelector('[data-block-id=img]'));
  block.scrollIntoView = () => {};
  block.getBoundingClientRect = () => box(200, 400);
  const canvas = /** @type {HTMLElement} */ (editor.querySelector('[data-slot=agility-canvas]'));
  const send = async (/** @type {string} */ type, /** @type {number} */ y, buttons = 1) => {
    canvas.dispatchEvent(Object.assign(new win.MouseEvent(type, { bubbles: true, clientX: 100, clientY: y, detail: 1,
      buttons }), { pointerType: 'mouse', isPrimary: true, pointerId: 1 }));
    await sleep(WAIT);
  };
  /** What the canvas has while a block is carried (../canvas/ghosts.js), and over it (../canvas/held-blocks.js). */
  const ghost = doc.createElement('div'), held = doc.createElement('div');
  ghost.dataset.slot = 'agility-ghost';
  held.dataset.held = '';
  return { doc, win, editor, canvas, ghost, held, send, away: () => aside.style.visibility === 'hidden',
    async take() {
      await send('pointerdown', 300);
      editor.select(['img']);
      canvas.append(ghost);
      canvas.after(held);
      await send('pointermove', 340);
    },
    async letGo(/** @type {number} */ y) {
      ghost.remove();
      await send('pointerup', y, 0);
      await send('click', y, 0);
    },
    async land() {
      held.remove();
      await sleep(WAIT);
    } };
}

test('a key or a wheel in the middle of a drag does not bring it up, and it comes when the block has landed',
  async (t) => {
    const i = open(t);
    equal(i.away(), true, 'nothing is chosen');
    await i.take();
    const seen = [i.away()];
    i.canvas.dispatchEvent(new i.win.KeyboardEvent('keydown', { key: 'Shift', bubbles: true }));
    await sleep(WAIT);
    seen.push(i.away());
    i.canvas.dispatchEvent(new i.win.Event('wheel', { bubbles: true }));
    await sleep(WAIT);
    seen.push(i.away());
    await i.send('pointermove', 360);
    await i.letGo(360);
    seen.push(i.away());
    deepEqual(seen, [true, true, true, true]);
    await i.land();
    equal(i.away(), false);
  });

test('let go where it comes up, it waits until the hand has left, also after a key in the drag', async (t) => {
  for (const key of ['', 'Alt']) {
    const i = open(t);
    await i.take();
    if (key) i.canvas.dispatchEvent(new i.win.KeyboardEvent('keydown', { key, bubbles: true }));
    await i.send('pointermove', 800);
    await i.letGo(800);
    await i.land();
    await i.send('pointermove', 810, 0);
    equal(i.away(), true, 'the hand is there');
    await i.send('pointermove', 600, 0);
    equal(i.away(), false);
  }
});
