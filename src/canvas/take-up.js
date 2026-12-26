// What was written while an app was asked (late-letters.js) goes on in the text that opens after the yes.
import { alike } from './changed-words.js';
import { linesOf, paragraphsIn } from './clean-text.js';

/** Puts what was written late in the text that opened for it, and says how it was to go on.
 * @param {HTMLTextAreaElement} box @param {import('./late-letters.js').Late} late
 * @param {boolean} same whether the text opened on the words it had as the step was sent. Else only the letters go in,
 *   where the caret is or in place of what is marked
 * @returns its paragraphs, the last without words when none are written in it yet, and the place of the caret in
 *   that one. `lines`: all stays open, as the caret is over it or the first is empty */
export function takeUp(box, { was, text, from, to, cuts, marks }, same) {
  if (same) box.value = text;
  else {
    const end = marks.length, own = marks.split('+');
    let { head, tail } = alike(was, text.slice(0, end));
    // Some of those words are gone, and the author's own can begin or end as they did.
    if (head + tail < was.length) {
      [head, tail] = own.length > 1 ? [own[0].length, own[own.length - 1].length] : [end, 0];
    }
    const start = box.selectionStart, inside = (/** @type {number} */ at) =>
      start + Math.max(Math.min(at, end - tail) - head, 0) + Math.max(at - end, 0);
    box.setRangeText(text.slice(head, end - tail) + text.slice(end), start, box.selectionEnd, 'end');
    [from, to, ...cuts] = [from, to, ...cuts].map(inside);
  }
  box.setSelectionRange(from, to);
  const { Event } = /** @type {Window & typeof globalThis} */ (box.ownerDocument.defaultView);
  box.dispatchEvent(new Event('input', { bubbles: true }));
  const lines = { ...linesOf(box.value, [], cuts), first: true }, pieces = paragraphsIn(box.value, lines, false);
  const caret = from - 1 - Math.max(-1, ...cuts);
  return { pieces, caret, lines: caret < 0 || cuts.length >= pieces.length ? lines : undefined };
}
