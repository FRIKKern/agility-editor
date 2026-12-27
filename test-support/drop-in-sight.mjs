// A long page in Chrome with a text open in its middle, and a picture beside it that is carried past the text, by mouse
// or by finger (scripts/dev-drop-in-sight.test.mjs).
import { deepEqual, ok } from 'node:assert/strict';
import { setTimeout as pause } from 'node:timers/promises';
import { HOLD } from '../src/canvas/touch-hold.js';
import { editor, node, openPage } from './held-page.mjs';
import { query, until } from './look-tab.mjs';

export const PICTURE = 'b14', UP = -1, DOWN = 1, HIGH = 900, rect = 'getBoundingClientRect()';
export const canvas = query('[data-slot=agility-canvas]'), TOP = `${canvas}.${rect}.top`;
export const TEXT = '[data-slot=agility-text]', LOOSE = `${canvas}.style.overflowAnchor`;
export const HELD = `document.querySelectorAll('[data-held]').length`;
export const WORDS = `${editor}.section.blocks.map((b) => b.id + ' ' + (b.text ?? b.heading ?? '')).sort()`;
/** The block the picture is carried past, whose text is open. */
export const past = (/** @type {number} */ way) => way === UP ? 'b13' : 'b15';
export const plain = Array.from({ length: 30 }, (_, i) => `b${i}`);
/** The order once `id` stands past the block beside it. @param {string} id @param {number} way */
export const moved = (id, way) => {
  const next = plain.filter((each) => each !== id);
  next.splice(plain.indexOf(id) + way, 0, id);
  return next.join();
};

/** A long page, scrolled to its middle, with the text beside the picture open.
 * @param {any} t @param {number} width @param {number} way
 * @param {{ own?: boolean, open?: boolean, app?: string }} [how] `own`: the page scrolls in a box of its own, as in
 * some apps. `app`: run in the page before the text opens, to put an app's answers in */
export async function start(t, width, way, { own = false, open = true, app = '' } = {}) {
  const me = await openPage(t, 30, width), { evaluate, mouse, spot } = me, near = past(way);
  if (app) await evaluate(app);
  if (own) await evaluate(`document.querySelector('main').style.cssText = 'height:640px;overflow-y:auto'; true`);
  const box = own ? query('main') : 'document.scrollingElement';
  await evaluate(`(() => { const r = ${node(near)}.${rect};
    ${box}.scrollBy({ top: (r.top + r.bottom) / 2 - ${way === UP ? 320 : 560}, behavior: 'instant' }); })()`);
  await pause(300);
  if (open) {
    const at = await spot(near);
    await mouse('mouseMoved', at);
    await mouse('mousePressed', at, 1);
    await mouse('mouseReleased', at);
    await until(() => evaluate(`!!${node(near)}.querySelector('${TEXT}')`), Boolean);
    await pause(500); // what comes with an open text has come
  }
  const [over, under, high] = await evaluate(`(() => { const box = ${box};
    return [box.scrollTop, box.scrollHeight - box.clientHeight - box.scrollTop,
      ${node(PICTURE)}.${rect}.height]; })()`);
  ok(Math.min(over, under) > high, `room to jump: ${over} over, ${under} under, the picture ${high}`);
  // Each value the canvas has been given since.
  await evaluate(`(() => { window.given = []; const canvas = ${canvas};
    new MutationObserver(() => { given.push(canvas.style.overflowAnchor); })
      .observe(canvas, { attributeFilter: ['style'] }); })()`);
  return me;
}

/** From a place on the picture to where its edge in front is just past the middle of the block beside it.
 * @param {any} me @param {number} way @param {boolean} [handle] by its handle @param {number} [low] */
export async function path({ evaluate, mouse }, way, handle = false, low = HIGH - 130) {
  const { from, by } = await evaluate(`(() => { const p = ${node(PICTURE)}.${rect}, r = ${node(past(way))}.${rect};
    return { from: { x: p.left + p.width / 2, y: (Math.max(p.top, 130) + Math.min(p.bottom, ${low})) / 2 },
      by: (r.top + r.bottom) / 2 - (${way} < 0 ? p.top : p.bottom) + ${6 * way} }; })()`);
  await mouse('mouseMoved', from);
  if (handle) {
    Object.assign(from, await evaluate(`(() => { const r = ${node(PICTURE)}.querySelector('[data-grip]').${rect};
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`));
    await mouse('mouseMoved', from);
  }
  const on = await evaluate(`(() => { const at = document.elementFromPoint(${from.x}, ${from.y});
    return [at?.closest('[data-block-id]')?.dataset.blockId, !!at?.closest('[data-grip]')]; })()`);
  deepEqual(on, [PICTURE, handle], 'the hand is on it');
  return { from, to: { x: from.x, y: from.y + by } };
}

/** A finger that rests on the block first, as a person's does. One that sets off at once scrolls the page, and the
 * open text is left (src/canvas/touch-hold.js). @param {any} me @param {any} from @param {any} to */
export async function byFinger({ send, paint }, from, to) {
  const touch = (/** @type {string} */ type, /** @type {any[]} */ ...touchPoints) =>
    send('Input.dispatchTouchEvent', { type, touchPoints });
  await send('Emulation.setTouchEmulationEnabled', { enabled: true });
  await touch('touchStart', from);
  await pause(HOLD + 50);
  for (let i = 1; i <= 10; i++) {
    await touch('touchMove', { x: from.x, y: from.y + (to.y - from.y) * i / 10 });
    await paint();
  }
  return () => touch('touchEnd');
}

/** The page has stood still since `was`, and does so half a second later, when a phone's rows are back.
 * @param {any} t @param {any} me @param {number} was */
export async function still(t, { evaluate, paint }, was) {
  await until(() => evaluate(HELD), (n) => n === 0);
  await paint();
  const first = await evaluate(TOP);
  await pause(500);
  const last = await evaluate(TOP);
  t.diagnostic(`the canvas went ${(first - was).toFixed(1)} px, and ${(last - was).toFixed(1)} half a second later`);
  ok(Math.abs(first - was) <= 2 && Math.abs(last - was) <= 2, `it stood at ${was}, then ${first}, then ${last}`);
}

/** The picture is in sight, and nothing is left on the canvas. @param {any} me @param {number} [low] */
export async function landed({ evaluate }, low = HIGH - 130) {
  const seen = await evaluate(`(() => { const p = ${node(PICTURE)}.${rect};
    return Math.min(p.bottom, ${low}) - Math.max(p.top, 130); })()`);
  ok(seen >= 100, `${seen} px of the picture is in sight`);
  await until(() => evaluate(LOOSE), (now) => now === '');
}
