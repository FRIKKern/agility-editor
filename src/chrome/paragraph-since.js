// Whether the author has changed anything in the "Edit paragraph" form (paragraph-editor.js). Somebody else can change
// the paragraph while it is open, so the form's words are held against two things: those it was filled with, and those
// in the page now. The same as either is no change of the author's.
import { deepActiveElement } from '../canvas/canvas-focus.js';
import { afterPress } from '../canvas/open-form.js';
import { portableParagraph } from '../model/paragraph-runs.js';
import { revise } from '../ops/paragraph-edit.js';
import { PASSED, written } from './paragraph-form.js';

/** @typedef {import('../model/paragraph-runs.js').Run} Run */
/** @typedef {import('./paragraph-form.js').Edit} Edit */

/** So many changes in the box are remembered, with their marks. */
const STEPS = 300;

/** What the form says when the author has changed nothing in it, and doesn't have the paragraph's newest words before
 * them. */
export const OLD =
  'The paragraph has changed. These are its old words, and they won’t take the place of the new ones.';

const textOf = (/** @type {Run[]} */ runs) => runs.map(({ text }) => text).join('');

/** @param {() => { runs?: Run[], stored: string }} read the paragraph in the page. Without runs the form can't show it
 * @param {boolean} rich whether it can have italics and links */
export function sinceFilled(read, rich) {
  const value = (/** @type {Run[]} */ runs) => rich ? portableParagraph(runs.filter(({ text }) => text))
    : textOf(runs);
  /** `filled`: the words the form was filled with. '': whatever it says now is the author's. `base`: the paragraph its
   * words were written on. `first`: both, as the form was filled. `mine`: whether it had the author's words when it
   * was last told of. */
  let filled = '', base = '', first = [filled, base], mine = false;
  /** `began`: the first words. `both`: the paragraph as it was when somebody else and the author had written the same,
   * and the words that were new in it. */
  let began = '', both = { stored: '', words: '' };
  /** Whether some of those are gone from what the author has written since. @param {Run[]} runs */
  const over = (runs) => written(written(began, textOf(runs)).join(' '), both.words).length > 0;
  /** What stood in the box before, newest last, and what the browser's Undo took from there.
   * @type {Pick<Edit, 'words' | 'runs' | 'typed'>[]} */ let past = [], ahead = [];
  /** Compared with the field they stand in: the same words in another one are another paragraph's.
   * @param {Run[]} runs @param {string} [stored] */
  const as = (runs, stored = base) => JSON.stringify([JSON.parse(stored)[0], value(runs)]);
  const inPage = () => {
    const { runs, stored } = read();
    return runs && as(runs, stored);
  };
  const since = {
    value,
    base: () => base,
    /** The words are in the page, or about to be. @param {Run[]} runs @param {string} stored */
    fill(runs, stored) {
      first = [filled, base] = [as(runs, stored), stored];
      [began, both] = [textOf(runs), { stored: '', words: '' }];
      since.forget();
    },
    /** Italic and Apply link are no steps of the browser's: its Undo leaves what they did. */
    forget() { past = []; ahead = []; },
    /** What the author has written in `box`, formatted, and the same without Italic and Apply link. The browser's own
     * Undo and Redo give words back with the italics and links they had there, and no others: the nearest time the box
     * said the same. Written again by hand they have none: nobody can tell whether the author wanted them gone.
     * @param {Event} event @param {HTMLTextAreaElement} box @param {Edit} edit @returns {Run[][]} */
    written(event, box, { words, typed, runs }) {
      const { inputType } = /** @type {InputEvent} */ (event), now = { words, typed, runs };
      const from = { historyUndo: past, historyRedo: ahead }[inputType];
      const at = from?.findLastIndex((each) => each.words === box.value) ?? -1, found = from?.[at];
      if (from && found) {
        from.length = at;
        (from === past ? ahead : past).push(now);
        return [found.runs, found.typed];
      }
      ahead = [];
      past = from ? [] : [...past.slice(1 - STEPS), now];
      return [runs, typed].map((each) => revise(each, words, box.value));
    },
    /** @param {Run[]} runs */
    changed: (runs) => as(runs) !== filled && as(runs) !== inPage(),
    /** Whether somebody else has changed the paragraph since. */
    newer: () => read().stored !== base,
    /** The paragraph in the page, when it is newer than the form and the form has nothing of the author's. What both
     * say stays the author's too, so that is seen to first. @param {Run[]} runs */
    newest(runs) {
      since.meet(runs);
      const { runs: now, stored } = read();
      return now && stored !== base && !since.changed(runs) ? { runs: now, stored } : null;
    },
    /** After each change, here or in the page. Do both say the same, nobody's words are in another's way: what is
     * written next is written on that paragraph. The words stay the author's too, if the page then changes again. Does
     * the author go back to the first words, they are older than the page's again, and so is what is then written on
     * them. So they are too for as long as others stand where both had written the same.
     * @param {Run[]} runs */
    meet(runs) {
      const { stored } = read(), page = inPage();
      if (page === filled) base = first[1] = stored;
      else if (page === as(runs)) {
        [filled, base] = ['', stored];
        both = { stored, words: written(began, textOf(runs)).join(' ') };
      } else if (as(runs) === first[0]) [base, both.stored] = [first[1], ''];
      else if (both.stored) base = stored === both.stored && over(runs) ? first[1] : both.stored;
    },
    /** What the form says of the paragraph. @param {Run[]} runs
     * @param {boolean} [on] the author goes on: then it isn't said again of words that were theirs before */
    says(runs, on = false) {
      const was = mine;
      mine = since.changed(runs);
      return !since.newer() || (on && was && mine) ? '' : mine ? PASSED : OLD;
    },
    /** The same in `note`, when somebody else has changed the paragraph. @param {Element} note @param {Run[]} runs */
    tell(note, runs) {
      const why = since.says(runs);
      if (why || [PASSED, OLD].includes(note.textContent ?? '')) note.textContent = why;
    },
  };
  return since;
}

/** The author leaves the box `input`, and not just the window. A press on the page is over first.
 * @param {Element} canvas @param {HTMLElement} input @param {() => void} run */
export const whenLeft = (canvas, input, run) => input.addEventListener('blur', () => {
  if (deepActiveElement(canvas) !== input && !afterPress(canvas, run)) run();
});
