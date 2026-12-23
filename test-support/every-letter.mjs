// No letter is lost in silence. Work as somebody who writes does it, in any editor: after everything that happens, each
// letter that was typed is among the words, or the person has been told what became of it. How an editor keeps words
// doesn't matter, so more than one can be tried by this. It imports nothing.
//
// It asks four things of a page, each of which can be slow:
//   press(n)      a press in the words of text `n`, which opens it (0 is the first; there are at least two)
//   take(what)    a letter where the caret is, as a browser writes it: first the key, then what is about to be written,
//                 and the letter only if the page prevents neither. Or 'Enter', 'Backspace', 'Escape', 'Undo', 'Redo',
//                 or 'Left', which moves the caret over one letter. The caret stands last in the text after a press,
//                 and after an Undo of the paragraph below
//   words()       every word there is now, a string for each text. An open text as it is now, not as it was stored
//   told(letter)  whether the person has been told what became of this letter, or, right after it was typed and went
//                 nowhere, that it did. Never yes for a letter still there: then a true word later doesn't count
// Two more, if the page has them:
//   happens       what can come from outside, by name: { 'a save is answered': () => …, … }
//   again()       the person goes away once all is saved, and opens the page again: every word there is then, or null
//                 if they have been told that not all was saved. Without this, words that wait for ever in a text that
//                 nobody finished look as if they were kept
//
// A page without a browser must lose the caret as one does: an element that is moved or taken out loses it
// without an event, and document.hasFocus() stays true. Else this is green while words are lost. A browser also takes
// the caret from what is hidden, inert or disabled. Most such pages don't, so that has to be tried in a browser.

/** @typedef {{ press: (n: number) => unknown, take: (what: string) => unknown,
 *   words: () => string[] | Promise<string[]>, told: (letter: string) => boolean | Promise<boolean>,
 *   happens?: Record<string, () => unknown>, again?: () => Promise<string[] | null> | string[] | null }} Page */
/** What is done: ['press', 1], ['type', 3], ['Enter'], or ['happens', 'a save is answered']. ['full stop'] writes one,
 * so that two texts can end alike. ['last'] and ['not last'] say where in its text the letter just typed stands.
 * @typedef {[string, (string | number)?]} Step */

// Each letter is another, so that one can't stand for the next: the signs of one Chinese block, one after the other.
const FIRST = 0x4e00;
const names = (/** @type {string[]} */ letters) => letters.map((c) => `${c} (number ${c.charCodeAt(0) - FIRST + 1})`);

/** Does the steps, and throws at the first letter that is lost in silence.
 * @param {Page} page @param {Iterable<Step>} steps @returns {Promise<number>} how many letters were typed */
export async function everyLetter(page, steps) {
  /** Where each letter is: among the words, taken back by an Undo, or gone with a word about it.
   * @type {Map<string, 'there' | 'back' | 'gone'>} */ const letters = new Map();
  /** Letters that an Undo brought back. @type {Set<string>} */ const returned = new Set();
  /** What the person had been told while the letter was still there: an old word is no word about its loss.
   * @type {Set<string>} */ const old = new Set();
  /** @type {string[]} */ const done = [];
  /** What the latest Undo took back, while nothing else has been done. @type {string[]} */ let taken = [];
  const fail = (/** @type {string} */ what) => { throw new Error(`${what}. What was done: ${done.join(' › ')}`); };
  const all = async () => (await page.words()).join('\n');

  /** After a step: each letter is there, or accounted for. `may`: how many the person has asked to have taken away. */
  async function count(/** @type {string} */ step, may = 0) {
    const words = await all(), missing = [];
    for (const [letter, was] of letters) {
      if (words.includes(letter)) {
        if (was !== 'there' && step === 'Undo') returned.add(letter);
        letters.set(letter, 'there');
      }
      else if (was === 'there') missing.push(letter);
    }
    /** @type {string[]} */ const silent = [];
    for (const letter of missing) {
      letters.set(letter, step === 'Undo' ? 'back' : 'gone');
      // Redo takes away only what it took away before: a letter that an Undo had brought back.
      if (step === 'Undo' || (step === 'Redo' && returned.has(letter))) continue;
      if (old.has(letter) || !await page.told(letter)) silent.push(letter);
    }
    if (silent.length > may) fail(`${step}: gone, and nobody said so: ${names(silent).join(', ')}`);
    for (const [letter, was] of letters) if (was === 'there' && await page.told(letter)) old.add(letter);
    return missing;
  }

  for (const [kind, what] of steps) {
    const texts = kind === 'Backspace' ? (await page.words()).length : 0;
    done.push(kind === 'type' ? `${what} letters` : what === undefined ? kind : kind === 'press' ? `press ${what}`
      : `${what}`);
    if (kind === 'type') {
      if (!(Number(what) > 0)) fail('How many letters?');
      for (let i = 0; i < Number(what); i++) {
        const letter = String.fromCharCode(FIRST + letters.size);
        await page.take(letter);
        const there = (await all()).includes(letter);
        letters.set(letter, there ? 'there' : 'gone');
        if (!there && !await page.told(letter)) fail(`${names([letter])} was typed and went nowhere, in silence`);
        await count('a letter');
      }
    } else if (kind === 'press') { await page.press(Number(what)); await count('press'); }
    else if (kind === 'happens') {
      const happen = page.happens?.[String(what)];
      if (!happen) return fail(`This page has no “${what}”`);
      await happen();
      await count(String(what));
    } else if (kind === 'full stop') { await page.take('.'); await count(kind); }
    else if (kind === 'last' || kind === 'not last') {
      const letter = String.fromCharCode(FIRST + letters.size - 1);
      const last = (await page.words()).some((text) => text.endsWith(letter));
      if (last !== (kind === 'last')) fail(`${names([letter])} is ${last ? '' : 'not '}last in its text`);
    }
    else { await page.take(kind); }
    if (kind === 'Undo') { taken = await count(kind); continue; }
    if (kind === 'Redo') {
      const lost = taken.filter((letter) => letters.get(letter) !== 'there');
      await count(kind);
      const still = lost.filter((letter) => letters.get(letter) !== 'there');
      if (still.length) fail(`Redo did not bring back what Undo took: ${names(still).join(', ')}`);
    } else if (kind === 'Backspace') {
      // It takes a letter, or else an empty text or a break.
      await count(kind, Number((await page.words()).length === texts));
    } else if (!['type', 'press', 'happens', 'last', 'not last'].includes(kind)) await count(kind);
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

/** An ordinary day, and an odd one. @type {Record<string, Step[]>} */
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
  'Redo with new words in the text': [['press', 0], ['type', 3], ['Redo'], ['type', 1], ['Escape']],
  'Redo twice': [['press', 0], ['type', 3], ['Undo'], ['Redo'], ['Redo'], ['type', 1], ['Escape']],
  'Enter in the middle of a word': [['press', 0], ['type', 4], ['Left'], ['Left'], ['Enter'], ['type', 1], ['Undo'],
    ['Redo'], ['Escape']],
  'write in the middle of a word': [['press', 0], ['type', 4], ['Left'], ['Left'], ['type', 2], ['not last'],
    ['press', 1]],
  'Undo of a new paragraph that ends as the one above': [['press', 0], ['type', 2], ['full stop'], ['Enter'],
    ['type', 2], ['full stop'], ['Undo'], ['type', 2], ['last'], ['Escape']],
  'Backspace in a new, empty paragraph': [['press', 0], ['type', 3], ['Enter'], ['Backspace'], ['type', 1], ['Escape']],
  'Backspace to nothing, and write on': [['press', 0], ['Enter'], ['type', 2], ['Backspace'], ['Backspace'],
    ['Backspace'], ['type', 2], ['Escape']],
};

/** Moments with something from outside in them: before the text is left, after it, and while a new one is open.
 * @param {string} what a name in `happens` @returns {Record<string, Step[]>} */
export const momentsWith = (what) => ({
  [`${what}, while another text is on its way`]: [['press', 1], ['type', 2], ['press', 0], ['type', 2],
    ['happens', what], ['type', 2], ['Escape']],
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
    else if (at === 15 && random(2)) steps.push(random(3) ? ['Left'] : ['Redo']);
    else if (at < 16) { steps.push(['Escape']); writing = false; }
    else if (happens.length) steps.push(['happens', happens[random(happens.length)]]);
  }
  return steps;
}
