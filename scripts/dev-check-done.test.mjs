// Check page's answer in a long article, in headless Chrome at 390 px with 200 % text. The bar says how it went, and
// Check page in the header leads to the result, in its place and with its size. That the page stays where the author
// is: dev-check-stays.test.mjs. With
// AGILITY_EVIDENCE_DIR set it saves check-done-<what>-….png there.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { answerOf, article, STATE } from '../test-support/check-done-page.mjs';
import { query, until } from '../test-support/look-tab.mjs';
import { findChrome } from './lib/chrome.mjs';
import { CHECK } from './lib/keyboard-journey.mjs';

const PUBLISH = '.top ui-button[aria-label="Publish request"] [data-slot=button]';
const HIGH = `document.querySelector('.top').offsetHeight`;

for (const [width, text] of [[390, 32]]) {
  test(`at ${width} ${text} px Show result has Check page's place and size, and is gone once the result is seen`, {
    skip: !findChrome(), timeout: 120000,
  }, async (t) => {
    /** @type {'pass' | 'fails'} */ let what = 'pass';
    const { evaluate, start, answered, wheel, write, still, shot } = await article(t, width, 'light', text,
      async (/** @type {string} */ _origin, /** @type {any} */ draft) => answerOf(what, draft));
    const before = await start(), high = await evaluate(HIGH);
    await wheel(40);
    const after = await answered();
    console.log(`SIZE ${width} ${text} ${JSON.stringify([before, after])}`);
    equal(before.label, 'Check page');
    equal(after.label, 'Show result');
    deepEqual([after.check, after.more], [before.check, before.more], 'nothing in the header moves');
    ok(after.whole, 'its words fit');
    match(after.note, /^Check page is done: Clean on Web.*\. The result is at the bottom of the page\.$/);
    ok(/^Check(ed\.| page is done:)/.test(after.drawn), `in the bar: ${after.drawn}`);
    await shot('header');
    // The author goes there with no button.
    await evaluate("document.getElementById('proof-status').scrollIntoView({ block: 'center', behavior: 'instant' })");
    await until(() => evaluate(STATE), ({ label, note }) => label === 'Check page' && !note);
    await still();
    await shot('next');
    equal(await evaluate(HIGH), high, 'the next step makes the header neither higher nor lower');
    if (width * 16 / text >= 1000) deepEqual((await evaluate(STATE)).check, before.check);
    else {
      // In little room Publish request has its place now, up to the same edge.
      const [check, ends] = await evaluate(`[${query(CHECK)}.checkVisibility(),
        ${query(PUBLISH)}.getBoundingClientRect().right]`);
      const edge = width < 600 ? 12 : 16;
      deepEqual([check, Math.abs(width - edge - ends) < 1], [false, true], `Publish request ends at ${ends}`);
    }

    // With a text open the answer goes over its hint, which is back once the result is seen.
    await start();
    await write();
    ok((await evaluate(STATE)).hint, 'the open text has its hint');
    const over = await answered();
    deepEqual([over.label, over.hint], ['Show result', '']);
    await evaluate("document.getElementById('proof-status').scrollIntoView({ block: 'center', behavior: 'instant' })");
    await until(() => evaluate(STATE), ({ label, drawn, hint }) => label === 'Check page' && !drawn && hint);

    // One that couldn't finish has nothing to show: the button stays, and trying again is one press.
    what = 'fails';
    const pressed = await start(), failed = await answered();
    deepEqual([failed.label, failed.check, failed.y, failed.focus],
      ['Check page', pressed.check, pressed.y, pressed.focus]);
    equal(failed.note, 'Check page couldn’t finish. The result is at the bottom of the page.');
    ok(failed.drawn.startsWith('Check page couldn’t finish.'), `in the bar: ${failed.drawn}`);
    what = 'pass';
    await evaluate(`${query(CHECK)}.click()`);
    await until(() => evaluate(STATE), ({ label, note }) => label === 'Show result' && / is done: /.test(note));
  });
}
