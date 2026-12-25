// In Chrome with a mouse, at real speed: a picture near the end of the page is let go smaller, the page scrolled to
// its foot. The shorter page scrolls up by itself, and nothing below the picture may go down first and then up again.
import { deepEqual, fail, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { node, openPage, OPTIONS } from '../test-support/held-page.mjs';
import { BELOW, coats, OVER, state, take } from '../test-support/held-size.mjs';
import { until } from '../test-support/look-tab.mjs';

// To be seen on the way, more than 3 frames have to be drawn before 240 ms. A slow machine may draw fewer, whatever the
// page does, and then the picture is let go again on a new page, 3 times in all.
const TRIES = 3;
const enough = (/** @type {number[]} */ times) => times.filter((ms) => ms < 240).length > 3;

/** Lets the picture go once, on a page and in a Chrome of its own, and checks all but how many frames there were.
 * @param {import('node:test').TestContext} t
 * @param {{ width: number, dx: number, dy: number, texts: number, above: number }} how
 * @returns {Promise<number[]>} when each frame was drawn, in ms after the release */
async function letGo(t, { width, dx, dy, texts, above }) {
  const me = await openPage(t, 6 + texts, width, 'light', coats(width)), { evaluate, mouse, paint } = me;
  // Higher than a phone, so that the picture is in sight from the foot.
  if (width === 390) await me.view(width, 'light', 1000);
  const from = await take(me, 'b5', 'se', above), was = await evaluate(state);
  const look = `(() => { const top = (el) => Math.round(el.getBoundingClientRect().top);
    return { after: ${BELOW}.map(top), over: ${OVER}, scroll: Math.round(scrollY),
      texts: ['b6', 'b7'].slice(0, ${texts}).map((id) => top(document.querySelector(
        '[data-slot=agility-canvas] [data-block-id=' + id + ']').firstElementChild)) }; })()`;
  await mouse('mousePressed', from, 1);
  for (let i = 1; i <= 8; i++) {
    await mouse('mouseMoved', { x: from.x + dx * i / 8, y: from.y + dy * i / 8 }, 1);
    await paint();
  }
  const stood = await evaluate(look);
  // At its real speed. It begins after the editor's own work for the frame, so each is what is drawn.
  await evaluate(`addEventListener('pointerup', () => { window.seen = []; const from = performance.now();
    const next = () => requestAnimationFrame(() => { seen.push({ ms: Math.round(performance.now() - from),
      ...${look} }); if (performance.now() - from < 600) next(); else window.seenAll = true; }); next(); },
    { once: true }); true`);
  await mouse('mouseReleased', { x: from.x + dx, y: from.y + dy });
  await until(() => evaluate(state), (/** @type {string} */ now) => now !== was);
  // Not a fixed time: on a slow machine the last frame, where all stands still, may be late.
  await until(() => evaluate('window.seenAll === true'), Boolean);
  const frames = await evaluate('seen');
  t.diagnostic(JSON.stringify([stood, ...frames].map(({ ms = 'held', after, scroll }) => [ms, scroll, ...after])));
  ok(stood.after.length && stood.scroll > frames.at(-1).scroll, 'the shorter page has scrolled');
  for (const what of ['after', 'texts']) {
    let last = stood[what];
    for (const f of frames) {
      ok(f[what].every((/** @type {number} */ top, /** @type {number} */ i) => top <= last[i] + 1),
        `${what}: down from ${last} to ${f[what]} at ${f.ms} ms`);
      last = f[what];
    }
  }
  ok(Math.abs(stood.after[1] - frames.at(-1).after[1] - above) <= 1, 'it comes up by what was left to scroll');
  for (const f of frames) deepEqual(f.over, [], `at ${f.ms} ms`);
  return frames.map((/** @type {any} */ f) => f.ms);
}

// Above its foot the page scrolls up by a part of what it gets shorter by, and the rest closes as the words glide.
for (const [width, dx, dy] of [[1440, -330, -180], [390, -160, -60]]) for (const [texts, above] of [[0, 0], [2, 0],
  [2, 60]]) {
  test(`at ${width} px a picture with ${texts} texts below it is let go smaller ${above} px above the foot: no jump`,
    OPTIONS, async (t) => {
      /** @type {number[][]} */
      const tries = [];
      for (let i = 1; i <= TRIES; i++) {
        // Each try closes its Chrome before the next one starts one.
        await t.test(`try ${i}`, async (one) => {
          tries.push(await letGo(one, { width, dx, dy, texts, above }));
        });
        // A try that is red leaves no times. It has made this test red, and there is no other.
        if (tries.length < i || enough(tries[i - 1])) return;
        t.diagnostic(`try ${i}: too few frames to see it on the way, drawn at ${tries[i - 1].join(' ')} ms`);
      }
      fail(`it could not be seen on the way: in each of ${TRIES} tries 3 frames or fewer were drawn before 240 ms. `
        + `They came at ${tries.map((times) => times.join(' ')).join(' ms, then at ')} ms`);
    });
}
