// What is typed or pasted while a click or + Block waits for its text to open.
import { canFocusCanvas, deepActiveElement, isTextInput, liveBlock } from '../canvas/grid.js';
import { editOf } from '../canvas/kept-text.js';
import { waitsFor } from '../canvas/refused-text.js';
import { putBack } from './back-to-text.js';
import { putLeft, toTell } from './clicks-left.js';
import { apple } from './edit-hint.js';
import { sayKey } from './key-note.js';
import { KEY_WAITS, notWritten, WRITE_AGAIN } from './one-click-said.js';
import { pasteWords } from './paste-words.js';
import { noText } from './say-letters.js';

/** @typedef {import('./one-click-words.js').Press} Press */
/** @typedef {import('./clicks-left.js').Controller} Controller */

/** While an app decides there is no text yet for these to work in. */
const IN_A_TEXT = /^(Backspace|Delete|Enter|Home|End|Arrow\w+)$/;

/** @param {HTMLElement} canvas @param {Controller} ctrl
 * @param {() => { waiting: Press[], passing: string }} waits the clicks whose text isn't open yet, and the block the
 *   page chose by itself, on its way from one of them to the next */
export function keepLetters(canvas, ctrl, waits) {
  /** Whether the author is in a text, or has chosen a block meanwhile that isn't the last one that waits: its keys are
   * its own. When the last one is deleted no block has them, and letters are kept with its own, to be named together.
   * @param {Event} ev */
  const elsewhere = (ev) => {
    const target = /** @type {Element} */ (ev.target);
    if (isTextInput(ev) || target.closest?.('button, ui-button, [role=button]')) return true;
    const { waiting, passing } = waits();
    const id = liveBlock(canvas, ev.target)?.dataset.blockId, last = waiting.at(-1)?.id ?? '';
    if (id === undefined) return ctrl.hasBlock(last);
    return id !== last && !(id === passing && waiting.some((each) => each.id === id));
  };

  waitsFor(canvas, (id, letters) => waits().waiting.some((each) => each.id === id && (!letters || !!each.letters)));
  listen(canvas, canvas, () => waits().waiting, elsewhere);
}

/** @param {HTMLElement} canvas @param {HTMLElement} at @param {() => Press[]} pending
 * @param {(ev: Event) => boolean} elsewhere */
function listen(canvas, at, pending, elsewhere) {
  const inText = at === canvas;
  const key = (/** @type {KeyboardEvent} */ ev) => {
    const waiting = pending(), press = waiting.at(-1);
    if (!press || ev.defaultPrevented || elsewhere(ev) || ev.metaKey) return;
    const third = ev.getModifierState?.('AltGraph');
    if (ev.ctrlKey && !third) return;
    // As in say-letters.js, Option writes on Apple keyboards and AltGr can write with Ctrl held.
    if (ev.altKey && !third && !apple(canvas.ownerDocument.defaultView?.navigator?.platform ?? '')) return;
    if (ev.isComposing || ev.keyCode === 229 || /^(Dead|Process)$/.test(ev.key)) {
      press.gone = true;
      if (inText) ev.stopPropagation(); // say-letters.js would say it otherwise.
      sayKey(canvas, ...WRITE_AGAIN);
      return;
    }
    const letter = [...ev.key].length === 1 && (inText || ev.key !== ' ');
    if (!letter && (ev.altKey || third)) return;
    const erase = ev.key === 'Backspace' && press.letters;
    if (!letter && !erase) {
      // Only an empty click can be abandoned. Leaving a button never cancels its insertion.
      if (!inText) return;
      const out = ev.key === 'Escape' || ev.key === 'Tab';
      if (out && !press.letters) { waiting.pop(); return; }
      if (!out && !IN_A_TEXT.test(ev.key)) return;
    }
    ev.preventDefault();
    ev.stopPropagation();
    if (letter) press.letters += ev.key;
    else if (erase) press.letters = [...press.letters].slice(0, -1).join('');
    else sayKey(canvas, ...KEY_WAITS);
  };

  const paste = (/** @type {ClipboardEvent} */ ev) => {
    const press = pending().at(-1);
    if (!press || ev.defaultPrevented || elsewhere(ev)) return;
    const words = pasteWords(ev);
    if (!words) return;
    ev.preventDefault();
    ev.stopPropagation();
    press.letters += words;
    // The browser empties the clipboard's own once this is over.
    const copied = { 'text/plain': words, 'text/html': ev.clipboardData?.getData('text/html') ?? '' };
    press.copied = { getData: (type) => /** @type {Record<string, string>} */ (copied)[type] ?? '' };
  };
  at.addEventListener('keydown', key, true);
  at.addEventListener('paste', paste, true);
  return () => {
    at.removeEventListener('keydown', key, true);
    at.removeEventListener('paste', paste, true);
  };
}

/** Puts the letters in the text that opened for them. One paste by itself keeps its marks, unless a click still waits
 * in the same text (`alone`): with marks the words stand in another box than the one that was clicked.
 * @param {HTMLTextAreaElement} box @param {Press} press @param {boolean} alone */
export function putLetters(box, { letters, copied }, alone) {
  if (alone && copied?.getData('text/plain') === letters && editOf(box)?.marks?.paste(copied)) return;
  const { InputEvent } = /** @type {Window & typeof globalThis} */ (box.ownerDocument.defaultView);
  box.setRangeText(letters, box.selectionStart, box.selectionEnd, 'end');
  box.dispatchEvent(new InputEvent('input', { bubbles: true, data: letters, inputType: 'insertText' }));
}

/** The palette returns focus to its trigger while the app decides. Only that button's letters belong to the new
 * block. The answer opens the text before the promise settles, unless the author has moved on.
 * @param {HTMLElement} canvas @param {Controller} ctrl @param {import('./clicks-left.js').Open} open
 * @param {HTMLElement} trigger @param {string} id @param {Promise<string>} answer @param {string} no */
export function keepForBlock(canvas, ctrl, open, trigger, id, answer, no) {
  /** @type {Press} */ const press = { id, page: ctrl.history().page, x: 0, y: 0, own: false, draft: false,
    slow: false, last: true, letters: '' };
  const samePage = () => press.page === ctrl.history().page;
  const waiting = [press];
  const stop = listen(canvas, trigger, () => waiting, () => !samePage() || deepActiveElement(canvas) !== trigger);
  void answer.then(reason => {
    stop();
    if (!samePage()) return;
    const { letters } = press, tell = toTell(canvas);
    if (letters) {
      const box = /** @type {HTMLTextAreaElement | null} */ (deepActiveElement(canvas));
      if (reason) tell.add(notWritten(letters, no));
      else if (box?.matches('[data-slot="agility-text"]') && liveBlock(canvas, box)?.dataset.blockId === id) {
        putLetters(box, press, true);
      } else {
        const said = putLeft(canvas, ctrl, open, press, []);
        if (said) tell.add(said);
      }
    }
    if (press.gone) tell.add(WRITE_AGAIN);
    tell.done();
  });
}

/** An Undo or Redo was answered, and every text that was clicked since is deleted. The author isn't in the text that
 * the caret was put back in: the next letters would go on there from the middle of a word. No block has them, and they
 * are named. @param {HTMLElement} canvas @param {Controller} ctrl */
export function letGo(canvas, ctrl) {
  const at = deepActiveElement(canvas);
  if (!canFocusCanvas(canvas) || !at || !putBack(at)) return;
  ctrl.setSelection([]);
  canvas.focus({ preventScroll: true });
  noText(canvas);
}
