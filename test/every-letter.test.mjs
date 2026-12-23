// No letter is lost in silence, on Agility's own page and in an app: the named moments, and work at random. What is
// asked is in test-support/every-letter.mjs, for any editor. every-letter-kinds.test.mjs has every kind of text, and
// every-letter-finds.test.mjs an editor that breaks it in each way we know.
import assert from 'node:assert/strict';
import test from 'node:test';
import { everyLetter } from '../test-support/every-letter.mjs';
import { atRandom, MARKED, MOMENTS, momentsWith } from '../test-support/every-letter-moments.mjs';
import { agility, losesNone } from '../test-support/every-letter-page.mjs';
import { WAYS } from '../test-support/held-saves.mjs';

const HAPPENS = ['a save is answered', 'every save is answered', 'the next saves fail', 'saves work again'];
// Fault 21 in docs/FAULTS.md: drawn again by something else than the author, an open text closes, and what is written
// next goes nowhere. When it is mended, this goes up among the others.
const TODO = { 'the page is drawn again': 'an open text closes when the page is drawn again (fault 21)' };
/** @type {import('../test-support/every-letter.mjs').Step[]} */
const FAILS = [['press', 0], ['type', 2], ['happens', 'the next saves fail'], ['press', 1], ['type', 1],
  ['happens', 'every save is answered'], ['happens', 'saves work again'], ['type', 2], ['Escape']];
/** Nothing more is written: the words go with the next change to the page, whatever it is. */
const FAILS_LAST = FAILS.slice(0, -2);

for (const [where, way] of Object.entries(WAYS)) {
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
