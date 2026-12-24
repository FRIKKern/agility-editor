// In Chrome with a mouse: a picture near the end of the page is let go smaller, the page scrolled to
// its foot. The shorter page scrolls up by itself, and nothing below the picture may go down first and then up again.
// What glides goes on by a sixtieth of a second for each frame that is drawn, as on a machine that keeps up. So
// a slow one draws as much of the way as a fast one, and a jump in one step is a jump on both.
import { deepEqual, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { node, openPage, OPTIONS } from '../test-support/held-page.mjs';
import { BELOW, coats, OVER, state, take } from '../test-support/held-size.mjs';
import { until } from '../test-support/look-tab.mjs';

// So many frames are looked at, or more if something still glides, and so long a slow machine gets for them, in ms.
const LEAST = 36, MOST = 20000;
// What goes further than this, in px, is seen on the way. The picture always does: else there is nothing to check.
const FAR = 20;
/** Where that which is below stands, and how wide the picture is.
 * @typedef {{ after: number[], texts: number[], wide: number }} Look */

/** What is wrong with the way from where all `stood` in the hand to the last of the frames.
 * @param {Look} stood @param {(Look & { glides: number })[]} frames @returns {string[]} */
function faults(stood, frames) {
  const out = [], end = frames[frames.length - 1], on = frames.filter(({ glides }) => glides).length;
  if (on <= 3) out.push(`nothing glides: ${on} frames of ${frames.length}`);
  if (Math.abs(end.wide - stood.wide) <= FAR) {
    out.push(`the picture: too little to check, from ${stood.wide} to ${end.wide} px wide`);
  }
  /** @param {string} what @param {(look: Look) => number} at @param {boolean} seen whether a jump is a fault
   * @param {number} [up] -1 for what may only go up, also when it ends where it was */
  const follow = (what, at, seen, up = undefined) => {
    const from = at(stood), to = at(end), way = up ?? Math.sign(to - from), all = [from, ...frames.map(at)];
    const back = all.findIndex((now, i) => i > 0 && (way ? (now - all[i - 1]) * way < -1 : Math.abs(now - from) > 1));
    if (seen && Math.abs(all[1] - from) > 1) out.push(`${what}: let go at ${from}, and first drawn at ${all[1]}`);
    if (back > 0) out.push(`${what}: the wrong way, from ${all[back - 1]} to ${all[back]}`);
    const between = all.filter((now) => (now - from) * way > 1 && (to - now) * way > 1).length;
    if (seen && Math.abs(to - from) > FAR && between <= 3) out.push(`${what}: a jump from ${from} to ${to}`);
  };
  follow('the picture', ({ wide }) => wide, true);
  stood.after.forEach((_, i) => follow(`below ${i}`, ({ after }) => after[i], true, -1));
  stood.texts.forEach((_, i) => follow(`text ${i}`, ({ texts }) => texts[i], false, -1));
  return out;
}

test('a jump, a step the wrong way and a page where nothing glides are found, and a glide is not', () => {
  const look = (/** @type {number} */ part, glides = 1) => ({ after: [400 - 60 * part], texts: [300 - 60 * part],
    wide: 500 - 200 * part, glides });
  const way = [0, 0.1, 0.3, 0.5, 0.7, 0.9, 1].map((part) => look(part)), still = [look(1, 0), look(1, 0)];
  deepEqual(faults(look(0), [...way, ...still]), []);
  deepEqual(faults(look(0), still), ['nothing glides: 0 frames of 2',
    'the picture: let go at 500, and first drawn at 300', 'the picture: a jump from 500 to 300',
    'below 0: let go at 400, and first drawn at 340', 'below 0: a jump from 400 to 340']);
  // One of them jumps while the others glide, at once or in the middle of the way.
  deepEqual(faults(look(0), [...way.map((each) => ({ ...each, wide: 300 })), ...still]),
    ['the picture: let go at 500, and first drawn at 300', 'the picture: a jump from 500 to 300']);
  deepEqual(faults(look(0), [...way.map((each, i) => ({ ...each, wide: i < 4 ? 500 : 300 })), ...still]),
    ['the picture: a jump from 500 to 300']);
  deepEqual(faults(look(0), [look(0), look(-0.2), ...way, ...still]), ['the picture: the wrong way, from 500 to 540',
    'below 0: the wrong way, from 400 to 412', 'text 0: the wrong way, from 300 to 312']);
  // At the foot what is below ends where it was. It may not go down and come up again.
  const down = [0, 30, 20, 10, 5, 0].map((by, i) => ({ after: [400 + by], texts: [], wide: 500 - 40 * i, glides: 1 }));
  deepEqual(faults(down[0], down), ['below 0: the wrong way, from 400 to 430']);
  // A picture that keeps its size, or nearly, shows nothing.
  for (const to of [500, 520, 480]) deepEqual(faults(look(0), [...way, ...still].map((each) =>
    ({ ...each, wide: Math.round(500 + (to - 500) * (400 - each.after[0]) / 60) }))),
    [`the picture: too little to check, from 500 to ${to} px wide`]);
  deepEqual(faults(look(0), [...way, ...still].map((each) =>
    ({ ...each, wide: Math.round(500 + 21 * (400 - each.after[0]) / 60) }))), []);
});

// Above its foot the page scrolls up by a part of what it gets shorter by, and the rest closes as the words glide.
for (const [width, dx, dy] of [[1440, -330, -180], [390, -160, -60]]) for (const [texts, above] of [[0, 0], [2, 0],
  [2, 60]]) {
  test(`at ${width} px a picture with ${texts} texts below it is let go smaller ${above} px above the foot: no jump`,
    OPTIONS, async (t) => {
      const me = await openPage(t, 6 + texts, width, 'light', coats(width)), { evaluate, mouse, paint } = me;
      // Higher than a phone, so that the picture is in sight from the foot.
      if (width === 390) await me.view(width, 'light', 1000);
      const from = await take(me, 'b5', 'se', above), was = await evaluate(state);
      const look = `(() => { const top = (el) => Math.round(el.getBoundingClientRect().top);
        return { after: ${BELOW}.map(top), over: ${OVER}, scroll: Math.round(scrollY),
          wide: Math.round(${node('b5')}.querySelector('img').getBoundingClientRect().width),
          texts: ['b6', 'b7'].slice(0, ${texts}).map((id) => top(document.querySelector(
            '[data-slot=agility-canvas] [data-block-id=' + id + ']').firstElementChild)) }; })()`;
      await mouse('mousePressed', from, 1);
      for (let i = 1; i <= 8; i++) {
        await mouse('mouseMoved', { x: from.x + dx * i / 8, y: from.y + dy * i / 8 }, 1);
        await paint();
      }
      const stood = await evaluate(look);
      // It begins after the editor's own work for the frame, so each is what is drawn.
      await evaluate(`addEventListener('pointerup', () => { window.seen = []; const held = new Map();
        const from = performance.now();
        const next = () => requestAnimationFrame(() => {
          const all = document.getAnimations();
          for (const one of held.keys()) if (!all.includes(one)) held.delete(one);
          for (const one of all) {
            const { target } = one.effect, { endTime } = one.effect.getComputedTiming();
            if (!target?.closest('[data-slot=agility-canvas]') || !Number.isFinite(endTime)) continue;
            const at = held.has(one) ? held.get(one) + 1000 / 60 : 0;
            if (at >= endTime) { held.delete(one); one.finish(); continue; }
            held.set(one, at); one.pause(); one.currentTime = at;
          }
          seen.push({ ms: Math.round(performance.now() - from), glides: held.size, ...${look} });
          if (held.size || seen.length < ${LEAST}) next(); else window.over = true; });
        next(); }, { once: true }); true`);
      await mouse('mouseReleased', { x: from.x + dx, y: from.y + dy });
      await until(() => evaluate(state), (/** @type {string} */ now) => now !== was);
      const over = await evaluate(`new Promise((done) => { const from = performance.now(), look = () =>
        window.over || performance.now() - from > ${MOST} ? done(!!window.over) : setTimeout(look, 50); look(); })`);
      const frames = await evaluate('seen');
      t.diagnostic(JSON.stringify([stood, ...frames].map(({ ms = 'held', glides, wide, after, scroll }) =>
        [ms, glides ?? 0, wide, scroll, ...after])));
      ok(over, `too slow to tell: ${frames.length} frames in ${MOST / 1000} s, and something is still on its way`);
      ok(stood.after.length && stood.scroll > frames.at(-1).scroll, 'the shorter page has scrolled');
      deepEqual(faults(stood, frames), []);
      ok(Math.abs(stood.after[1] - frames.at(-1).after[1] - above) <= 1, 'it comes up by what was left to scroll');
      for (const f of frames) deepEqual(f.over, [], `at ${f.ms} ms`);
    });
}
