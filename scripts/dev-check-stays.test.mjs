// Check page never moves the page, in headless Chrome at 1440 and 390 px in a long article: from its top, its middle
// and its foot, with a block chosen, and with a text open, for a check that passes, one that finds something and one
// that fails, each of which takes its time. The place, the choice, the focus and the caret are as before the answer,
// and it is said once. Show result goes there. With AGILITY_EVIDENCE_DIR set each place is saved as
// check-done-stays-….png.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { article, STATE } from '../test-support/check-done-page.mjs';
import { query } from '../test-support/look-tab.mjs';
import { findChrome } from './lib/chrome.mjs';
import { CHECK, EDITOR } from './lib/keyboard-journey.mjs';

const WHAT = { pass: /^Check page is done: /, finds: /^Check page is done: 1 thing to fix\. /,
  fails: /^Check page couldn’t finish\. / };
const OWN = { pass: /^Clean on Web/, finds: /^Blocked/, fails: /^Couldn’t check/ };
/** Where the author is, and which block is chosen there: the one in the middle of the window. */
const stand = (/** @type {string} */ to) => `(() => { scrollTo({ top: ${to}, behavior: 'instant' });
  const at = document.elementsFromPoint(innerWidth / 2, innerHeight / 2).map((el) => el.closest('[data-block-id]'))
    .find(Boolean);
  if (at) ${EDITOR}.select([at.dataset.blockId]);
  scrollTo({ top: ${to}, behavior: 'instant' }); })()`;
const END = 'document.documentElement.scrollHeight';
const PLACES = { top: '0', middle: `${END} / 2`, foot: END };

for (const width of [1440, 390]) {
  test(`at ${width} px the page stays where the author is, whatever Check page finds`, {
    skip: !findChrome(), timeout: 240000,
  }, async (t) => {
    /** @type {keyof typeof WHAT} */ let what = 'pass';
    const { evaluate, start, answered, write, shot, still, height } = await article(t, width, 'light', 16,
      async (/** @type {string} */ _origin, /** @type {any} */ { section, rev }) => {
        if (what === 'fails') throw new Error('No.');
        const { id: blockId } = section.blocks.find((/** @type {any} */ block) => block.type === 'heading');
        const findings = what === 'pass' ? [] : [{ law: 'skipped-heading-level', blockId, level: 3, previous: 1 }];
        const laws = findings.map(({ law }) => ({ id: law, status: 'fail', measured: 1 }));
        return { bundle: { rev, laws, status: laws.length ? 'fail' : 'pass',
          diffs: [320, 375, 768, 1280, 1440].map((at) => ({ width: at, changed_px: 0 })) }, findings };
      });
    /** What the author has: place, choice, focus and caret, and where the words are in the window. */
    const own = (/** @type {any} */ now) => [now.y, now.chosen, now.focus, now.caret, now.words];
    const answer = async (/** @type {string} */ at, /** @type {any} */ before) => {
      const now = await answered(), why = `${width} ${at} ${what}`;
      deepEqual(own(now), own(before), why);
      const all = await evaluate('window.said');
      const from = all.findLastIndex((/** @type {string[]} */ [who, words]) => who === 'result'
        && words.startsWith('Checking')) + 1;
      const live = all.slice(from).filter((/** @type {any[]} */ [, words, aloud]) => aloud && words);
      // At the foot the result can stand in the window. There it is read where it is.
      const seen = now.label === 'Check page';
      equal(seen, now.result >= 0 && now.result < height, `${why}: ${JSON.stringify(now)}`);
      deepEqual([...new Set(live.map(([who]) => who))], [seen ? 'result' : 'bar'], `${why}: ${JSON.stringify(live)}`);
      if (seen) match(live[0][1], OWN[what], why);
      else {
        equal(live.length, 1, why);
        match(now.note, WHAT[what], why);
        ok(now.drawn && now.inWindow, `${why}: the top says it`);
      }
      return seen;
    };
    for (what of /** @type {const} */ (['pass', 'finds', 'fails'])) {
      for (const [at, to] of Object.entries(PLACES)) {
        const before = await start(stand(to)); // as it was before the press
        const seen = await answer(at, before);
        if (what === 'finds') await shot(`stays-${at}`);
        if (seen) continue;
        await evaluate(`${query(CHECK)}.click()`);
        await still();
        const went = await evaluate(STATE);
        deepEqual([went.focus, went.label], ['proof-status', 'Check page'], `${at} ${what}: Show result goes there`);
        ok(went.result >= 0 && went.result < height, `${at} ${what}: in view`);
      }
      await start();
      await write();
      await evaluate('document.activeElement.setSelectionRange(4, 4)');
      await answer('a text open', await evaluate(STATE));
    }
  });
}
