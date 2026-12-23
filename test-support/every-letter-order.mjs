// Where each word stands before and after a step, for every-letter.mjs. For any editor; it imports nothing. A step gets
// all the texts as they were, all as they are, and where the caret was and is. What is wrong comes back in words.

/** @typedef {import('./every-letter.mjs').At} At */
/** @typedef {At & { words: string }} Was the caret, and the text it was in */

const plain = (/** @type {string} */ text) => text.replace(/\s+/g, ' ').trim();
/** The texts that have words. Blanks at the ends don't count, nor whether a break is a line or a space. */
const kept = (/** @type {string[]} */ texts) => texts.map(plain).filter(Boolean);
const equal = (/** @type {string[]} */ a, /** @type {string[]} */ b) =>
  a.length === b.length && a.every((text, i) => text === b[i]);
/** The same words in the same order, text by text. @param {string[]} a @param {string[]} b */
const alike = (a, b) => equal(kept(a), kept(b));
/** And none has gone into a text that was empty. A new, empty one can have come or gone, and then that can't be told.
 * @param {string[]} a @param {string[]} b */
const inPlace = (a, b) => a.length === b.length ? equal(a.map(plain), b.map(plain)) : alike(a, b);
const blank = (/** @type {Was | null} */ was) => !!was && !plain(was.words);

/** Nothing was asked of the words: each text is as it was. One that was emptied can also have its old words back.
 * @param {string[]} before @param {string[]} after @param {Was | null} was */
function asBefore(before, after, was) {
  if (inPlace(before, after)) return true;
  if (!was || !blank(was)) return false;
  if (before.length === after.length) return inPlace(before.with(was.text, after[was.text]), after);
  const full = kept(after);
  return alike(before, full.toSpliced(kept(before.slice(0, was.text)).length, 1));
}

/** Lines come where the caret was: in the text, or as texts of their own.
 * @param {string[]} before @param {string[]} after @param {Was} was @param {string} lines */
function pasted(before, after, { text, from, to, words }, lines) {
  const whole = words.slice(0, from) + lines + words.slice(to);
  return inPlace(before.with(text, whole), after) || inPlace(before.toSpliced(text, 1, ...whole.split('\n')), after);
}

/** What was marked is gone, or else the letter beside the caret, or a break between two texts. Nothing else moved.
 * @param {string[]} before @param {string[]} after @param {Was} was @param {'Backspace' | 'Delete'} key */
function takenAway(before, after, { text, from, to, words }, key) {
  const back = key === 'Backspace';
  const [a, b] = from !== to ? [from, to] : back ? [Math.max(0, from - 1), from] : [from, from + 1];
  if (inPlace(before.with(text, words.slice(0, a) + words.slice(b)), after)) return true;
  if (from !== to || from !== (back ? 0 : words.length)) return false;
  const above = back ? text - 1 : text;
  return above >= 0 && inPlace(before.toSpliced(above, 2, before.slice(above, above + 2).join('')), after);
}

/** What is wrong after Enter, or ''. The two halves follow each other, as two texts or two lines, and whoever writes
 * on does so between them: first in the text below, or on the new line. A single one stays whole.
 * A text without words can stay as it is, or go, and then the caret is in the one above.
 * @param {string[]} before @param {string[]} after @param {Was} was @param {At | null} now */
function enterWrong(before, after, was, now) {
  const { text, from, to, words } = was, halves = [words.slice(0, from), words.slice(to)];
  if (was.single ? !asBefore(before, after, was) : !inPlace(before.toSpliced(text, 1, ...halves), after)
    && !inPlace(before.with(text, halves.join('\n')), after)) {
    return 'the words are not where they were';
  }
  if (!now) return '';
  if (now.closed) return 'a text is open that nobody can write in';
  const line = now.text === text && (blank(was) || (now.from === from + 1 && after[text] === halves.join('\n')));
  const below = now.text === text + 1 && now.from === 0;
  const gone = blank(was) && now.text === text - 1 && after.length < before.length;
  return line || below || gone ? '' : 'another text is open, or the caret is in the wrong place';
}

/** After letters that were typed, or pasted: they stand where the caret was, and it is right after them.
 * @param {string[]} before @param {string[]} after @param {Was} was @param {Was | null} now @param {string} add */
export function cameWrong(before, after, was, now, add) {
  const { text, from, to, words } = was, lines = add.includes('\n'), whole = words.slice(0, from) + add;
  const stands = lines ? pasted(before, after, was, add)
    : before.with(text, whole + words.slice(to)).every((at, i) => at === after[i]);
  if (!stands) return 'in the wrong place, or other words moved';
  const last = lines ? add.slice(add.lastIndexOf('\n') + 1) : whole;
  return now && now.from === now.to && (lines || now.text === text) && now.words.slice(0, now.from).endsWith(last) ? ''
    : 'and the caret is not right after it';
}

/** Follows the steps back and forth: Redo puts the words where they were before Undo. A step of `nothing` is one the
 * author hasn't done. What is typed or pasted is for cameWrong. */
export function order() {
  /** All the texts before each Undo, while nothing else has been done. Null: something new is written, so there is
   * nothing to Redo. @type {string[][] | null} */ let undone = [];
  /** @param {string} kind @param {string[]} before @param {string[]} after @param {Was | null} was
   * @param {At | null} now */
  return (kind, before, after, was, now) => {
    if (kind === 'Undo') {
      // A text that was emptied gets its old words back, and that is no step.
      if (blank(was)) undone = [];
      else if (!alike(before, after)) (undone ??= []).push(before);
      return '';
    }
    if (kind === 'Redo') {
      const want = alike(before, after) ? after : undone ? undone.pop() ?? after : before;
      return alike(want, after) ? '' : 'the words are not where they were before Undo';
    }
    if (/^(type|paste|full stop|space)/.test(kind)) {
      if (!alike(before, after)) undone = null;
      return '';
    }
    // What is taken away again can leave the text as it was, and then Redo is still there.
    if (undone || /^(Backspace|Delete|happens)$/.test(kind)) undone = kind === 'nothing' ? undone : [];
    if (was && kind === 'Enter') return enterWrong(before, after, was, now);
    const well = was && (kind === 'Backspace' || kind === 'Delete') ? takenAway(before, after, was, kind)
      : asBefore(before, after, was);
    return well ? '' : 'the words are not where they were';
  };
}
