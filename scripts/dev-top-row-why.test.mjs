// A Reset, or an Undo reset, that is refused, on Agility's own page in headless Chrome at 390, 768, 1000, 1280 and
// 1440 px, and at 200 % text on a phone. The reason is always there to be read: beside Redo where it has room, else
// whole under the row. Undo and Check page stay where they are. With AGILITY_EVIDENCE_DIR set it saves why-*.png there.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { devLooks, EDITOR, lookName } from '../test-support/dev-looks.mjs';
import { longArticle } from '../test-support/long-article.mjs';
import { resetPage } from '../test-support/reset.mjs';
import { findChrome } from './lib/chrome.mjs';

const OPTIONS = { skip: !findChrome(), timeout: 120000 };
const REASONS = ['The disk is full.', 'The page is being published just now. Try again in a minute.',
  'The disk that this page is kept on is full, and so is “the one that stands beside it in the cellar”. Ask '
    + 'whoever looks after the server to make some room there, and then try once more.'];
const SERVER = `(() => { const real = fetch; window.fetch = async (to, init) => window.why && init?.method
  && init.method !== 'GET' ? Response.json({ error: window.why }, { status: 500 }) : real(to, init); })()`;
const UNDO = '.top ui-button[aria-label=Undo] [data-slot=button]';
const FACTS = `(() => {
  const said = document.querySelector('[data-slot=agility-said]'), node = document.querySelector('#reset-status');
  const at = (query) => { const { left, top } = document.querySelector(query).getBoundingClientRect();
    return [left, top].map(Math.round); };
  const { left, top, right, bottom } = node.getBoundingClientRect(), range = new Range();
  range.selectNodeContents(document.querySelector('[data-slot=agility-canvas] h1'));
  const on = [[left + 2, top + 4], [right - 2, top + 4], [left + 2, bottom - 4], [right - 2, bottom - 4]];
  return { drawn: node.checkVisibility() && (node.dataset.said ?? node.textContent), whole: node.textContent,
    cut: node.scrollWidth > node.clientWidth || node.scrollHeight > node.clientHeight + 2,
    covered: on.filter(([x, y]) => !said.contains(document.elementFromPoint(x, y))),
    hangs: said.hasAttribute('data-hang'), ends: bottom, title: range.getBoundingClientRect().top,
    under: top >= document.querySelector('${UNDO}').getBoundingClientRect().bottom,
    places: [at('${UNDO}'), at('#check button')] }; })()`;
const UNDO_RESET = '#undo-reset [data-slot=button]';

for (const look of /** @type {import('../test-support/dev-looks.mjs').LOOKS} */ ([[390, 'compact', 'light', 16],
  [768, 'wide', 'light', 16], [1000, 'wide', 'light', 16], [1280, 'wide', 'light', 16], [1440, 'wide', 'dark', 16],
  [390, 'compact', 'light', 32]])) {
  for (const [i, why] of REASONS.entries()) {
    test(`at ${lookName(look)} a refused Reset says why, reason ${i + 1}`, OPTIONS, async (t) => {
      const page = await devLooks(t, undefined, look[0] > 600), { evaluate, click, wait, shot } = page;
      await page.open(look, longArticle(3));
      await evaluate(SERVER);
      await page.still();
      const rest = await evaluate(FACTS);
      ok(rest.places.flat().every((/** @type {number} */ at) => at > 0), `both are drawn ${rest.places}`);
      const refused = async (/** @type {string} */ what, /** @type {string} */ name) => {
        await wait(`document.querySelector('#reset-status').textContent.startsWith('Could not ${what}')`);
        await pause(300);
        const now = await evaluate(FACTS);
        t.diagnostic(JSON.stringify(now));
        await shot(`why-${name}-${i + 1}`);
        equal(now.drawn, `Could not ${what}. ${why}`);
        equal(now.whole, `Could not ${what}. The page is unchanged. ${why}`, 'a screen reader gets it all');
        deepEqual([now.cut, now.covered, now.places], [false, [], rest.places]);
        equal(now.under, now.hangs, 'in the row, or under it');
        ok(now.ends <= now.title, `it ends at ${now.ends}, the title begins at ${now.title}`);
      };
      await evaluate(`window.why = ${JSON.stringify(why)}`);
      await resetPage(evaluate, click);
      await refused('reset the page', 'reset');

      await evaluate(`window.why = ''`);
      const rev = await evaluate(`${EDITOR}.rev`);
      await resetPage(evaluate, click);
      await page.saved(rev);
      await evaluate(`window.why = ${JSON.stringify(why)}`);
      await click(UNDO_RESET);
      await refused('undo the reset', 'undo-reset');
      ok(await evaluate(`document.querySelector('${UNDO_RESET}').checkVisibility()`), 'and it can be tried again');
    });
  }
}
