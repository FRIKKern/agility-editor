// A paragraph's words with their marks, between the page and its open box (text-edit.js). Where there are none, every
// one of these answers as for plain words.
import { isMarked, joinRuns, portableParagraph } from '../model/paragraph-runs.js';
import { boxText, revise, slice } from '../ops/paragraph-edit.js';
import { cleanText } from './clean-text.js';
import { formatted } from './formatted-box.js';
import { editOf } from './kept-text.js';
export { noteTyped } from './typed-steps.js';
import { wordsOf, writtenSteps } from './written-steps.js';

/** @typedef {import('../model/paragraph-runs.js').Run} Run */
/** What is sent for the text and each paragraph below it: undefined for one that is plain words.
 * @typedef {(Run[] | undefined)[]} Marked */

/** The steps taken in a text that opens, from its first words, and whether it opens with marks: it has some, or what
 * was written before it opened has.
 * @param {{ runs?: Run[], words: string }} edit @param {string} [draft] @param {{ runs?: Run[] }} [more]
 * @param {import('./written-steps.js').Steps} [steps] of the box it takes the place of */
export const stepsFor = (edit, draft, more, steps) => ({
  formatted: !!(steps || edit.runs || more?.runs?.some(isMarked)),
  steps: steps ?? writtenSteps({ runs: edit.runs ?? [{ text: draft ?? edit.words }], from: 0, to: 0 }) });

/** The runs of the words as they are saved. @param {Run[]} runs @param {number} from @param {string} piece */
function clean(runs, from, piece) {
  const start = from + piece.length - piece.trimStart().length;
  return joinRuns(slice(runs, start, start + cleanText(piece, true).length));
}
const signOf = (/** @type {Run[]} */ runs) => JSON.stringify(portableParagraph(clean(runs, 0, wordsOf(runs))));

/** Whether two texts with the same words have other marks. Without runs, a text is plain words.
 * @param {Run[] | undefined} one @param {Run[] | undefined} other */
export const otherMarks = (one, other) => one && other ? signOf(one) !== signOf(other)
  : !!(one ?? other)?.some(isMarked);

/** The marks of `pieces`, the paragraphs the text in `box` is. They follow each other in it, with a line break between
 * or none, where Enter split it. The text itself stays a document if it was one.
 * @param {HTMLTextAreaElement} box @param {{ runs?: Run[] }} edit @param {string[]} pieces
 * @returns {Marked | undefined} nothing when all of it is plain words */
export function markedPieces(box, edit, pieces) {
  // Somebody else can have put marks in a text that stands in a textarea still.
  const runs = formatted(box)?.runs ?? (edit.runs && revise(edit.runs, wordsOf(edit.runs), boxText(box.value)));
  if (!runs) return undefined;
  const text = wordsOf(runs);
  let from = 0;
  const all = pieces.map((piece, i) => {
    piece = boxText(piece);
    if (!text.startsWith(piece, from)) from++;
    const own = clean(runs, from, piece);
    from += piece.length;
    return (!i && edit.runs) || own.some(isMarked) ? own : undefined;
  });
  return all.some(Boolean) ? all : undefined;
}

/** Whether the marks in `box` aren't those the page has. @param {HTMLTextAreaElement} box
 * @param {{ runs?: Run[] }} edit */
export const marksChanged = (box, edit) => {
  const now = formatted(box);
  return !!now && otherMarks(now.runs, edit.runs);
};

/** Whether an open text holds what the page hasn't. @param {Element} box */
export function textHolds(box) {
  const edit = editOf(box), text = /** @type {HTMLTextAreaElement} */ (box);
  return !edit || box.hasAttribute('data-asks') || box.hasAttribute('data-composing')
    || text.value !== edit.words || marksChanged(text, edit);
}
