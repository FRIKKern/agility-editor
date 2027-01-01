import { alike } from './changed-words.js';

/** The words as saved, up to the caret at `at` when given. A heading takes one line. Between words, ordinary
 * blanks become one space unless the author mixed spaces with no-break spaces, even just beyond the caret.
 * @param {string} value @param {boolean} multiline @param {number} [at] */
export function cleanText(value, multiline, at = value.length) {
  const left = value.trimStart(), text = left.trimEnd(), end = at - (value.length - left.length);
  if (end <= 0) return '';
  if (multiline) return text.slice(0, end);
  let line = '', from = 0;
  for (const { 0: blanks, index } of text.matchAll(/\s+/g)) {
    if (index >= end) break;
    line += text.slice(from, index);
    line += /[\u00a0\u202f]/.test(blanks)
      ? blanks.slice(0, end - index).replace(/[^\S \u00a0\u202f]+/g, ' ') : ' ';
    from = index + blanks.length;
  }
  return line + text.slice(from, end);
}

/** The lines of a heading that was refused with others written below it. `value`: the text. `soft`: where in it a line
 * break is one inside a paragraph (Shift+Enter), and no new one. `under`: the lines below, as they were last. `on`:
 * whether they stand there. Without a line left below, a line break that is pasted in the heading is a space again,
 * unless it brings those lines back (the browser's own Undo, or cut and paste).
 * @typedef {{ value: string, soft: number[], under: string, on: boolean }} Lines */

/** With words of one line only, the line break before it tells it from a part of the heading. @param {string} value */
function underIn(value) {
  const below = value.slice(value.indexOf('\n')), words = below.trim();
  return words.includes('\n') ? words : words && below;
}

/** As it is refused. `pieces`: the paragraphs from its start, each with a line break after it, and `cuts`: the places
 * of the line breaks that Enter made since.
 * @param {string} value @param {string[]} pieces @param {number[]} [cuts] @returns {Lines} */
export function linesOf(value, pieces, cuts = []) {
  const ends = new Set(cuts);
  let at = -1;
  for (const { length } of pieces) ends.add(at += length + 1);
  const soft = [...value.matchAll(/\n/g)].map(({ index }) => index).filter((index) => !ends.has(index));
  return { value, soft, under: underIn(value), on: true };
}

/** After a change in it. @param {Lines | undefined} was
 * @param {{ value: string, selectionEnd?: number }} box as it is now @returns {Lines | undefined} */
export function linesNow(was, { value, selectionEnd: caret = value.length }) {
  if (!was) return undefined;
  const more = value.length - was.value.length, { head, tail } = alike(was.value, value, caret - more);
  const soft = was.soft.flatMap((at) => at < head ? at : at < was.value.length - tail ? [] : at + more);
  const on = value.includes('\n') && (was.on || (!!was.under && value.includes(was.under)));
  return { value, soft, under: (on && underIn(value)) || was.under, on };
}

/** Whether the browser is to put in the line break of an Enter: below a refused heading, with words after the caret.
 * Then that line is two, the caret is first in the second one, and the browser's own Undo takes it back. With words
 * chosen it would take them away, so then Enter sends the text, as it does last in it and in the heading.
 * @param {Lines | undefined} lines @param {HTMLTextAreaElement} box */
export function splitsLine(lines, { value, selectionStart: at, selectionEnd }) {
  return !!lines?.on && at === selectionEnd && !!value.slice(at).trim()
    && value.slice(0, at).trimStart().includes('\n');
}

/** Which text a key joins with this one: Backspace before its first letter the one above, and Delete after its last the
 * one below. Held down it would run on through the page, so a repeat joins nothing.
 * @param {KeyboardEvent} ev @param {Lines | undefined} lines @param {HTMLTextAreaElement} box
 * @returns {'above' | 'below' | ''} */
export function joinsWith(ev, lines, { value, selectionStart: at, selectionEnd }) {
  if (at !== selectionEnd || ev.repeat || ev.altKey || ev.ctrlKey || ev.metaKey || ev.shiftKey || lines?.on) return '';
  return ev.key === 'Backspace' && !at ? 'above' : ev.key === 'Delete' && at === value.length ? 'below' : '';
}

/** Where Enter splits a text of several lines: 0 when it goes on below, and -1 when the browser puts in a line break.
 * @param {KeyboardEvent} ev @param {{ paragraph?: boolean, empty?: string }} edit @param {HTMLTextAreaElement} box */
export function splitPlace(ev, { paragraph, empty }, { value, selectionStart: at, selectionEnd }) {
  if (!paragraph || ev.shiftKey || at !== selectionEnd) return -1;
  if (at === value.length || (empty === 'commit' && !value.trim())) return 0;
  return value.slice(0, at).trim() && value.slice(at).trim() ? at : -1;
}

/** The paragraphs a text box holds: one, but for a heading that was refused with lines written below it (`lines`). Then
 * each is sent as it stands, and on Enter (`advance`) writing goes on in a new one below the last. The first line that
 * has words is the heading, which can't be sent without any. So it is for the article's title and a caption, though
 * they can.
 * @param {string} value @param {Lines | undefined} lines @param {boolean} advance */
export function paragraphsIn(value, lines, advance) {
  /** @type {string[]} */ const all = [];
  let from = 0;
  for (const { index } of lines?.on ? value.matchAll(/\n/g) : []) {
    if (all.length ? lines?.soft.includes(index) : !value.slice(0, index).trim()) continue;
    all.push(value.slice(from, index));
    from = index + 1;
  }
  if (!all.length) return [value];
  const last = value.slice(from);
  return advance && last.trim() ? [...all, last, ''] : [...all, last];
}
