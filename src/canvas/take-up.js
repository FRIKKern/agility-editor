// What was written while an app was asked (late-letters.js) goes on in the text that opens after the yes. The author
// can write in the line that was sent too, when others stand below it. If somebody else changed that line as the yes
// came, what was put in it goes below it, first in the last line.
import { alike } from './changed-words.js';
import { linesOf, paragraphsIn } from './clean-text.js';

/** The line that was sent, letter by letter. `all`: each letter it has had, first those that were sent, then the
 * author's as they came. `now`: which of them stand in it. `stood`: which would, if only the last line of all could be
 * written in. @typedef {{ all: string, now: number[], stood: number[] }} SentLine */

/** @param {string} was @returns {SentLine} */
export function sentLine(was) {
  const now = Array.from({ length: was.length }, (_, id) => id);
  return { all: was, now, stood: now };
}

/** What stood from `from` to `to` in the box becomes what stands there in `value`, so many letters `more`. Right after
 * the line that was sent is in it. @param {SentLine} line @param {string} value
 * @param {{ base: number, limit: number, cuts: number[], chosen: number[] }} box where that line begins, and the last
 *   of all, where Enter split it, and what was marked
 * @param {number} from @param {number} to @param {number} more */
export function writeIn(line, value, { base, limit, cuts, chosen }, from, to, more) {
  const end = base + line.now.length;
  if (to > end) return;
  // All that was marked in it is written over, also where the first new letter is the same as the old one.
  if (chosen[0] <= from && to <= chosen[1]) {
    from = Math.max(chosen[0], base, ...cuts.filter((at) => at < from).map((at) => at + 1));
    to = Math.min(chosen[1], end, ...cuts.filter((at) => at >= to));
  }
  const letters = value.slice(from, to + more);
  const { all, now, stood } = line, ids = Array.from({ length: letters.length }, (_, i) => all.length + i);
  const put = (/** @type {number[]} */ old, /** @type {number} */ on) =>
    [...old.slice(0, from - base + on), ...ids, ...old.slice(to - base + on)];
  line.all += letters;
  line.now = put(now, 0);
  // From there on the two are the same.
  if (from >= limit) line.stood = put(stood, stood.length - now.length);
}

/** As it would be if only the last line of all could be written in: what was put in the line that was sent since others
 * stood below it is first in the last one, and what was taken out of it is back. `ids`: that line, with the last one in
 * it if the author split it and has nothing below it. `held`: something the author did there isn't done: to words, or
 * only an Enter.
 * @param {import('./late-letters.js').Late} late */
function putBelow({ text, from, to, cuts, sent }) {
  if (!sent) return { text, from, to, cuts, ids: null, held: undefined };
  const { all, now, stood } = sent, { length } = now, there = new Set(stood), here = new Set(now);
  /** @type {number[][]} */ const runs = [];
  for (const [i, id] of now.entries()) {
    if (there.has(id)) continue;
    if (runs.length && i && !there.has(now[i - 1])) runs[runs.length - 1].push(id);
    else runs.push([id]);
  }
  // What was put in later stands in front. A line break with nothing before it is none.
  runs.sort((a, b) => b[0] - a[0]);
  /** @type {boolean | undefined} */ let held = stood.some((id) => !here.has(id)) || undefined;
  for (const run of runs) while (all[run[0]] === '\n') { run.shift(); held ??= false; }
  const put = runs.flat(), more = stood.length - length;
  const breaks = cuts.map((at) => at < length ? stood.indexOf(now[at]) : at + more).filter((at) => at >= 0);
  const start = Math.max(-1, ...breaks) + 1;
  const place = (/** @type {number} */ at) => {
    const among = at > length ? -1 : put.indexOf(now[at - 1]);
    if (among >= 0) return start + among + 1;
    const old = at > length ? at + more : stood.indexOf(now[at - 1]) + 1;
    return old >= start ? old + put.length : at > length ? old : start;
  };
  const letters = (/** @type {number[]} */ ids) => ids.map((id) => all[id]).join('');
  const rest = letters(stood) + text.slice(length);
  return { text: rest.slice(0, start) + letters(put) + rest.slice(start), from: place(from), to: place(to),
    cuts: [...breaks, ...cuts.filter((at) => put.includes(now[at])).map((at) => start + put.indexOf(now[at]))],
    ids: cuts.some((at) => at >= length) ? stood : [...stood.slice(0, start), ...put, ...stood.slice(start)], held };
}

/** Puts what was written late in the text that opened for it, and says how it was to go on.
 * @param {HTMLTextAreaElement} box @param {import('./late-letters.js').Late} late
 * @param {boolean} same whether the text opened on the words it had as the step was sent. Else only the letters go in,
 *   where the caret is or in place of what is marked
 * @returns its paragraphs, the last without words when none are written in it yet, and the place of the caret in
 *   that one. `lines`: all stays open, as the caret is over it or the first is empty. `held`: as in `putBelow` */
export function takeUp(box, late, same) {
  let { text, from, to, cuts } = late, held;
  if (same) box.value = text;
  else {
    const { was } = late, put = putBelow(late), start = box.selectionStart;
    const end = put.ids?.length ?? text.length;
    let { head, tail } = alike(was, put.text.slice(0, end));
    // What stands below the line is no part of it, whatever it is like.
    if (end < put.text.length) tail = 0;
    else if (cuts.length && put.ids) tail = Math.min(tail, end - 1 - put.ids.findLastIndex((id) => id >= was.length));
    const letters = put.text.slice(head, put.text.length - tail);
    const inside = (/** @type {number} */ at) => start + Math.min(Math.max(at - head, 0), letters.length);
    box.setRangeText(letters, start, box.selectionEnd, 'end');
    held = put.held;
    [from, to, ...cuts] = [put.from, put.to, ...put.cuts].map(inside);
  }
  box.setSelectionRange(from, to);
  const { Event } = /** @type {Window & typeof globalThis} */ (box.ownerDocument.defaultView);
  box.dispatchEvent(new Event('input', { bubbles: true }));
  const lines = { ...linesOf(box.value, [], cuts), first: true }, pieces = paragraphsIn(box.value, lines, false);
  const caret = from - 1 - Math.max(-1, ...cuts);
  return { pieces, caret, held, lines: caret < 0 || cuts.length >= pieces.length ? lines : undefined };
}
