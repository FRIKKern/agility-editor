// What is typed or pasted while a click waits for its text to open (one-click.js). The letters are kept with the last
// click, and go into its text as it opens. A key that can do nothing before that is said to have done nothing.
import { canFocusCanvas, deepActiveElement, isTextInput, liveBlock } from '../canvas/grid.js';
import { waitsFor } from '../canvas/refused-text.js';
import { putBack } from './back-to-text.js';
import { sayKey } from './key-note.js';
import { KEY_WAITS, WRITE_AGAIN } from './one-click-said.js';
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
    if (isTextInput(ev)) return true;
    const { waiting, passing } = waits();
    const id = liveBlock(canvas, ev.target)?.dataset.blockId, last = waiting.at(-1)?.id ?? '';
    if (id === undefined) return ctrl.hasBlock(last);
    return id !== last && !(id === passing && waiting.some((each) => each.id === id));
  };

  waitsFor(canvas, (id, letters) => waits().waiting.some((each) => each.id === id && (!letters || !!each.letters)));

  canvas.addEventListener('keydown', (ev) => {
    const { waiting } = waits(), press = waiting.at(-1);
    if (!press || elsewhere(ev) || ev.metaKey || (ev.ctrlKey && !ev.getModifierState?.('AltGraph'))) return;
    if (ev.isComposing || ev.keyCode === 229 || /^(Dead|Process)$/.test(ev.key)) {
      press.gone = true;
      ev.stopPropagation(); // say-letters.js would say it otherwise.
      sayKey(canvas, ...WRITE_AGAIN);
      return;
    }
    const letter = [...ev.key].length === 1, out = ev.key === 'Escape' || ev.key === 'Tab';
    // The author doesn't want the text after all.
    if (out && !press.letters) { waiting.pop(); return; }
    if (!letter && !out && !IN_A_TEXT.test(ev.key)) return;
    ev.preventDefault();
    ev.stopPropagation();
    if (letter) press.letters += ev.key;
    else if (ev.key === 'Backspace' && press.letters) press.letters = [...press.letters].slice(0, -1).join('');
    else sayKey(canvas, ...KEY_WAITS);
  }, true);

  canvas.addEventListener('paste', (ev) => {
    const press = waits().waiting.at(-1);
    if (!press || ev.defaultPrevented || elsewhere(ev)) return;
    const words = pasteWords(ev);
    if (!words) return;
    ev.preventDefault();
    ev.stopPropagation();
    press.letters += words;
  }, true);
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
