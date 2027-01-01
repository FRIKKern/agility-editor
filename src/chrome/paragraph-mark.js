// Italic and Apply link in the "Edit paragraph" form (paragraph-editor.js), and the words the author selected for them.
// They format the words that were written last, and never others than those the author selected.
import { alike } from '../canvas/changed-words.js';
import { afterPress } from '../canvas/open-form.js';
import { shortLabel, trimSpace } from '../model/short-label.js';
import { completeAddressBox } from './address-box.js';
import { composing } from './paragraph-boxes.js';
import { PASSED } from './paragraph-form.js';
import { locked, LOCKED } from './save-lock.js';

const WAITS = 'The newer words in the panel aren’t in the page yet.';
const GONE = 'Nothing is marked. The text you selected has changed. Select it again.';
const WORDS = new Intl.Segmenter('und', { granularity: 'word' });
/** Where the caret stands since the selected words couldn't be found again. @type {WeakMap<Element, number>} */
const lost = new WeakMap();
/** What a mark did, as the form says it. A warning written in its place has a node of its own. @type {WeakSet<Node>} */
const results = new WeakSet();
/** Where a result is said once the caret is back in the box. @type {WeakSet<Element>} */
const waiting = new WeakSet();

/** The form has other words now: what a mark did to the old ones is said no more. @param {Element} note */
export function dropResult(note) {
  waiting.delete(note);
  if (note.firstChild && results.has(note.firstChild)) note.textContent = '';
}

/** How far the words between two places in `was` have moved in `now`. null: they aren't there, or it isn't certain
 * which they are, as when one of two equal words went. Whole words are compared, from the start and from the end.
 * @param {string} was @param {string} now @param {number} from @param {number} to */
function moved(was, now, from, to) {
  const parts = [...WORDS.segment(was)], next = [...WORDS.segment(now)].map(({ segment }) => segment);
  const first = parts.filter(({ index, segment }) => index + segment.length <= from).length;
  const after = parts.filter(({ index }) => index < to).length, old = parts.map(({ segment }) => segment);
  const ahead = alike(old, next), behind = alike([...old].reverse(), [...next].reverse());
  const [one, other] = [[ahead.head, ahead.tail], [behind.tail, behind.head]].map(([head, tail]) =>
    after <= head ? 0 : parts.length - first <= tail ? now.length - was.length : null);
  return one === other ? one : null;
}

/** Where the caret or the selected words are in `box`. Newer words may come in it. A caret in what both begin or end
 * with is there still, else it is as many letters in. Selected words that aren't certain to be there are selected no
 * more.
 * @param {HTMLTextAreaElement} box @returns {() => void} selects them */
export function keepPlace(box) {
  const { value: was, selectionStart: from, selectionEnd: to } = box;
  return () => {
    const now = box.value, by = from === to ? null : moved(was, now, from, to);
    if (by !== null) return box.setSelectionRange(from + by, to + by);
    const { head, tail } = alike(was, now);
    const at = to > head && was.length - to <= tail ? now.length - was.length + to : Math.min(to, now.length);
    box.setSelectionRange(at, at);
    if (from !== to) lost.set(box, at);
  };
}

/** Newer words that wait in the panel's field, as after a lock, go in before the form is applied, and take its words in
 * first. When another block is chosen they stay where they are, and so do the form's: these are the older ones.
 * @param {import('./binding-mount.js').Editor} editor @param {import('../canvas/open-form.js').Form} held
 * @param {boolean} [here] the author is in the form @returns {string} why it can't be applied */
export function newerFirst(editor, held, here = true) {
  if (!held.older || !held.holds() || !held.waits?.() || composing(held.form)) return '';
  if (here || editor.selected.join() === held.id) return held.older();
  return locked(editor) ? LOCKED : WAITS;
}

/** Why Escape doesn't apply the form. After a no, `older` tries again.
 * @param {import('./binding-mount.js').Editor} editor @param {import('../canvas/open-form.js').Form} held
 * @param {string} passed why its words don't go in by themselves @param {boolean} empty no words are in it */
export function escapes(editor, held, passed, empty) {
  const why = !passed || passed === PASSED ? passed
    : held.older?.() ?? (empty ? 'Enter paragraph text.' : locked(editor) ? LOCKED : passed);
  return why || newerFirst(editor, held);
}

/** Newer words in the panel's field wait for the end of the same press, as for Apply paragraph (paragraph-form.js).
 * They go in first, and then the form has them. If it hasn't, nothing is marked: its own words are the older ones.
 * @param {import('./binding-mount.js').Editor} editor @param {Element} canvas
 * @param {import('../canvas/open-form.js').Form} held
 * @param {{ input: HTMLTextAreaElement, link: HTMLInputElement, note: Element }} boxes
 * @param {() => string} passed why the form's words don't go in by themselves, if that is so
 * @param {(kind: 'italic' | 'link', from: number, to: number,
 *   say: import('../ops/paragraph-edit.js').SayMark) => void} format throws when it can't */
export const marks = (editor, canvas, held, { input, link, note }, passed, format) =>
  (/** @type {'italic' | 'link'} */ kind) => {
    if (kind === 'link') completeAddressBox(link);
    const waits = () => !!held.older && !!held.waits?.(), newer = waits();
    let said = '';
    const mark = () => {
      const { selectionStart: from, selectionEnd: to } = input;
      const why = !waits() ? newer && passed() : locked(editor) ? LOCKED : passed() || WAITS;
      if (why) throw new Error(`Nothing is marked. ${why}`);
      if (from === to) throw new Error(from === lost.get(input) ? GONE : 'Select words to format first.');
      format(kind, from, to, (on, words, replaced) => {
        const name = shortLabel(trimSpace(words)), what = kind === 'italic' ? 'Italics' : 'Link';
        const [action, near] = replaced ? ['changed', 'for'] : on ? ['applied', 'to'] : ['removed', 'from'];
        said = on === null ? 'No link changes' : `${what} ${action}${name && ` ${near} “${name}”`}`;
      });
      waiting.add(note);
      input.focus(); // the app can change the paragraph on this
      input.setSelectionRange(from, to);
    };
    const run = () => {
      if (!input.isConnected) return;
      try {
        mark();
        const why = passed(), done = waiting.delete(note) && !why;
        if (!done) {
          note.textContent = why;
          return;
        }
        // Two selections can have the same words. Change the live text each time.
        const result = note.ownerDocument.createElement('span');
        result.style.cssText = 'display:block;height:1lh;white-space:nowrap;overflow:hidden;text-overflow:ellipsis';
        result.textContent = note.textContent === `${said}.` ? `${said} in this selection.` : `${said}.`;
        results.add(result);
        note.replaceChildren(result);
      } catch (error) { note.textContent = /** @type {Error} */ (error).message; }
    };
    if (!newer || !afterPress(canvas, run)) run();
  };
