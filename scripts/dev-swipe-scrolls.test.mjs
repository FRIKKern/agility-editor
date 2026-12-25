// In Chrome at phone width, by a finger: a swipe that starts on a text or a picture scrolls the page, and moves and
// stores nothing. A finger that rests on a block first carries it, and a size handle needs no rest. Each touch has a
// time of its own, so a slow machine makes no rest out of a swipe. Safari is not tried here.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { editor, node, openPage, OPTIONS } from '../test-support/held-page.mjs';
import { until } from '../test-support/look-tab.mjs';

/** The time between two moves of the finger, in ms. */
const STEP = 16;
const PICTURE = 'b5', TEXT = 'b7';
const STORED = `fetch('/api/draft').then((answer) => answer.text())`;
const FRAMES = `JSON.stringify(${editor}.section.layout.frames)`;

/** The page at 390 px, `id` in the middle of the window. From now on `window.told` has what the finger did there.
 * @param {import('node:test').TestContext} t @param {string} id */
async function start(t, id) {
  const me = await openPage(t, 14, 390), { evaluate, paint, send } = me;
  await send('Emulation.setTouchEmulationEnabled', { enabled: true });
  await evaluate(`${node(id)}.scrollIntoView({ block: 'center', behavior: 'instant' })`);
  await paint();
  await evaluate(`(() => { window.told = { lifted: 0, taken: 0, rest: null }; let down = 0;
    const hear = (type, run) => addEventListener(type, run, { capture: true, passive: true });
    hear('pointerdown', (ev) => { down = ev.timeStamp; });
    hear('pointermove', (ev) => { told.rest ??= Math.round(ev.timeStamp - down); });
    hear('pointercancel', () => { told.taken++; });
    new MutationObserver((all) => { for (const { addedNodes } of all) for (const one of addedNodes) {
      if (one.matches?.('[data-held], [data-slot=agility-ghost]')) told.lifted++; } })
      .observe(${editor}, { childList: true, subtree: true });
    return true; })()`);
  return me;
}

/** A finger goes down at `from`, rests, and moves by `dx` and `dy` in ten steps.
 * @param {any} me @param {{ x: number, y: number }} from @param {number} dx @param {number} dy @param {number} [rest]
 * @returns {Promise<() => Promise<void>>} lifts it */
async function finger({ send, paint }, from, dx, dy, rest = STEP) {
  const down = Date.now();
  const touch = (/** @type {string} */ type, /** @type {number} */ ms, /** @type {any[]} */ ...touchPoints) =>
    send('Input.dispatchTouchEvent', { type, touchPoints, timestamp: (down + ms) / 1000 });
  await touch('touchStart', 0, from);
  if (rest > STEP) await pause(rest);
  for (let i = 1; i <= 10; i++) {
    await touch('touchMove', rest + (i - 1) * STEP, { x: from.x + dx * i / 10, y: from.y + dy * i / 10 });
    await paint();
  }
  return () => touch('touchEnd', rest + 10 * STEP);
}

for (const [id, what] of [[TEXT, 'a text'], [PICTURE, 'a picture']]) {
  test(`a swipe that starts on ${what} scrolls the page, and stores nothing`, OPTIONS, async (t) => {
    const me = await start(t, id), { evaluate, order, spot } = me;
    const was = [await order(), await evaluate(FRAMES), await evaluate(STORED)], top = await evaluate('scrollY');
    const lift = await finger(me, await spot(id), 0, -300);
    const went = await evaluate('scrollY') - top;
    await lift();
    await pause(500);
    const told = await evaluate('told');
    t.diagnostic(`the page went ${went} px, ${JSON.stringify(told)}`);
    ok(told.rest < 100, `it is a swipe: the first move came after ${told.rest} ms`);
    ok(went > 200, `the page follows the finger: ${went} px`);
    deepEqual([told.lifted, told.taken], [0, 1], 'nothing was in the hand, and the browser took the finger once');
    deepEqual([await order(), await evaluate(FRAMES), await evaluate(STORED)], was);
  });
}

test('a finger that rests on a text and then moves carries it past the next one, and the page stands still', OPTIONS,
  async (t) => {
    const me = await start(t, TEXT), { evaluate, order, spot } = me, was = (await order()).split(',');
    const top = await evaluate('scrollY'), n = was.indexOf(TEXT);
    const by = await evaluate(`(() => { const box = (at) => at.getBoundingClientRect(), next = box(${node(was[n + 1])});
      return (next.top + next.bottom) / 2 - box(${node(TEXT)}).bottom + 12; })()`);
    const lift = await finger(me, await spot(TEXT), 0, by, 150), told = await evaluate('told');
    ok(told.rest >= 100, `it rested: ${told.rest} ms`);
    ok(told.lifted > 0, 'it is in the hand');
    deepEqual([told.taken, await evaluate('scrollY')], [0, top], 'the browser leaves the finger, and the page stays');
    await lift();
    const now = was.toSpliced(n, 2, was[n + 1], TEXT).join();
    await until(order, (/** @type {string} */ is) => is === now);
    await until(() => evaluate(STORED), (/** @type {string} */ stored) =>
      JSON.parse(stored).section.blocks.map((/** @type {{ id: string }} */ block) => block.id).join() === now);
  });

test('a finger pulls a size handle at once, up and to the side, and the page stands still', OPTIONS, async (t) => {
  const me = await start(t, PICTURE), { evaluate, order, paint } = me, was = [await order(), await evaluate(FRAMES)];
  await evaluate(`${editor}.select(['${PICTURE}']); true`);
  await paint();
  const top = await evaluate('scrollY');
  // What takes the press is the unseen 24 px square that lies over the handle and is its child (grid.js).
  const from = await evaluate(`(() => { const block = ${node(PICTURE)};
    const handle = block.querySelector('[data-resize=se]');
    const r = handle.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    const box = (el) => { const b = el?.getBoundingClientRect(); return b && [b.left, b.top, b.right, b.bottom]; };
    const name = (el) => [el.localName, el.className, ...Object.values(el.dataset).slice(0, 3)].join(' ').trim();
    return { x, y, on: document.elementFromPoint(x, y)?.closest('[data-resize]') === handle,
      met: JSON.stringify({ x, y, window: [innerWidth, innerHeight], display: getComputedStyle(handle).display,
        handle: box(handle), block: box(block), panel: box(document.querySelector('.inspector')),
        over: document.elementsFromPoint(x, y).slice(0, 5).map(name) }) }; })()`);
  t.diagnostic(from.met);
  ok(from.on, `the handle is there to press: ${from.met}`);
  const lift = await finger(me, { x: from.x, y: from.y }, -120, -60), told = await evaluate('told');
  t.diagnostic(JSON.stringify(told));
  ok(told.rest < 100, `without a rest: ${told.rest} ms`);
  deepEqual([told.taken, await evaluate('scrollY')], [0, top], 'the browser leaves the finger, and the page stays');
  await lift();
  await until(() => evaluate(FRAMES), (/** @type {string} */ now) => now !== was[1]);
  equal(await order(), was[0]);
});
