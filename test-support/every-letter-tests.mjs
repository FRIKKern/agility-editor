// The letter tests of one way to write: the named moments, and work at random (every-letter.mjs has what is asked).
// Agility's own page and an app have a test file each, since the two together take five minutes on GitHub.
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

/** @param {string} where a name in WAYS */
export function lettersIn(where) {
  const way = WAYS[where];
  assert.ok(way, `there is no way called ${where}`);
  test(`${where}: every letter is accounted for in the named moments`, async (t) => {
    const all = Object.assign({ 'a save fails, and saves work again': FAILS,
      'a save fails, and nothing more is written': FAILS_LAST }, MOMENTS, MARKED,
      ...HAPPENS.map(momentsWith));
    for (const [name, steps] of Object.entries(all)) {
      await t.test(name, async (t) => { assert.ok(await everyLetter(losesNone(agility(await way(t))), steps)); });
    }
  });

  test(`${where}: Backspace takes the first text away, and the author is told that the next letter is not written`,
    async (t) => {
      const page = agility(await way(t)), taken = /** @type {typeof FAILS} */ ([['press', 0], ['mark', 'all'],
        ['Backspace'], ['Backspace'], ['type', 1]]);
      assert.equal(await everyLetter(page, taken), 1);
    });

  for (const [what, todo] of Object.entries(TODO)) for (const [name, steps] of Object.entries(momentsWith(what))) {
    test(`${where}: ${name}`, { todo }, async (t) => { await everyLetter(agility(await way(t)), steps); });
  }

  test(`${where}: every letter is accounted for in work at random`, async (t) => {
    const page = { texts: 3, happens: HAPPENS, marks: true };
    for (let seed = 1; seed <= 12; seed++) {
      await t.test(`seed ${seed}`, async (t) => {
        assert.ok(await everyLetter(losesNone(agility(await way(t))), atRandom(seed, 40, page)) >= 0);
      });
    }
  });
}
