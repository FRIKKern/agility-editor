// No letter is lost in silence. Work as somebody who writes does it, in any editor: after everything that happens, each
// letter that was typed is among the words, once and where it was, or the person has been told what became of it. How
// an editor keeps words doesn't matter, so more than one can be tried by this. every-letter-moments.mjs has what to
// do, and every-letter-order.mjs where the words must stand after it.
//
// It asks four things of a page, each of which can be slow:
//   press(n)      a press in the words of text `n`, which opens it (0 is the first; there are at least two)
//   take(what)    a letter where the caret is, as a browser writes it: first the key, then what is about to be written,
//                 and the letter only if the page prevents neither. Or 'Enter', 'Backspace', 'Delete', 'Escape',
//                 'Undo', 'Redo', or 'Left', which moves the caret over one letter. The caret stands last in the text
//                 after a press, and after an Undo of the paragraph below
//   words()       every word there is now, a string for each text. An open text as it is now, not as it was stored
//   told(letter)  whether the person has been told what became of this letter, or, right after it was typed and went
//                 nowhere, that it did. Never yes for a letter still there: then a true word later doesn't count
// More, if the page has them:
//   at()          where the caret is: { text, from, to }, `text` a number in words(), or null with no text open. With
//                 it, just the letters that were asked away may go, a new one must stand where the caret was, and
//                 every other word where it was
//   mark(from, to)  marks words in the open text
//   paste(words)  pastes over what is marked, as a browser does. Lines may become texts of their own
//   happens       what can come from outside, by name: { 'a save is answered': () => …, … }
//   steps         those of them that are a step of their own, so that nothing is left to Redo
//   again()       the person goes away once all is saved, and opens the page again: every word there is then, or null
//                 if they have been told that not all was saved. Without this, words that wait for ever in a text that
//                 nobody finished look as if they were kept
//
// A page without a browser must lose the caret as one does: an element that is moved or taken out loses it
// without an event, and document.hasFocus() stays true. Else this is green while words are lost. A browser also takes
// the caret from what is hidden, inert or disabled. Most such pages don't, so that has to be tried in a browser.
import { cameWrong, order } from './every-letter-order.mjs';

/** @typedef {{ press: (n: number) => unknown, take: (what: string) => unknown,
 *   words: () => string[] | Promise<string[]>, told: (letter: string) => boolean | Promise<boolean>,
 *   at?: () => At | null | Promise<At | null>, mark?: (from: number, to: number) => unknown,
 *   paste?: (words: string) => unknown, happens?: Record<string, () => unknown>, steps?: string[],
 *   again?: () => Promise<string[] | null> | string[] | null }} Page */
/** `closed`: it is open, but takes no letters. `single`: Enter goes on below and never splits it, as in a title.
 * @typedef {{ text: number, from: number, to: number, closed?: boolean, single?: boolean }} At */
/** What is done: ['press', 1], ['type', 3], ['Enter'], or ['happens', 'a save is answered']. ['full stop'] writes one,
 * so that two texts can end alike. ['last'] and ['not last'] say where in its text the letter just typed stands.
 * ['mark', 2] marks the two before the caret, ['mark', 'all'] the whole text. ['paste', 2] pastes two letters, and
 * ['paste lines', 2] each on a line of its own.
 * @typedef {[string, (string | number)?]} Step */

// Each letter is another, so that one can't stand for the next: the signs of one Chinese block, one after the other.
const FIRST = 0x4e00;
const names = (/** @type {string[]} */ letters) => letters.map((c) => `${c} (number ${c.charCodeAt(0) - FIRST + 1})`);

/** Does the steps, and throws at the first letter that is lost in silence.
 * @param {Page} page @param {Iterable<Step>} steps @returns {Promise<number>} how many letters were typed */
export async function everyLetter(page, steps) {
  /** Among the words, taken back by an Undo, or gone with a word about it.
   * @type {Map<string, 'there' | 'back' | 'gone'>} */ const letters = new Map();
  /** Letters that an Undo brought back. @type {Set<string>} */ const returned = new Set();
  /** What the person had been told while the letter was still there: an old word is no word about its loss.
   * @type {Set<string>} */ const old = new Set();
  /** @type {string[]} */ const done = [];
  /** What the latest Undo took back, while nothing else has been done. @type {string[]} */ let taken = [];
  const moved = order();
  const fail = (/** @type {string} */ what) => { throw new Error(`${what}. What was done: ${done.join(' › ')}`); };
  const all = async () => (await page.words()).join('\n');

  /** After a step: each letter is there, or accounted for. `may`: the letters the person has asked to have taken away,
   * or how many, when the page doesn't say where the caret is.
   * @param {string} step @param {string | number} [may] */
  async function count(step, may = 0) {
    const words = await all(), missing = [];
    for (const [letter, was] of letters) {
      if (words.includes(letter)) {
        if (was !== 'there' && step === 'Undo') returned.add(letter);
        letters.set(letter, 'there');
        if (words.split(letter).length > 2) fail(`${step}: ${names([letter])} is there more than once`);
      }
      else if (was === 'there') missing.push(letter);
    }
    /** @type {string[]} */ const silent = [];
    for (const letter of missing) {
      letters.set(letter, step === 'Undo' ? 'back' : 'gone');
      // Redo takes away only what it took away before: a letter that an Undo had brought back.
      if (step === 'Undo' || (step === 'Redo' && returned.has(letter))) continue;
      if (typeof may === 'string' && may.includes(letter)) continue;
      if (old.has(letter) || !await page.told(letter)) silent.push(letter);
    }
    const free = typeof may === 'number' ? may : 0;
    if (silent.length > free) fail(`${step}: gone, and nobody said so: ${names(silent).join(', ')}`);
    for (const [letter, was] of letters) if (was === 'there' && await page.told(letter)) old.add(letter);
    return missing;
  }

  /** Where the caret is, and the text it is in. */
  const spot = async () => {
    const at = await page.at?.() ?? null;
    return at && { ...at, words: (await page.words())[at.text] };
  };
  const fresh = () => String.fromCharCode(FIRST + letters.size);
  /** New letters, typed or pasted over what is marked. @param {string[]} add @param {string} text as it is put in
   * @param {string} how @param {() => unknown} put */
  async function comes(add, text, how, put) {
    const was = await spot(), before = await page.words();
    await put();
    const words = await all(), now = await spot();
    for (const letter of add) {
      const there = words.includes(letter);
      letters.set(letter, there ? 'there' : 'gone');
      if (!there && !await page.told(letter)) fail(`${names([letter])} was ${how} and went nowhere, in silence`);
    }
    if (was && add.every((letter) => words.includes(letter))) {
      const wrong = cameWrong(before, await page.words(), was, now, text);
      if (wrong) fail(`${names(add).join(', ')} was ${how} ${wrong}`);
    }
    await count(how === 'typed' ? 'a letter' : 'a paste', was ? was.words.slice(was.from, was.to) : 0);
  }

  // Where a key leaves no text open, the person writes on all the same, and must be told. Then they press again.
  let finished = false, pressed = 0;
  for (const [kind, what] of steps) {
    if (kind === 'press') pressed = Number(what);
    else if (finished && !['type', 'paste', 'paste lines', 'Undo', 'Redo', 'Escape', 'happens', 'last', 'not last']
      .includes(kind)) {
      done.push(`press ${pressed} again`);
      await page.press(pressed);
    }
    const before = await page.words(), was = await spot(), marked = was?.words.slice(was.from, was.to) ?? '';
    done.push(kind === 'type' ? `${what} letters` : kind === 'happens' ? `${what}` : `${kind} ${what ?? ''}`.trim());
    if (kind === 'type') {
      if (!(Number(what) > 0)) fail('How many letters?');
      for (let i = 0; i < Number(what); i++) {
        const letter = fresh();
        await comes([letter], letter, 'typed', () => page.take(letter));
      }
    } else if (kind === 'paste' || kind === 'paste lines') {
      if (!page.paste || !(Number(what) > 0)) return fail('This page can’t paste, or how many letters?');
      const add = Array.from({ length: Number(what) }, (_, i) => String.fromCharCode(FIRST + letters.size + i));
      const text = add.join(kind === 'paste' ? '' : '\n');
      await comes(add, text, 'pasted', () => page.paste?.(text));
    } else if (kind === 'mark') {
      if (!page.mark) return fail('This page can’t mark');
      if (was) await page.mark(what === 'all' ? 0 : Math.max(0, was.from - Number(what)),
        what === 'all' ? was.words.length : was.from);
      await count(kind);
    } else if (kind === 'press') { await page.press(Number(what)); await count('press'); }
    else if (kind === 'happens') {
      const happen = page.happens?.[String(what)];
      if (!happen) return fail(`This page has no “${what}”`);
      await happen();
      await count(String(what));
    } else if (kind === 'full stop') { await page.take('.'); await count(kind, marked); }
    else if (kind === 'last' || kind === 'not last') {
      const letter = String.fromCharCode(FIRST + letters.size - 1);
      const last = (await page.words()).some((text) => text.endsWith(letter));
      if (last !== (kind === 'last')) fail(`${names([letter])} is ${last ? '' : 'not '}last in its text`);
    }
    else { await page.take(kind); }
    if (kind === 'Undo') taken = await count(kind);
    if (kind === 'Redo') {
      const lost = taken.filter((letter) => letters.get(letter) !== 'there');
      await count(kind);
      const still = lost.filter((letter) => letters.get(letter) !== 'there');
      if (still.length) fail(`Redo did not bring back what Undo took: ${names(still).join(', ')}`);
    }
    if (kind === 'Backspace' || kind === 'Delete') {
      // It takes what is marked, or the letter beside the caret, or else an empty text or a break.
      const beside = was && (kind === 'Delete' ? was.words.slice(was.to, was.to + 1)
        : was.words.slice(Math.max(0, was.from - 1), was.from));
      await count(kind, was ? marked || String(beside) : Number((await page.words()).length === before.length));
    } else if (kind === 'Enter') await count(kind, marked);
    else if (kind === 'Left' || kind === 'Escape') await count(kind);
    const own = !/last$/.test(kind) && (kind !== 'happens' || page.steps?.includes(String(what)));
    const now = await spot(), wrong = page.at && moved(own ? kind : 'nothing', before, await page.words(), was, now);
    if (wrong) fail(`${kind === 'happens' ? what : kind}: ${wrong}`);
    if (own && kind !== 'Undo') taken = [];
    finished = !now && (finished || (!!was && /^(Enter|Undo|Redo|Backspace|Delete)$/.test(kind)));
  }
  if (page.again) {
    await page.take('Escape');
    done.push('Escape');
    await count('Escape');
    const before = await page.words(), after = await page.again(), words = after?.join('\n');
    const kept = [...letters.keys()].filter((letter) => letters.get(letter) === 'there');
    if (!after || words === undefined) return letters.size;
    const lost = kept.filter((letter) => !words.includes(letter));
    if (lost.length) fail(`The page is opened again without ${names(lost).join(', ')}, and nobody said so`);
    const twice = kept.filter((letter) => words.split(letter).length > 2);
    if (twice.length) fail(`The page is opened again with ${names(twice).join(', ')} in it more than once`);
    if (moved('nothing', before, after, null, null)) fail('The page is opened again with its words in other places');
  }
  return letters.size;
}
