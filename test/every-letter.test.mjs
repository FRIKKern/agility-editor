// No letter is lost in silence, on Agility's own page and in an app: the named moments, and work at random. What is
// asked is in test-support/every-letter.mjs, for any editor. The small editor below breaks it in each way we know.
import assert from 'node:assert/strict';
import test from 'node:test';
import { atRandom, everyLetter, MOMENTS, momentsWith } from '../test-support/every-letter.mjs';
import { agility } from '../test-support/every-letter-page.mjs';
import { WAYS } from '../test-support/held-saves.mjs';

const HAPPENS = ['a save is answered', 'every save is answered', 'the next saves fail', 'saves work again'];
// Fault 21 in docs/FAULTS.md: drawn again by something else than the author, an open text closes, and what is written
// next goes nowhere. When it is mended, this goes up among the others.
const TODO = { 'the page is drawn again': 'an open text closes when the page is drawn again (fault 21)' };
/** @type {import('../test-support/every-letter.mjs').Step[]} */
const FAILS = [['press', 0], ['type', 2], ['happens', 'the next saves fail'], ['press', 1], ['type', 1],
  ['happens', 'every save is answered'], ['happens', 'saves work again'], ['type', 2], ['Escape']];

for (const [where, way] of Object.entries(WAYS)) {
  test(`${where}: every letter is accounted for in the named moments`, async (t) => {
    const all = Object.assign({ 'a save fails, and saves work again': FAILS }, MOMENTS, ...HAPPENS.map(momentsWith));
    for (const [name, steps] of Object.entries(all)) {
      await t.test(name, async (t) => { assert.ok(await everyLetter(agility(await way(t)), steps)); });
    }
  });

  for (const [what, todo] of Object.entries(TODO)) for (const [name, steps] of Object.entries(momentsWith(what))) {
    test(`${where}: ${name}`, { todo }, async (t) => { await everyLetter(agility(await way(t)), steps); });
  }

  test(`${where}: every letter is accounted for in work at random`, async (t) => {
    const page = { texts: 3, happens: HAPPENS };
    for (let seed = 1; seed <= 12; seed++) {
      await t.test(`seed ${seed}`, async (t) => {
        assert.ok(await everyLetter(agility(await way(t)), atRandom(seed, 40, page)) >= 0);
      });
    }
  });
}

/** The least editor there can be: two texts, one open at a time, Undo and Redo. `fault` is how it loses letters.
 * @param {string} [fault] @returns {import('../test-support/every-letter.mjs').Page} */
function small(fault = '') {
  let texts = ['', ''], open = -1, box = '', at = 0, redone = false;
  /** @type {string[][]} */ const past = [], next = /** @type {string[][]} */ ([]);
  const begin = (/** @type {number} */ n) => { open = n; box = texts[n]; at = box.length; };
  const leave = () => {
    const words = fault === 'the last letter goes when a text is left' ? box.slice(0, -1) : box;
    if (open >= 0 && words !== texts[open] && fault !== 'leaving puts nothing in the page') {
      past.push(texts);
      next.length = 0;
      texts = texts.with(open, words);
    }
    open = -1;
  };
  const step = (/** @type {string[][]} */ from, /** @type {string[][]} */ to) => {
    const n = open;
    leave();
    if (from.length) { to.push(texts); texts = from.pop() ?? texts; }
    if (n >= 0 && fault !== 'no text is open after Undo') begin(Math.min(n, texts.length - 1));
  };
  /** Puts `parts` in place of `many` texts from `n`, as a step, with the caret first in the last of them, or at `to`.
   * @param {number} n @param {number} many @param {string[]} parts */
  const put = (n, many, parts, to = 0) => {
    leave();
    past.push(texts);
    next.length = 0;
    texts = texts.toSpliced(n, many, ...parts);
    begin(n + parts.length - 1);
    at = to;
  };
  const cut = (/** @type {number} */ n, letter = '') => {
    box = box.slice(0, Math.max(0, at - n)) + letter + box.slice(at);
    at = Math.max(0, at - n) + letter.length;
  };
  return {
    press(n) { leave(); begin(n % texts.length); },
    take(what) {
      if (what !== 'Redo') redone = false;
      if (what === 'Escape') leave();
      else if (what === 'Undo') step(past, next);
      else if (what === 'Redo') {
        if (fault === 'Redo throws away new words' && open >= 0) box = texts[open];
        if (fault === 'a second Redo takes away what the first brought' && redone) box = '';
        if (fault !== 'Redo does nothing') step(next, past);
        redone = true;
      } else if (what === 'Left') at = fault === 'Left does nothing' ? at : Math.max(0, at - 1);
      else if (what === 'Enter' && open >= 0) {
        put(open, 1, [box.slice(0, at), box.slice(at + Number(fault === 'Enter in a word takes a letter'))]);
      } else if (what === 'Backspace' && !at && open > 0) {
        const above = fault === 'Backspace takes a letter of the text above' ? texts[open - 1].slice(0, -1)
          : texts[open - 1];
        put(open - 1, 2, [above + box], above.length);
      } else if (what === 'Backspace') cut(fault === 'Backspace takes two' ? 2 : 1);
      else if (what.length === 1 && open >= 0 && fault !== 'letters never reach the text') cut(0, what);
    },
    words: () => open < 0 ? texts : texts.with(open, box),
    told: () => fault === 'an old word counts as told',
    again: () => fault === 'a text that is left is put in twice' ? texts.map((text) => text + text) : texts,
    happens: { 'the page is drawn again': () => { if (/closes the text|old word/.test(fault)) open = -1; } },
  };
}

const TRIED = { ...MOMENTS, ...momentsWith('the page is drawn again'), 'two letters taken': /** @type {any} */ (
  [['press', 0], ['type', 3], ['Backspace']]) };
test('a step the page can’t do is no pass', async () => {
  await assert.rejects(everyLetter(small(), [['happens', 'rain']]), /This page has no “rain”/);
  await assert.rejects(everyLetter(small(), [['press', 0], ['type']]), /How many letters\?/);
});

test('an editor that keeps every letter passes', async () => {
  for (const steps of Object.values(TRIED)) await everyLetter(small(), steps);
  for (let seed = 1; seed < 60; seed++) await everyLetter(small(), atRandom(seed, 60, { texts: 2 }));
});

for (const [fault, says] of /** @type {[string, RegExp][]} */ ([
  ['letters never reach the text', /went nowhere, in silence/],
  ['the last letter goes when a text is left', /Escape: gone, and nobody said so: . \(number 3\)/],
  ['leaving puts nothing in the page', /gone, and nobody said so/],
  ['a text that is left is put in twice', /with . \(number 1\).* in it more than once/],
  ['no text is open after Undo', /went nowhere, in silence/],
  ['Redo does nothing', /Redo did not bring back what Undo took/],
  ['Redo throws away new words', /Redo: gone, and nobody said so/],
  ['an old word counts as told', /the page is drawn again: gone, and nobody said so/],
  ['Backspace takes two', /Backspace: gone, and nobody said so/],
  ['Backspace takes a letter of the text above', /Backspace: gone, and nobody said so/],
  ['a second Redo takes away what the first brought', /Redo: gone, and nobody said so/],
  ['Left does nothing', /is last in its text/],
  ['Enter in a word takes a letter', /Enter: gone, and nobody said so/],
  ['a redraw closes the text', /the page is drawn again: gone, and nobody said so/],
])) test(`it finds an editor where ${fault}`, async () => {
  /** @type {string[]} */ const found = [];
  for (const steps of Object.values(TRIED)) await everyLetter(small(fault), steps).catch((e) => found.push(e.message));
  assert.ok(found.some((message) => says.test(message)), found.join('\n') || 'nothing was found');
});
