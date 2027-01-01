// Undo and Redo while a text is open on the canvas (docs/TEXT-OWNER.md, "Undo and Redo"): its changed words are put in
// the page first, as one step. Undo then takes back that step, and Redo brings the words again. When they can't be put
// in the page nothing is undone, and the text says why, as it does when it is left.

import { deepActiveElement } from './canvas-focus.js';
import { drawnAway } from './kept-text.js';
import { FORM } from './open-form.js';
export { applyBoundNote } from './bound-note.js';
export { keepBlocks, putBlocks } from './kept-text.js';

/** Ends the text and says whether it could: at once, or when the host has answered. A text without new words needs
 * nothing: it closes as the canvas is drawn. Null: all that was changed is taken back already, so nothing else is.
 * @typedef {() => boolean | null | Promise<boolean>} End */
/** @type {WeakMap<Element, End>} */ const ends = new WeakMap();
/** Until something is written in the text, its Undo and Redo are the page's (../chrome/undo-keys.js).
 * @param {HTMLElement} box @param {End} end */
export function endsBy(box, end) {
  ends.set(box, end);
  box.dataset.untouched = '';
  box.addEventListener('input', () => { delete box.dataset.untouched; });
}

/** The step of the page that a key asks for. @param {KeyboardEvent} ev @returns {'undo' | 'redo' | ''} */
export function stepBy(ev) {
  const letter = ev.key.toLowerCase(), again = letter === 'y' && ev.ctrlKey && !ev.shiftKey;
  if (!(ev.metaKey || ev.ctrlKey) || ev.altKey || !(letter === 'z' || again)) return '';
  return ev.shiftKey || again ? 'redo' : 'undo';
}

/** The one the author is in. Another can be open still, with words that were refused. @param {Element} canvas */
function textOn(canvas) {
  const all = [...canvas.querySelectorAll('[data-slot="agility-text"]')], focus = deepActiveElement(canvas);
  return all.find((each) => each === focus) ?? all[0];
}
/** Ends the text that is open, if one is. @param {Element} canvas @returns {ReturnType<End>} */
export function endText(canvas) {
  const box = textOn(canvas), end = box && ends.get(box);
  return end ? end() : true;
}

/** @param {Element} canvas @param {() => boolean} step
 * @returns {boolean} whether it was taken, or will be once the host has answered */
export function afterText(canvas, step) {
  const box = textOn(canvas), ended = endText(canvas);
  if (ended === null) return true;
  if (typeof ended === 'boolean') return ended && (box ? drawnAway(box, step) : step());
  void ended.then((well) => { if (well) step(); });
  return true;
}

/** A press on Undo or Redo leaves the caret in an open text or form, so the author writes on there after the step.
 * @param {Event} ev */
export function keepsCaret(ev) {
  const { activeElement } = /** @type {Element} */ (ev.target).ownerDocument;
  if (activeElement?.closest('[data-slot="agility-text"]')
    || (activeElement?.localName === 'textarea' && activeElement.closest(FORM))) ev.preventDefault();
}

/** Ends every open text box in `canvas` as a blur would, before a render removes it (focused or not), but for the one
 * that stays. @param {HTMLElement} canvas @param {Element | null} [kept] */
export function flushText(canvas, kept) {
  for (const box of canvas.querySelectorAll('[data-slot="agility-text"]')) {
    if (box !== kept) box.dispatchEvent(new Event('blur'));
  }
}
