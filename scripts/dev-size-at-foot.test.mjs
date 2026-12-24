// In Chrome with a mouse, at real speed: a picture near the end of the page is let go smaller, the page scrolled to
// its foot. The shorter page scrolls up by itself, and nothing below the picture may go down first and then up again.
import { deepEqual, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { node, openPage, OPTIONS } from '../test-support/held-page.mjs';
import { BELOW, coats, OVER, state, take } from '../test-support/held-size.mjs';
import { until } from '../test-support/look-tab.mjs';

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
          ...${look} }); if (performance.now() - from < 600) next(); }); next(); }, { once: true }); true`);
      await mouse('mouseReleased', { x: from.x + dx, y: from.y + dy });
      await until(() => evaluate(state), (/** @type {string} */ now) => now !== was);
      await evaluate('new Promise((done) => setTimeout(() => done(true), 700))');
      const frames = await evaluate('seen');
      t.diagnostic(JSON.stringify([stood, ...frames].map(({ ms = 'held', after, scroll }) => [ms, scroll, ...after])));
      ok(stood.after.length && stood.scroll > frames.at(-1).scroll, 'the shorter page has scrolled');
      ok(frames.filter((/** @type {any} */ f) => f.ms < 240).length > 3, 'it is seen on the way');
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
    });
}
