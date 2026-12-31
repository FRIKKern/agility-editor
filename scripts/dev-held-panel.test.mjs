// In Chrome with a mouse: a block is carried while nothing was chosen, so the panel at the window's foot is away. It
// stays away in every frame of the drag, also with Shift and a wheel in the middle of it, and at the drop until the
// hand has left its place. The line that shows where the block lands is in sight down to the window's own edge.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { node, openPage, OPTIONS } from '../test-support/held-page.mjs';
import { until } from '../test-support/look-tab.mjs';

const PANEL = "document.querySelector('.inspector')", SEEN = `${PANEL}.checkVisibility({ visibilityProperty: true })`;

for (const width of [1440, 390]) {
  test(`at ${width} px the panel doesn't come up in the middle of a drag, nor under the hand`, OPTIONS, async (t) => {
    const { evaluate, mouse, paint, spot, order, send } = await openPage(t, 14, width);
    equal(await evaluate(SEEN), false, 'nothing is chosen');
    await evaluate(`(() => { window.seen = []; window.on = true; const look = () => { if (!on) return;
      seen.push(${SEEN}); requestAnimationFrame(look); }; look(); return true; })()`);
    const from = await spot('b3'), was = await order(), place = await evaluate(`${PANEL}.getBoundingClientRect().top`);
    ok(place < 900 && place > 700, `the panel's place begins at ${place}`);
    const move = async (/** @type {number} */ y) => { await mouse('mouseMoved', { x: from.x, y }, 1); await paint(); };
    await mouse('mousePressed', from, 1);
    for (const y of [20, 60, 120]) await move(from.y + y);
    await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Shift', code: 'ShiftLeft', modifiers: 8 });
    await paint();
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Shift', code: 'ShiftLeft' });
    await move(from.y + 130);
    await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: from.x, y: from.y + 130, deltaX: 0, deltaY: 30,
      buttons: 1 });
    await sleep(100);
    equal(await evaluate(`document.querySelectorAll('[data-held]').length`), 1, 'it is still in the hand');
    const foot = Math.min(place + 20, 895);
    for (const y of [place - 200, place - 100, foot]) await move(y);
    // Where the panel would stand the page is seen, so the line is too.
    const line = await evaluate(`(() => { const r = document.querySelector('[data-landing]')?.getBoundingClientRect();
      return r && [r.top >= 0, r.bottom <= innerHeight, !!document.elementFromPoint(r.left + r.width / 2, r.top)
        ?.closest('[data-slot=agility-canvas]')]; })()`);
    deepEqual(line, [true, true, true]);
    await mouse('mouseReleased', { x: from.x, y: foot });
    await until(order, (/** @type {string} */ now) => now !== was);
    await sleep(500);
    equal((await evaluate('(window.on = false, seen)')).filter(Boolean).length, 0, 'not in one frame of it');
    equal(await evaluate(SEEN), false, 'the hand is where it comes up');
    await evaluate(`${node('b3')}.scrollIntoView({ block: 'center', behavior: 'instant' }); true`);
    await mouse('mouseMoved', { x: from.x, y: 300 });
    equal(await until(() => evaluate(SEEN), Boolean), true, 'and then it comes');
  });
}
