// Puts the letters that waited in the text they are for (one-click.js): the text opens, or is open still, and they
// go in where the author clicked. The author who has gone on keeps the focus (clicks-left.js).
import { placeKept } from '../canvas/caret-at.js';
import { deepActiveElement, selectionFocusTarget } from '../canvas/grid.js';
import { moveOn, putLeft } from './clicks-left.js';
import { CLOSED, GONE, NOT_NOW, notWritten, WRITE_AGAIN, writtenLast } from './one-click-said.js';
import { hasLines, TEXT } from './one-click-words.js';

/** @typedef {import('./one-click-words.js').Press} Press */

/** @param {HTMLElement} canvas @param {ReturnType<typeof import('./controller.js').createController>} ctrl
 * @param {import('./clicks-left.js').Open} open opens a block's text
 * @param {ReturnType<typeof import('./clicks-left.js').toTell>} tell */
export function clickedText(canvas, ctrl, open, tell) {
  const doc = canvas.ownerDocument;
  const blockOf = (/** @type {string | undefined} */ id) => ctrl.rawSection?.blocks.find((block) => block.id === id);
  const nodeOf = (/** @type {string} */ id) => selectionFocusTarget(canvas, id, null);
  /** A new number only when the page is replaced. */
  const pageOf = () => ctrl.history().page;

  /** Chooses block `id` where it stands. What was pressed is in sight already, so the page doesn't scroll.
   * @param {string} id */
  function choose(id) {
    if (ctrl.selected.join() !== id) ctrl.setSelection([id]);
    nodeOf(id)?.focus({ preventScroll: true });
  }

  /** @param {Press} press @param {boolean} left the author is somewhere else, and keeps the focus
   * @param {Press[]} waiting the clicks after it */
  function write(press, left, waiting) {
    const { letters } = press;
    const there = press.page === pageOf() && ctrl.hasBlock(press.id);
    if (there && left) {
      const said = letters ? putLeft(canvas, ctrl, open, press, waiting) : null;
      if (said) tell.add(said);
      if (press.gone) tell.add(WRITE_AGAIN);
      return;
    }
    // Refused, a text is still open with its words, and the author is back in it.
    const kept = there && (press.box ?? /** @type {HTMLTextAreaElement | null} */ (nodeOf(press.id)
      ?.querySelector(letters ? `${TEXT}:not([data-draft])` : TEXT)));
    if (kept) kept.focus({ preventScroll: true });
    else if (there) {
      choose(press.id);
      const node = nodeOf(press.id);
      if (node && deepActiveElement(canvas) === node) open(node);
    }
    const box = /** @type {HTMLTextAreaElement | null} */ (deepActiveElement(canvas));
    if (!box?.matches(TEXT) || !nodeOf(press.id)?.contains(box)) {
      if (letters) tell.add(notWritten(letters, !there ? GONE : ctrl.isReadOnly() ? NOT_NOW : CLOSED));
      return;
    }
    // A template's words are marked, for the next letter to replace.
    const { value } = box, lines = hasLines(blockOf(press.id));
    if (kept || box.selectionStart === box.selectionEnd) {
      const place = press.last ? value.length : placeKept(press.words, press.at, value, lines);
      if (letters && place === undefined && value.trim()) tell.add(writtenLast(letters));
      if (place !== undefined || letters) box.setSelectionRange(place ?? value.length, place ?? value.length);
    }
    // Said again: how the text ends was said as it opened.
    if (press.gone) tell.add(WRITE_AGAIN);
    if (!letters) return;
    const { selectionStart: from, selectionEnd: to } = box;
    press.box = kept || undefined;
    box.setRangeText(letters, from, to, 'end');
    moveOn(waiting, press, value, from, to, lines);
    const { InputEvent } = /** @type {Window & typeof globalThis} */ (doc.defaultView);
    box.dispatchEvent(new InputEvent('input', { bubbles: true, data: letters, inputType: 'insertText' }));
  }

  return { blockOf, nodeOf, pageOf, choose, write };
}
