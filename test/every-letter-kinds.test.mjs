// No letter is lost in silence, in every kind of text on one page, also when a field that fills two paragraphs is
// changed in between. What is asked is in test-support/every-letter.mjs.
import assert from 'node:assert/strict';
import test from 'node:test';
import { KINDS, pageOfTexts, TEXTS } from '../test-support/every-kind-of-text.mjs';
import { everyLetter } from '../test-support/every-letter.mjs';
import { atRandom, momentsOut, momentsWith } from '../test-support/every-letter-moments.mjs';
import { agility, losesNone } from '../test-support/every-letter-page.mjs';
import { own } from '../test-support/held-saves.mjs';

const HAPPENS = ['a save is answered', 'every save is answered', 'the next saves fail', 'saves work again',
  'the page is drawn again'];

/** Written on after Enter: at once, after an Undo, and with words that are pasted. */
const AFTER_ENTER = /** @type {import('../test-support/every-letter.mjs').Step[][]} */ ([
  [['type', 2], ['Enter'], ['type', 2], ['Escape']],
  [['Enter'], ['type', 1], ['Enter'], ['type', 1], ['Undo'], ['type', 1]],
  [['type', 1], ['Enter'], ['type', 2], ['Undo'], ['type', 1], ['Enter'], ['type', 1]],
  [['Enter'], ['type', 1], ['Enter'], ['Undo'], ['type', 1]],
  [['type', 1], ['Enter'], ['type', 2], ['space'], ['type', 2], ['space'], ['type', 2]],
  [['type', 3], ['Enter'], ['Backspace'], ['type', 1], ['Escape']],
  [['type', 1], ['Enter'], ['paste', 2], ['Enter'], ['paste lines', 2], ['type', 1], ['press', 1], ['type', 1]],
]);
for (const kind of ['paragraph', 'button words']) {
  const n = KINDS.indexOf(kind);
  test(`${kind}: every letter is accounted for as it is written, marked, taken away and pasted`, async (t) => {
    const me = agility(await own(t, [], pageOfTexts()));
    assert.ok(await everyLetter(me, [['press', n], ['type', 5], ['Left'], ['mark', 2], ['type', 1], ['Backspace'],
      ['Backspace'], ['Delete'], ['Delete'], ['paste', 2], ['Escape'], ['Undo'], ['Redo'], ['press', n], ['type', 1],
      ['Enter'], ['type', 1], ['press', n], ['type', 2], ['Left'], ['Enter'], ['Undo'], ['Redo'], ['Escape']]));
  });
}

for (const [article, kinds] of /** @type {[boolean, string[]][]} */ ([
  [true, ['paragraph', 'caption', 'button words']], [false, ['caption', 'quote']]])) {
  for (const kind of kinds) {
    const n = KINDS.indexOf(kind), where = article ? '' : ', no article';
    test(`${kind}${where}: the author writes on after Enter, and nothing is lost in silence`, async (t) => {
      // Only where nothing can follow does the author have to be told.
      const kept = article || kind === 'quote';
      for (const steps of AFTER_ENTER) {
        const page = agility(await own(t, [], pageOfTexts(article)));
        assert.ok(await everyLetter(kept ? losesNone(page) : page, [['press', n], ...steps]));
      }
      const me = await own(t, [], pageOfTexts(article));
      await me.open(Object.values(TEXTS)[n]);
      await me.key('Enter');
      const page = agility(me);
      await page.take('Q');
      assert.equal(await page.told('Q'), !kept);
      assert.equal((await page.words()).join('').includes('Q'), kept);
    });
  }
}

const DETAILS = 'a field is written in Details', ITSELF = 'a field changes by itself';
const itself = Object.entries(momentsWith(ITSELF)).filter(([name]) => !/is left$|after Undo$/.test(name));
for (const [name, steps] of Object.entries({ ...momentsOut(DETAILS), ...Object.fromEntries(itself),
  [`${DETAILS}, and Undo of it and of the words`]: /** @type {import('../test-support/every-letter.mjs').Step[]} */ ([
    ['press', 1], ['type', 3], ['happens', DETAILS], ['Undo'], ['Undo'], ['Redo'], ['Redo'], ['press', 1],
    ['type', 1]]),
})) {
  // By itself: the canvas is drawn again under an open text.
  test(name, async (t) => { await everyLetter(agility(await own(t, [], pageOfTexts())), steps); });
}

test('every kind of text on one page: every letter is accounted for in work at random', async (t) => {
  for (let seed = 21; seed <= 32; seed++) {
    await t.test(`seed ${seed}`, async (t) => {
      const page = { texts: KINDS.length, happens: [...HAPPENS, DETAILS, ITSELF], out: [DETAILS], marks: true };
      const me = losesNone(agility(await own(t, [], pageOfTexts())));
      assert.ok(await everyLetter(me, atRandom(seed, 40, page)) >= 0);
    });
  }
});
