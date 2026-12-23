// The letter tests of one way to write: the named moments, and work at random (every-letter.mjs has what is asked).
// Agility's own page has a test file for each way in: it takes three minutes on GitHub, and what comes after it in the
// same file goes slower, as a page listens to the document for good. An app is light, and has both in one.
import assert from 'node:assert/strict';
import test from 'node:test';
import { everyLetter } from './every-letter.mjs';
import { atRandom, MARKED, MOMENTS, momentsWith } from './every-letter-moments.mjs';
import { agility, losesNone } from './every-letter-page.mjs';
import { WAYS } from './held-saves.mjs';

const HAPPENS = ['a save is answered', 'every save is answered', 'the next saves fail', 'saves work again'];
// Fault 21 in docs/FAULTS.md: drawn again by something else than the author, an open text closes, and what is written
// next goes nowhere. When it is mended, this goes up among the others.
const TODO = { 'the page is drawn again': 'an open text closes when the page is drawn again (fault 21)' };
/** @type {import('../test-support/every-letter.mjs').Step[]} */
const FAILS = [['press', 0], ['type', 2], ['happens', 'the next saves fail'], ['press', 1], ['type', 1],
  ['happens', 'every save is answered'], ['happens', 'saves work again'], ['type', 2], ['Escape']];
/** Nothing more is written: the words go with the next change to the page, whatever it is. */
const FAILS_LAST = FAILS.slice(0, -2);

/** @param {string} where a name in WAYS @param {{ once?: boolean }} [how] `once`: a text is opened by one click */
export function lettersIn(where, { once = false } = {}) {
  const way = WAYS[where], click = once ? ', with one click' : '', first = once ? 21 : 1;
  assert.ok(way, `there is no way called ${where}`);
  const page = async (/** @type {any} */ t) => agility(await way(t), { once });
  test(`${where}: every letter is accounted for in the named moments${click}`, async (t) => {
    const all = Object.assign({ 'a save fails, and saves work again': FAILS,
      'a save fails, and nothing more is written': FAILS_LAST }, MOMENTS, MARKED,
      ...HAPPENS.map(momentsWith));
    for (const [name, steps] of Object.entries(all)) {
      await t.test(name, async (t) => { assert.ok(await everyLetter(losesNone(await page(t)), steps)); });
    }
  });

  const told = 'Backspace takes the first text away, and the author is told that the next letter is not written';
  test(`${where}: ${told}${click}`, async (t) => {
    const taken = /** @type {typeof FAILS} */ ([['press', 0], ['mark', 'all'], ['Backspace'], ['Backspace'],
      ['type', 1]]);
    assert.equal(await everyLetter(await page(t), taken), 1);
  });

  for (const [what, todo] of Object.entries(TODO)) for (const [name, steps] of Object.entries(momentsWith(what))) {
    test(`${where}: ${name}${click}`, { todo }, async (t) => { await everyLetter(await page(t), steps); });
  }

  test(`${where}: every letter is accounted for in work at random${click}`, async (t) => {
    const work = { texts: 3, happens: HAPPENS, marks: true };
    for (let seed = first; seed < first + 12; seed++) {
      await t.test(`seed ${seed}`, async (t) => {
        assert.ok(await everyLetter(losesNone(await page(t)), atRandom(seed, 40, work)) >= 0);
      });
    }
  });
}
