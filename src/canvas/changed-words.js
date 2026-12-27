// What is changed between two versions of the same words.
import { endAt, startAt } from '../ops/paragraph-edit.js';

/** What `was` and `now` have alike before and after what is changed between them. @param {string | string[]} was
 * @param {string | string[]} now @param {number} [at] the caret in `was`. In "a b c" that becomes "a c" either space
 *   can have gone, and then the caret tells: it stood right after the change. */
export function alike(was, now, at = -1) {
  const place = at + now.length - was.length, from = Math.min(at, place);
  if (from >= 0 && was.slice(0, from) === now.slice(0, from) && was.slice(at) === now.slice(place)) {
    return { head: from, tail: was.length - at };
  }
  const most = Math.min(was.length, now.length);
  let head = 0, tail = 0;
  while (head < most && was[head] === now[head]) head++;
  while (tail < most - head && was[was.length - 1 - tail] === now[now.length - 1 - tail]) tail++;
  return { head, tail };
}

/** Places with fewer words than this between them are named in whole words, if words went too. */ const NEAR = 3;
/** So many new words in places near each other are a sentence written anew, named in one run. */ const ANEW = 4;
/** Above this many word pairs the canvas names the text from the first change to the last. */ const MOST = 1e6;
const CHARACTERS = new Intl.Segmenter('und', { granularity: 'grapheme' });
const charactersIn = (/** @type {string} */ text) => [...CHARACTERS.segment(text)].map(({ segment }) => segment);
const oneLine = (/** @type {string} */ text) => text.replace(/\s+/g, ' ').trim();
/** These are written without spaces between the words, so there the browser tells what a word is. */
const UNSPACED = /[\p{sc=Han}\p{sc=Hira}\p{sc=Kana}\p{sc=Thai}\p{sc=Laoo}\p{sc=Khmr}\p{sc=Mymr}]/u;
const PARTS = new Intl.Segmenter('und', { granularity: 'word' });

/** The words of a text, and what stands from word `a` up to word `b`, on one line. @param {string} text */
function wordsIn(text) {
  const line = oneLine(text), found = [...line.matchAll(/\S+/g)].flatMap(({ 0: word, index }) =>
    (UNSPACED.test(word) ? [...PARTS.segment(word)] : [{ segment: word, index: 0 }])
      .map((part) => ({ word: part.segment, at: index + part.index })));
  return { words: found.map(({ word }) => word), from: (/** @type {number} */ a, /** @type {number} */ b) =>
    a < b ? line.slice(found[a].at, found[b - 1].at + found[b - 1].word.length) : '' };
}

/** What was put in one place in `was`; null when some of `was` went. All of `now` when it can have been put in another
 * place too, as one of two equal letters. @param {string} was @param {string} now */
function putIn(was, now) {
  const a = charactersIn(was), b = charactersIn(now), { head, tail } = alike(a, b), end = b.length - tail;
  if (head + tail < a.length) return null;
  return head && b[head - 1] === b[end - 1] ? now : b.slice(head, end).join('').trim();
}

/** At a mismatch inside the middle, which word to skip. The canvas already stops at MOST.
 * @param {string[]} was @param {string[]} now @param {number} head @param {number} m @param {number} n */
function skipOldIn(was, now, head, m, n) {
  const width = n - head, cells = (m - head) * width;
  if (cells > 4e6) {
    // Cancel above eight million bytes: take the earliest remaining copy of each word, in order.
    // A word with no copy costs no old words, so the next match can still be found.
    const last = new Map();
    for (let i = head; i < m; i++) last.set(was[i], i);
    return (i, j) => (last.get(now[j]) ?? -1) >= i;
  }
  // The shared tail adds the same length to every choice inside the table.
  const most = new Uint16Array(cells), at = (i, j) => (i - head) * width + j - head;
  const read = (i, j) => i < m && j < n ? most[at(i, j)] : 0;
  for (let i = m - 1; i >= head; i--) for (let j = n - 1; j >= head; j--) {
    most[at(i, j)] = was[i] === now[j] ? read(i + 1, j + 1) + 1 : Math.max(read(i + 1, j), read(i, j + 1));
  }
  return (i, j) => read(i + 1, j) >= read(i, j + 1);
}

/** Where the words are others: from `a` to `b` in `was`, and from `c` to `d` in `now`.
 * @param {string[]} was @param {string[]} now @returns {[a: number, b: number, c: number, d: number][]} */
export function places(was, now) {
  const { head, tail } = alike(was, now), m = was.length - tail, n = now.length - tail;
  const skipOld = skipOldIn(was, now, head, m, n);
  // At either edge the shorter rest fits in the longer. Match its earliest copies, even before the shared tail.
  const same = [[head - 1, head - 1]];
  let end = [was.length, now.length];
  for (let i = head, j = head; i < was.length && j < now.length;) {
    if (i >= m && i - m === j - n) { end = [i, j]; break; }
    if (was[i] === now[j]) same.push([i++, j++]);
    else if (i < m && j < n ? skipOld(i, j) : was.length - i > now.length - j) i++;
    else j++;
  }
  return [...same.slice(1), end]
    .map(([b, d], at) => /** @type {[number, number, number, number]} */ ([same[at][0] + 1, b, same[at][1] + 1, d]))
    .filter(([a, b, c, d]) => a < b || c < d);
}

/** What stands in `now` and not in `was`, on one line, in whole characters: half an emoji is none. '' when words only
 * went. Of a word that is partly another, all of it, and so of words next to each other that each got letters: “hello,
 * world!” and not “, … !”. Changes in several places have “ … ” between them. It never names too little: what it leaves
 * out stands in `was`, in the same order. @param {string} was @param {string} now
 * @param {number} [caret] in `now`, which tells which of two equal letters is new */
export function added(was, now, caret = -1) {
  const { head, tail } = alike(now, was, caret);
  if (head + tail >= now.length) return '';
  const all = oneLine(now.slice(startAt(now, head), endAt(now, now.length - tail)));
  const old = wordsIn(was), mine = wordsIn(now);
  // They stand right before the caret, and nothing else is changed.
  const onePlace = head + tail >= was.length && tail === now.length - caret;
  if (onePlace || old.words.length * mine.words.length > MOST) return all;
  const found = places(old.words, mine.words).map(([a, b, c, d]) => (
    { c, d, put: putIn(old.from(a, b), mine.from(c, d)) }));
  const onlyPut = found.every(({ put }) => put !== null);
  const isNear = (/** @type {number} */ i) => !onlyPut && i > 0 && found[i].c - found[i - 1].d < NEAR;
  let fresh = 0, anew = false;
  for (const [i, { c, d }] of found.entries()) {
    fresh = d - c + (isNear(i) ? fresh : 0);
    if (isNear(i) && fresh >= ANEW) anew = true;
  }
  const apart = !anew && found.some(({ c, d }) => c < d);
  /** @type {typeof found} */ const told = [];
  for (const [i, each] of found.entries()) {
    const last = told[told.length - 1], near = isNear(i);
    // The words between them are in the text, whoever wrote them last, so they aren't lost.
    if (near && apart) last.put = each.put = null;
    // A sentence is read back whole. And when words only went, something has to be named: what stands between.
    if (near && !apart) Object.assign(last, { d: each.d, put: null });
    else told.push(each);
  }
  return told.map(({ c, d, put }) => put ?? mine.from(c, d)).filter(Boolean).join(' … ')
    || (found.length ? all : '');
}
