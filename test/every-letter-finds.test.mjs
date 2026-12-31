// What test-support/every-letter.mjs asks can be passed by an editor that keeps every letter where it was typed, and by
// no other: the small editor below breaks it in each way we know, and is found out in each.
import assert from 'node:assert/strict';
import test from 'node:test';
import { everyLetter } from '../test-support/every-letter.mjs';
import { atRandom, MARKED, MOMENTS, momentsWith } from '../test-support/every-letter-moments.mjs';

/** The least editor there can be: two texts, one open at a time, Undo and Redo. `fault` is how it loses letters.
 * @param {string} [fault] @returns {import('../test-support/every-letter.mjs').Page} */
function small(fault = '') {
  let texts = ['', ''], open = -1, box = '', at = 0, end = 0, redone = false, closed = false;
  /** @type {string[][]} */ const past = [], next = /** @type {string[][]} */ ([]);
  const begin = (/** @type {number} */ n) => { closed = false; open = n; box = texts[n]; at = end = box.length; };
  const leave = () => {
    const words = fault === 'the last letter goes when a text is left' ? box.slice(0, -1)
      : fault === 'leaving turns the words round' ? [...box].reverse().join('') : box;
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
    at = end = to;
  };
  /** Puts `words` in place of what is from `from` to `to`, which is what is marked if anything is. */
  const cut = (words = '', from = at, to = end) => {
    if (at !== end) [from, to] = [at, end];
    if (fault === 'marked words take one more with them' && at !== end) to++;
    box = box.slice(0, Math.max(0, from)) + words + box.slice(to);
    at = end = Math.max(0, from) + words.length;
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
      } else if (what === 'Left') at = end = fault === 'Left does nothing' || at !== end ? at : Math.max(0, at - 1);
      else if (what === 'Enter' && open >= 0) {
        const halves = [box.slice(0, at), box.slice(end + Number(fault === 'Enter in a word takes a letter'))];
        put(open, 1, fault === 'Enter swaps the two halves' ? halves.reverse() : halves);
        if (fault === 'Enter opens another text') begin(0);
        if (fault === 'Enter ends the text') open = -1;
        closed = fault === 'Enter opens a text nobody can write in';
      } else if (open < 0) return;
      else if (what === 'Backspace' && !end && fault === 'Backspace first in a text takes a letter elsewhere') {
        texts = texts.map((text, n) => n === open - 1 ? text.slice(0, -1) : text);
      } else if (what === 'Backspace' && !end && open > 0) {
        const above = fault === 'Backspace takes a letter of the text above' ? texts[open - 1].slice(0, -1)
          : texts[open - 1];
        put(open - 1, 2, [above + box], above.length);
      } else if (what === 'Backspace') cut('', at - (fault === 'Backspace takes two' ? 2 : 1));
      else if (what === 'Delete') cut('', at, end + (fault === 'Delete takes two' ? 2 : 1));
      else if (what.length === 1 && !closed && fault !== 'letters never reach the text') {
        if (fault === 'a letter over marked words goes last' && at !== end) { cut(); at = end = box.length; }
        cut(what);
      }
    },
    at: () => open < 0 ? null : { text: open, from: at, to: end, closed },
    mark: (from, to) => { at = from; end = to; },
    paste(words) {
      if (fault === 'a paste loses its last line') words = words.split('\n').slice(0, -1).join('\n') || words;
      if (fault === 'pasted lines come in the wrong order') words = words.split('\n').reverse().join('\n');
      if (fault === 'a paste takes the words after it') box = box.slice(0, end);
      if (open >= 0) cut(words);
    },
    words: () => open < 0 ? texts : texts.with(open, box),
    told: () => fault === 'an old word counts as told',
    again: () => fault === 'a text that is left is put in twice' ? texts.map((text) => text + text) : texts,
    happens: { 'the page is drawn again': () => {
      if (/closes the text|old word/.test(fault)) open = -1;
      if (fault === 'a save turns the texts round' && open < 0) texts = texts.toReversed();
      if (fault === 'a save writes the words twice') texts = texts.map((text) => text + text);
      if (fault === 'a save takes Redo away') next.length = 0;
    } },
  };
}

const TRIED = { ...MOMENTS, ...MARKED, ...momentsWith('the page is drawn again'),
  'two letters taken': /** @type {any} */ ([['press', 0], ['type', 3], ['Backspace']]),
  'Redo after an answer': /** @type {any} */ ([['press', 0], ['type', 2], ['press', 1], ['type', 1], ['Escape'],
    ['Undo'], ['happens', 'the page is drawn again'], ['Redo']]) };
test('a step the page can’t do is no pass', async () => {
  await assert.rejects(everyLetter(small(), [['happens', 'rain']]), /This page has no “rain”/);
  await assert.rejects(everyLetter(small(), [['press', 0], ['type']]), /How many letters\?/);
});

test('an editor that keeps every letter passes', async () => {
  for (const steps of Object.values(TRIED)) await everyLetter(small(), steps);
  for (let seed = 1; seed < 60; seed++) {
    await everyLetter(small(), atRandom(seed, 60, { texts: 2, marks: seed % 2 > 0 }));
  }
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
  ['Backspace first in a text takes a letter elsewhere', /Backspace: gone, and nobody said so/],
  ['Delete takes two', /Delete: gone, and nobody said so/],
  ['marked words take one more with them', /gone, and nobody said so/],
  ['a letter over marked words goes last', /typed in the wrong place/],
  ['a paste loses its last line', /pasted and went nowhere, in silence/],
  ['a paste takes the words after it', /a paste: gone, and nobody said so|pasted in the wrong place/],
  ['Backspace takes a letter of the text above', /Backspace: gone, and nobody said so/],
  ['a second Redo takes away what the first brought', /Redo: gone, and nobody said so/],
  ['Left does nothing', /is last in its text/],
  ['Enter in a word takes a letter', /Enter: gone, and nobody said so/],
  ['a redraw closes the text', /the page is drawn again: gone, and nobody said so/],
  ['Enter swaps the two halves', /Enter: the words are not where they were/],
  ['Enter opens another text', /Enter: another text is open/],
  ['Enter opens a text nobody can write in', /Enter: a text is open that nobody can write in/],
  ['Enter ends the text', /typed and went nowhere, in silence/],
  ['leaving turns the words round', /(Escape|press): the words are not where they were/],
  ['pasted lines come in the wrong order', /pasted in the wrong place/],
  ['a save turns the texts round', /the page is drawn again: the words are not where they were/],
  ['a save writes the words twice', /the page is drawn again: . \(number 1\) is there more than once/],
  ['a save takes Redo away', /Redo did not bring back what Undo took/],
])) test(`it finds an editor where ${fault}`, async () => {
  /** @type {string[]} */ const found = [];
  for (const steps of Object.values(TRIED)) await everyLetter(small(fault), steps).catch((e) => found.push(e.message));
  assert.ok(found.some((message) => says.test(message)), found.join('\n') || 'nothing was found');
});
