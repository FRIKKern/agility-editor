// In Chrome with a mouse, on a page of 60 blocks: nothing heavy starts from the press on a block until it has landed,
// and then it comes. Agility compares the page with Email and Terminal when the browser is idle, and a press that is
// still, or a drag between two frames, looks idle too. What each frame costs goes in the log.
import { equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { openPage, OPTIONS } from '../test-support/held-page.mjs';
import { until } from '../test-support/look-tab.mjs';

test('60 blocks: nothing heavy starts from the press until the block has landed', OPTIONS, async (t) => {
  const me = await openPage(t, 60), { evaluate, mouse, spot, watch, paint } = me;
  // Asked for as the page itself asks for its comparison (src/chrome/surface-parity.js).
  await evaluate(`import('/src/chrome/when-idle.js').then(({ whenIdle }) => { window.did = []; window.up = 0;
    addEventListener('pointerup', () => { window.up = performance.now(); }, true);
    window.ask = () => { whenIdle(window, () => { did.push(performance.now()); }); return true; }; return true; })`);
  const after = (/** @type {number} */ ms) =>
    evaluate(`new Promise((done) => setTimeout(() => done(did.length), ${ms}))`);
  // A drag, and then a press that lifts nothing.
  for (const [id, lifts] of /** @type {const} */ ([['b2', true], ['b1', false]])) {
    await evaluate('scrollTo({ top: 0, behavior: "instant" }); did.length = 0; true');
    await paint();
    const from = await spot(id), to = lifts ? { x: from.x + 40, y: 820 } : from;
    await mouse('mouseMoved', from);
    if (lifts) await watch();
    await mouse('mousePressed', from, 1);
    await evaluate('ask()');
    // Longer than the browser may put it off, 500 ms.
    equal(await after(900), 0, `${id}: pressed`);
    if (lifts) {
      for (let i = 1; i <= 60; i++) {
        await mouse('mouseMoved', { x: from.x + 40 * i / 60, y: from.y + (to.y - from.y) * i / 60 }, 1);
        await paint();
      }
      await evaluate('ask()');
      equal(await after(900), 0, 'in the hand');
    }
    const frames = lifts ? (await evaluate('stop()')).filter((/** @type {any} */ f) => f.held) : [];
    await mouse('mouseReleased', to);
    const asked = lifts ? 2 : 1;
    const came = await until(() => evaluate('did.length'), (/** @type {number} */ n) => n >= asked);
    equal(came, asked, 'and then it comes');
    ok(await evaluate('did.every((at) => at >= window.up + 390)'), `${id}: once it has landed`);
    if (lifts) await costs(t, me, frames);
  }
});

/** What the frames cost goes in the log. In milliseconds it is a demand only in a lab, where nothing else runs on the
 * machine: with AGILITY_EVIDENCE_DIR. @param {any} t @param {any} me @param {any[]} frames */
async function costs(t, { evaluate }, frames) {
  // Taking the block up is a frame of its own, the first or the one after it. The goal for it too is 34 ms, two frames.
  const all = frames.map((f) => f.took), up = Math.max(all[0], all[1]);
  const took = all.filter((_, i) => i !== (all[1] > all[0] ? 1 : 0)).sort((a, b) => a - b);
  t.diagnostic(`taken up in ${up.toFixed(0)} ms, then ${took.length} frames, middle ${
    took[took.length >> 1].toFixed(1)}, worst ${took.at(-1).toFixed(0)}`);
  t.diagnostic(`the page's own work: ${JSON.stringify(await evaluate(`Object.fromEntries(Object.entries(cost)
    .map(([type, each]) => [type, each.slice(0, 6)]))`))}, slow frames: ${JSON.stringify(await evaluate('slow'))}`);
  if (!process.env.AGILITY_EVIDENCE_DIR) return;
  ok(up <= 100, `the frame that takes the block up took ${up} ms`); // 50 to 67 on 23 December 2026
  ok(took.at(-1) <= 34, `the worst of the others took ${took.at(-1)} ms`);
}
