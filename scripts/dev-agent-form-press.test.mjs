// A draft, never merged. An agent changes another paragraph while "Edit paragraph" is open, and Apply is pressed for
// 120 ms, as a hand does it. That press can be lost. This says whether the form is still open with the author's words
// then, and whether a second press puts them in. A lost first press isn't red here: lost words are.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { freePort } from '../src/element/chrome-harness.mjs';
import { author, ONE, TITLE as LAMP, TWO } from '../test-support/text-owner-author.mjs';
import { FORM, MORE, through } from '../test-support/text-owner-boxes.mjs';
import { startTestChrome } from './lib/chrome.mjs';

const APPLY = 'ui-button[aria-label="Apply paragraph"]', TIMES = 10;
test('an agent changes another paragraph while Edit paragraph is open, and Apply is pressed for 120 ms', {
  timeout: 400000,
}, async (t) => {
  ok(process.env.GITHUB_ACTIONS, 'this runs on GitHub only');
  const port = await freePort(), rows = [];
  ok(await startTestChrome(t, port), 'the test owns Chrome');
  for (let round = 1; round <= TIMES; round++) {
    const a = await author(port, 'page', { agent: { name: 'helper', token: 'test-only' } });
    try {
      const why = await through(a, FORM, () => a.agent('p2', 'From someone else.'));
      deepEqual(why, [], 'the words are in the form before the press');
      await a.evaluate(`window.hits = [];
        for (const type of ['pointerdown', 'click']) addEventListener(type, (event) => {
          if (event.composedPath().some((el) => el.matches?.('${APPLY}'))) window.hits.push(type); }, true)`);
      /** One press on Apply, and what the author has after it. */
      const apply = async () => {
        await a.evaluate('window.hits.length = 0');
        const spot = await a.evaluate(`(async () => { const el = document.querySelector('${APPLY} [data-slot=button]');
          el.scrollIntoView({ block: 'center' });
          await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
          const r = el.getBoundingClientRect();
          return { x: r.left + r.width / 2, y: r.top + Math.min(r.height / 2, 14) }; })()`);
        const mouse = { ...spot, button: 'left', clickCount: 1 };
        await a.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...mouse });
        await sleep(120);
        await a.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...mouse });
        await a.react(700);
        const { form, list } = await a.seen();
        return { hits: await a.evaluate('window.hits'), form, page: list.map(({ text }) => text),
          stored: (await a.stored())[1] };
      };
      const first = await apply(), second = first.form === null ? null : await apply();
      await a.rest();
      const row = { round, first, second, stored: await a.stored(), said: await a.told() };
      rows.push(row);
      console.log(`FORM ${JSON.stringify(row)}`);
    } finally { await a.close(); }
  }
  const lost = rows.filter(({ first }) => first.form !== null);
  console.log(`FORM SUM ${JSON.stringify({ of: rows.length, firstPressLost: lost.length,
    openWithTheWords: lost.filter(({ first }) => first.form === MORE).length,
    secondPressPutThemIn: lost.filter(({ second }) => second?.form === null && second.page.includes(MORE)).length,
    stored: rows.filter(({ stored }) => stored.includes(MORE)).length })}`);
  for (const { round, first, second, stored } of rows) {
    equal(first.hits[0], 'pointerdown', `round ${round}: the press began on Apply`);
    // The first press may be lost. The words may not.
    ok(first.form === MORE || (first.form === null && first.page.includes(MORE)), `round ${round}: the words are kept`);
    // While the form is open the page draws its words too, so what is stored tells whether they are in.
    if (second) equal(first.stored, ONE, `round ${round}: not in before the second press`);
    const last = second ?? first;
    deepEqual([last.form, last.page.slice(0, 2)], [null, [LAMP, MORE]], `round ${round}: and go in`);
    ok(stored.includes(MORE), `round ${round}: and are stored`);
    ok([TWO, 'From someone else.'].includes(last.page[2]));
  }
});
