// Two answers at one time in the bar's place for words, in headless Chrome at 1440 and 1024 px: what Check page found,
// for an author who has read on, and why Publish request waits. The newest is shown, each is read out once, and the
// one press leads to what the other was about.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { article, STATE } from '../test-support/check-done-page.mjs';
import { query, until } from '../test-support/look-tab.mjs';
import { findChrome } from './lib/chrome.mjs';
import { is } from './lib/keyboard-journey.mjs';

const PUBLISH = '[data-slot=agility-publish] [data-slot=button]', SHOW = '#proof-issues [data-slot=button]';
const WHY = query('[data-slot=agility-publish-why]');
/** A heading that skips a level blocks the page. */
const prove = (/** @type {string} */ _origin, /** @type {any} */ { rev }) => ({
  bundle: { rev, status: 'fail', laws: [{ id: 'skipped-heading-level', status: 'fail', measured: 1 }],
    diffs: [320, 375, 768, 1280, 1440].map((width) => ({ width, changed_px: 0 })) },
  findings: [{ law: 'skipped-heading-level', blockId: 'h2', level: 3, previous: 1 }],
});

// Under 1000 px Publish request stands there first once the check has passed (dev-top-row.test.mjs).
for (const width of [1440, 1024]) {
  test(`at ${width} px what Check page found and why Publish request waits are each shown and read out once`, {
    skip: !findChrome(), timeout: 120000,
  }, async (t) => {
    const { evaluate, press, start, answered, wheel, still, shot } = await article(t, width, 'light', 16, prove);
    const why = () => evaluate(`${WHY}.checkVisibility() ? ${WHY}.textContent : ''`);
    const read = async (/** @type {number} */ count) => {
      const bar = async () => (await evaluate('window.said')).filter(([who]) => who === 'bar')
        .map(([, words]) => words);
      return until(bar, (words) => words?.length >= count);
    };

    // The result first, unseen. Then Publish request says why, and goes to what the result found.
    await start();
    await wheel(1500);
    const found = await answered();
    equal(found.note, 'Check page is done: 1 thing to fix. The result is at the bottom of the page.');
    equal(found.label, 'Show result');
    await evaluate(`${query(PUBLISH)}.focus()`);
    await still();
    await press('Enter');
    ok(await evaluate(is(SHOW)), 'focus is on what must be fixed');
    await until(() => evaluate(STATE), ({ label, note }) => label === 'Check page' && !note);
    equal(await why(), 'Fix the issue in Proof first.', 'the newest answer is the one that is left');
    deepEqual(await read(2), [found.note, 'Fix the issue in Proof first.']);
    await shot('together-why');

    // Publish request first, while the check runs. Then the answer it waits for.
    await start();
    await evaluate(`${query(PUBLISH)}.focus()`);
    await press('Enter');
    await until(why, (words) => words === 'Waiting for Check page.');
    const after = await answered();
    equal(after.label, 'Show result');
    ok(after.drawn, 'the answer is shown');
    equal(await evaluate(`${WHY}.textContent`), '', 'and the reason is over');
    deepEqual(await read(2), ['Waiting for Check page.', after.note]);
    await shot('together-found');
  });
}
