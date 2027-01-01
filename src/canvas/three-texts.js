// Two people have changed the same plain paragraph, each without having seen the other. What it was before tells what
// each of them did. Changes that don't touch are both done. Changes that touch are a clash: nobody can know what was
// meant, so nothing is guessed, and both versions come back whole. It knows letters only, so a paragraph with bold,
// italics or links is not for it.
//
// Adapted from BarkOS (https://github.com/FRIKKern/barkos, Apache-2.0), src/apps/document/writing/merge.js at d33a9fab.
// Changed: it counts in whole signs, a word that stands twice is never taken twice, both screens get the same text also
// when both put the same sentence in, and a clash returns the texts.
import { startAt } from '../ops/paragraph-edit.js';
import { alike } from './changed-words.js';

/** From word `a` up to word `b` of what both began from, `put` stands instead.
 * @typedef {{ a: number, b: number, put: string }} Change */
/** @typedef {{ clash: false, text: string } | { clash: true, base: string, mine: string, theirs: string }} Joined */

/** THE RULE for the same words put in by both, in two different places: both stand, so the text has them twice. One too
 * many is seen and can be deleted, and one that is missing may never be noticed. To have them once, where they stand
 * first, return `[first]`. To ask, return null, which is a clash.
 * @param {Change} first @param {Change} second @returns {Change[] | null} those that stand */
const inTwoPlaces = (first, second) => [first, second];
/** It is for three words or more: “Yes.” can well be written in two places. @param {string} text */
const isLong = (text) => text.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length > 2;

/** Above this many pairs, all from the first change to the last is one. That is never wrong, only coarser. */
const MOST = 1e6;
/** And with more pairs of sentences than this, it goes by words alone. */ const MANY = 900;
const WORDS = new Intl.Segmenter('und', { granularity: 'word' });
const ENDS = /^[.!?…。！？\r\n]/, CLOSES = /^["”’»)」]/;

/** The words of a text, and each mark and space between them. None ends inside a sign. @param {string} text */
function wordsOf(text) {
  /** @type {string[]} */ const words = [];
  for (const { segment, index } of WORDS.segment(text)) {
    if (startAt(text, index) === index) words.push(segment); else words[words.length - 1] += segment;
  }
  return words;
}

/** Sentences, each with the space before it. A line is one too. @param {string[]} words */
function sentencesOf(words) {
  const all = [[]];
  let ended = false;
  for (const word of words) {
    const ends = ENDS.test(word);
    if (ended && !ends && !CLOSES.test(word)) {
      all.push([]);
      ended = false;
    }
    all[all.length - 1].push(word);
    ended ||= ends;
  }
  return all;
}

const length = (/** @type {string[]} */ words) => words.join('').length;

/** A word says more about what is the same than the space beside it. */
const weight = (/** @type {string} */ word) => (/[\p{L}\p{N}]/u.test(word) ? 1 + word.length : 1);

/** Where they differ: from `a` to `b` in `was`, and from `c` to `d` in `now`. What is left weighs as much as it can,
 * and each word of it is the first it can be. `places` (changed-words.js) won't do: there a space counts as a word.
 * @param {string[]} was @param {string[]} now @returns {number[][]} */
function differ(was, now) {
  const { head, tail } = alike(was, now), wide = now.length - head + 1;
  if ((was.length - head) * wide > MOST) return [[head, was.length - tail, head, now.length - tail]];
  const most = new Uint32Array((was.length - head + 1) * wide); // how much can be left from here on
  const at = (/** @type {number} */ i, /** @type {number} */ j) => (i - head) * wide + j - head;
  for (let i = was.length - 1; i >= head; i--) for (let j = now.length - 1; j >= head; j--) {
    most[at(i, j)] = was[i] === now[j] ? most[at(i + 1, j + 1)] + weight(was[i])
      : Math.max(most[at(i + 1, j)], most[at(i, j + 1)]);
  }
  /** @type {number[][]} */ const found = [];
  /** @type {number[] | null} */ let open = null;
  for (let i = head, j = head; i < was.length || j < now.length;) {
    if (i < was.length && j < now.length && was[i] === now[j]) {
      [i, j, open] = [i + 1, j + 1, null];
      continue;
    }
    if (!open) found.push(open = [i, i, j, j]);
    if (j === now.length || (i < was.length && most[at(i + 1, j)] >= most[at(i, j + 1)])) open[1] = ++i;
    else open[3] = ++j;
  }
  return found;
}

/** How much of the shorter one stands in the other. With less than half it is another sentence, and of two that are as
 * like the longer counts. @param {string[]} one @param {string[]} other */
function likeness(one, other) {
  const kept = differ(one, other).reduce((left, [a, b]) => left - length(one.slice(a, b)), length(one));
  const part = kept / Math.min(length(one), length(other));
  return part < 0.5 ? 0 : part + kept / 1e5;
}

/** So many of these sentences against so many of those: one can have become two, or two one, or come, or gone. */
const WAYS = [[1, 1], [1, 2], [2, 1], [0, 1], [1, 0]];

/** Where sentences differ, each is compared with the one it is most like, word by word. People use the same few words
 * over again, and then one sentence can look like another.
 * @param {string[][]} old @param {string[][]} mine @returns {number[][]} in words, and apart */
function inPairs(old, mine) {
  const byWords = differ(old.flat(), mine.flat()), pairs = old.length * mine.length;
  const isOne = byWords.length === 1 && byWords[0].some((at, i) => i % 2 && at === byWords[0][i - 1]);
  if (isOne || pairs < 2 || pairs > MANY) return byWords; // `isOne`: only put in, or only taken out
  /** The most likeness there can be from here on, and the first step of the way to it. */
  const best = Array.from({ length: old.length + 1 }, () =>
    Array.from({ length: mine.length + 1 }, () => ({ like: -1, takes: [0, 0] })));
  best[old.length][mine.length].like = 0;
  for (let i = old.length; i >= 0; i--) for (let j = mine.length; j >= 0; j--) for (const [n, m] of WAYS) {
    if (i + n > old.length || j + m > mine.length) continue;
    const like = n && m ? likeness(old.slice(i, i + n).flat(), mine.slice(j, j + m).flat()) : 0;
    const all = like + best[i + n][j + m].like;
    if ((like || !(n && m)) && all > best[i][j].like) best[i][j] = { like: all, takes: [n, m] };
  }
  /** @type {number[][]} */ const found = [];
  for (let i = 0, j = 0, at = 0, to = 0; i < old.length || j < mine.length;) {
    const [n, m] = best[i][j].takes, was = old.slice(i, i + n).flat(), now = mine.slice(j, j + m).flat();
    for (const [a, b, c, d] of differ(was, now)) {
      const last = found[found.length - 1];
      if (last && last[1] === at + a && last[3] === to + c) [last[1], last[3]] = [at + b, to + d];
      else found.push([at + a, at + b, to + c, to + d]);
    }
    [i, j, at, to] = [i + n, j + m, at + was.length, to + now.length];
  }
  return found;
}

/** What one person did. Sentences that are the same are the same, however much the others look like them. Two changes
 * with only spaces and marks between them are one: a word was split, or two were written anew.
 * @param {string[]} was @param {string[]} now @returns {Change[]} in order, and apart */
function changes(was, now) {
  const old = sentencesOf(was), mine = sentencesOf(now);
  const line = (/** @type {string[][]} */ all) => all.map((words) => words.join(''));
  const found = differ(line(old), line(mine)).flatMap(([a, b, c, d]) => {
    const at = old.slice(0, a).flat().length, to = mine.slice(0, c).flat().length;
    return inPairs(old.slice(a, b), mine.slice(c, d)).map((each) => each.map((n, i) => n + (i < 2 ? at : to)));
  });
  /** @type {number[][]} */ const all = [];
  for (const each of found) {
    const last = all[all.length - 1];
    if (last && /^[\s\p{P}]*$/u.test(now.slice(last[3], each[2]).join(''))) [last[1], last[3]] = [each[1], each[3]];
    else all.push(each);
  }
  return all.map(([a, b, c, d]) => ({ a, b, put: now.slice(c, d).join('') }));
}

/** Where a word stands twice and one is gone, nobody can tell which. Each word that is left is the first it can be.
 * These are the places up to the last it can be. @param {string[]} was @param {Change[]} done @returns {Change[]} */
function unsure(was, done) {
  /** @type {Change[]} */ const found = [];
  for (let at = was.length - 1, next = was.length; at >= 0; at--) {
    if (!was[at].trim() || done.some(({ a, b }) => a <= at && at < b)) continue;
    next = was.lastIndexOf(was[at], next - 1);
    if (next > at) found.push({ a: at, b: next + 1, put: '' });
  }
  return found;
}

/** What both did in the same way, in the same place, is done once. @param {Change} one @param {Change} other */
const same = (one, other) => one.a === other.a && one.b === other.b && one.put === other.put;
const touch = (/** @type {Change} */ one, /** @type {Change} */ other) => one.a <= other.b && other.a <= one.b;
/** Whether both took some of the same words. @param {Change} one @param {Change} other */
const overlap = (one, other) => Math.max(one.a, other.a) < Math.min(one.b, other.b);

/** Two people's changes to one plain paragraph, put together. Both screens get the same text, whoever is `mine`.
 * @param {string} base what both began from @param {string} mine @param {string} theirs
 * @returns {Joined} on a clash the three texts as they came, for the caller to ask with */
export function threeTexts(base, mine, theirs) {
  const clash = /** @type {const} */ ({ clash: true, base, mine, theirs }), was = wordsOf(base);
  const [own, other] = [mine, theirs].map((text) => changes(was, wordsOf(text)));
  const meet = (/** @type {Change[]} */ all, /** @type {Change[]} */ rest, how = same) =>
    all.filter((one) => rest.some((each) => how(one, each)));
  const agreed = meet(own, other), ours = own.filter((one) => !agreed.includes(one));
  const news = other.filter((one) => !meet([one], own).length);
  if (meet(ours, news, touch).length || meet(ours, unsure(was, other), overlap).length
    || meet(news, unsure(was, own), overlap).length) return clash;
  const all = new Set([...own, ...news]);
  for (const one of ours) for (const each of news) {
    if (one.a < one.b || each.a < each.b || one.put.trim() !== each.put.trim() || !isLong(one.put)) continue;
    const pair = one.a < each.a ? [one, each] : [each, one], stand = inTwoPlaces(pair[0], pair[1]);
    if (!stand) return clash;
    for (const change of pair) if (!stand.includes(change)) all.delete(change);
  }
  let text = '', at = 0;
  for (const { a, b, put } of [...all].sort((one, each) => one.a - each.a)) {
    text += was.slice(at, a).join('') + put;
    at = b;
  }
  return { clash: false, text: text + was.slice(at).join('') };
}
