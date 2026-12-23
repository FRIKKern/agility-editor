// No letter is lost in silence. Work as somebody who writes does it, in any editor: after everything that happens, each
// letter that was typed is among the words, or the person has been told what became of it. The editor's own way of
// keeping words doesn't matter, so more than one editor can be tried by this. It imports nothing.
//
// It asks four things of a page, each of which can be slow:
//   press(n)      a press in the words of text `n`, which opens it (0 is the first; there are at least two)
//   take(what)    a letter where the caret is, as a browser writes it, or 'Enter', 'Backspace', 'Escape', 'Undo' or
//                 'Redo'
//   words()       every word there is now: a list of strings. An open text as it is now, not as it was stored
//   told(letter)  whether the person has been told what became of this letter, or, right after it was typed and went
//                 nowhere, that it did
// Two more, if the page has them:
//   happens       what can come from outside, by name: { 'a save is answered': () => …, … }
//   again()       the person goes away once all is saved, and opens the page again: every word there is then, or null
//                 if they have been told that not all was saved. Without this, words that wait for ever in a text that
//                 nobody finished look as if they were kept
//
// A page without a browser must lose the caret as a real one does: an element that is moved or taken out loses it
// without an event, and document.hasFocus() stays true. Else this is green while words are lost.

/** @typedef {{ press: (n: number) => unknown, take: (what: string) => unknown,
 *   words: () => string[] | Promise<string[]>, told: (letter: string) => boolean | Promise<boolean>,
 *   happens?: Record<string, () => unknown>, again?: () => Promise<string[] | null> | string[] | null }} Page */
/** What is done: ['press', 1], ['type', 3], ['Enter'], or ['happens', 'a save is answered'].
 * @typedef {[string, (string | number)?]} Step */

// Each letter is another, so that one can't stand for the next: the signs of one Chinese block, one after the other.
const FIRST = 0x4e00;
const names = (/** @type {string[]} */ letters) => letters.map((c) => `${c} (number ${c.charCodeAt(0) - FIRST + 1})`);

/** Does the steps, and throws at the first letter that is lost in silence.
 * @param {Page} page @param {Iterable<Step>} steps @returns {Promise<number>} how many letters were typed */
export async function everyLetter(page, steps) {
  /** Where each letter is: among the words, taken back by an Undo, or gone with a word about it.
   * @type {Map<string, 'there' | 'back' | 'gone'>} */ const letters = new Map();
  /** @type {string[]} */ const done = [];
  /** What the latest Undo took back, while nothing else has been done. @type {string[]} */ let taken = [];
  const fail = (/** @type {string} */ what) => { throw new Error(`${what}. What was done: ${done.join(' › ')}`); };
  const all = async () => (await page.words()).join('\n');

  /** After a step: each letter is there, or accounted for. `may`: how many the person has asked to have taken away. */
  async function count(/** @type {string} */ step, may = 0) {
    const words = await all(), missing = [];
    for (const [letter, was] of letters) {
      if (words.includes(letter)) letters.set(letter, 'there');
      else if (was === 'there') missing.push(letter);
    }
    /** @type {string[]} */ const silent = [];
    for (const letter of missing) {
      letters.set(letter, step === 'Undo' ? 'back' : 'gone');
      if (step !== 'Undo' && step !== 'Redo' && !await page.told(letter)) silent.push(letter);
    }
    if (silent.length > may) fail(`${step}: gone, and nobody said so: ${names(silent).join(', ')}`);
    return missing;
  }

  for (const [kind, what] of steps) {
    done.push(kind === 'type' ? `${what} letters` : what === undefined ? kind : kind === 'press' ? `press ${what}`
      : `${what}`);
    if (kind === 'type') {
      for (let i = 0; i < Number(what); i++) {
        const letter = String.fromCharCode(FIRST + letters.size);
        await page.take(letter);
        const there = (await all()).includes(letter);
        letters.set(letter, there ? 'there' : 'gone');
        if (!there && !await page.told(letter)) fail(`${names([letter])} was typed and went nowhere, in silence`);
        await count('a letter');
      }
    } else if (kind === 'press') { await page.press(Number(what)); await count('press'); }
    else if (kind === 'happens') { await page.happens?.[String(what)]?.(); await count(String(what)); }
    else { await page.take(kind); }
    if (kind === 'Undo') { taken = await count(kind); continue; }
    if (kind === 'Redo') {
      const lost = taken.filter((letter) => letters.get(letter) !== 'there');
      await count(kind);
      const still = lost.filter((letter) => letters.get(letter) !== 'there');
      if (still.length) fail(`Redo did not bring back what Undo took: ${names(still).join(', ')}`);
    } else if (!['type', 'press', 'happens'].includes(kind)) await count(kind, Number(kind === 'Backspace'));
    taken = [];
  }
  if (page.again) {
    await page.take('Escape');
    done.push('Escape');
    await count('Escape');
    const words = (await page.again())?.join('\n');
    const kept = [...letters.keys()].filter((letter) => letters.get(letter) === 'there');
    if (words === undefined) return letters.size;
    const lost = kept.filter((letter) => !words.includes(letter));
    if (lost.length) fail(`The page is opened again without ${names(lost).join(', ')}, and nobody said so`);
    const twice = kept.filter((letter) => words.split(letter).length > 2);
    if (twice.length) fail(`The page is opened again with ${names(twice).join(', ')} in it more than once`);
  }
  return letters.size;
}

/** What a person does on an ordinary day, and on an odd one. @type {Record<string, Step[]>} */
export const MOMENTS = {
  'write, and leave with Escape': [['press', 0], ['type', 3], ['Escape']],
  'write, and press in another text': [['press', 0], ['type', 3], ['press', 1], ['type', 2], ['press', 0], ['type', 1]],
  'press in the text that is open': [['press', 0], ['type', 2], ['press', 0], ['type', 2]],
  'write on after Undo': [['press', 0], ['type', 2], ['Escape'], ['press', 0], ['Undo'], ['type', 2]],
  'write on after Undo and Redo': [['press', 0], ['type', 2], ['Undo'], ['Redo'], ['type', 2], ['Escape']],
  'Undo in a text just opened, after work in another': [['press', 0], ['type', 2], ['press', 1], ['Undo'], ['type', 2]],
  'new paragraphs': [['press', 0], ['type', 2], ['Enter'], ['type', 2], ['Enter'], ['type', 2], ['Escape']],
  'Undo of a new paragraph, and write on': [['press', 0], ['type', 1], ['Enter'], ['type', 2], ['Undo'], ['type', 2]],
  'Enter, and Undo at once': [['press', 0], ['type', 2], ['Enter'], ['Undo'], ['type', 2], ['Escape']],
  'Backspace to nothing, and write on': [['press', 0], ['Enter'], ['type', 2], ['Backspace'], ['Backspace'],
    ['Backspace'], ['type', 2], ['Escape']],
};

/** Moments with something from outside in them: before the text is left, after it, and while a new one is open.
 * @param {string} what a name in `happens` @returns {Record<string, Step[]>} */
export const momentsWith = (what) => ({
  [`${what}, in the middle of a word`]: [['press', 0], ['type', 2], ['happens', what], ['type', 2], ['Escape']],
  [`${what}, right after a text is left`]: [['press', 0], ['type', 2], ['press', 1], ['happens', what], ['type', 2]],
  [`${what}, in a new paragraph`]: [['press', 0], ['type', 1], ['Enter'], ['happens', what], ['type', 2], ['Escape']],
  [`${what}, after Undo`]: [['press', 0], ['type', 2], ['Undo'], ['happens', what], ['type', 2], ['Escape']],
});

/** A way out of a text that comes under `happens`: a press beside it, a button, the phone's keyboard that is closed.
 * The words are kept whatever way it is, after a word and in a new paragraph.
 * @param {string} way @returns {Record<string, Step[]>} */
export const momentsOut = (way) => ({
  [`out by ${way}`]: [['press', 0], ['type', 3], ['happens', way], ['press', 1], ['type', 1]],
  [`out of a new paragraph by ${way}`]: [['press', 0], ['Enter'], ['type', 3], ['happens', way]],
});

/** Work at random, the same for the same seed. Nobody types after Escape: they are done, and press first.
 * @param {number} seed @param {number} length @param {{ texts: number, happens?: string[] }} page
 * @returns {Step[]} */
export function atRandom(seed, length, { texts, happens = [] }) {
  let x = seed * 7919 + 13, writing = false;
  const random = (/** @type {number} */ n) => { x = (x * 48271) % 2147483647; return x % n; };
  /** @type {Step[]} */ const steps = [];
  while (steps.length < length) {
    const at = random(20);
    if (!writing || at < 4) { steps.push(['press', random(texts)]); writing = true; }
    else if (at < 10) steps.push(['type', 1 + random(3)]);
    else if (at < 12) steps.push(['Enter']);
    else if (at < 13) steps.push(['Backspace']);
    else if (at < 15) { steps.push(['Undo']); if (random(2)) steps.push(['Redo']); }
    else if (at < 16) { steps.push(['Escape']); writing = false; }
    else if (happens.length) steps.push(['happens', happens[random(happens.length)]]);
  }
  return steps;
}
