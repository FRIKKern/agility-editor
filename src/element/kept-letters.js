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

const characters = new Intl.Segmenter('und', { granularity: 'grapheme' });
/** A key can be a letter and its accent together. @param {string} key */
export const oneLetter = key => !!key
  && !/[\p{Cs}\p{Cc}]/u.test(key) && characters.segment(key).containing(0)?.segment === key;

/** @param {KeyboardEvent} ev */
export function shortcut(ev, queued = false) {
  // Some keyboards report AltGr as Ctrl+Alt. Keep Option signs but leave plain Alt shortcuts on the button.
  if (ev.metaKey || (ev.ctrlKey && !ev.getModifierState?.('AltGraph') && (queued || !ev.altKey))) return true;
  return !queued && ev.altKey && !ev.ctrlKey && /^[a-z]$/i.test(ev.key) && !ev.getModifierState?.('AltGraph');
}
/** @param {KeyboardEvent} ev */
export const composingKey = ev => ev.isComposing || ev.keyCode === 229 || /^(Dead|Process)$/.test(ev.key);

/** Without a click queue the author is on the palette button. Leave navigation and activation to it.
 * @param {HTMLElement} canvas @param {KeyboardEvent} ev @param {{ letters: string, gone?: boolean }} press
 * @param {Press[]} [waiting] */
export function keepKey(canvas, ev, press, waiting) {
  if (shortcut(ev, !!waiting)) return;
  if (composingKey(ev)) {
    press.gone = true;
    if (!waiting) return; // The button may still receive the finished composition.
    ev.stopPropagation(); // say-letters.js would say it otherwise.
    sayKey(canvas, ...WRITE_AGAIN);
    return;
  }
  const letter = waiting ? [...ev.key].length === 1 : oneLetter(ev.key);
  const out = ev.key === 'Escape' || ev.key === 'Tab';
  // The author doesn't want the text after all.
  if (waiting && out && !press.letters) { waiting.pop(); return; }
  if (!letter && !out && !IN_A_TEXT.test(ev.key)) return;
  if (!waiting && out) return;
  if (waiting || letter || ev.key === 'Backspace') {
    ev.preventDefault();
    ev.stopPropagation();
  }
  if (letter) press.letters += ev.key;
  else if (ev.key === 'Backspace' && press.letters) {
    const text = press.letters;
    press.letters = waiting ? [...text].slice(0, -1).join('')
      : text.slice(0, characters.segment(text).containing(text.length - 1).index);
  } else if (waiting || press.letters) sayKey(canvas, ...KEY_WAITS);
}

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
    if (press && !elsewhere(ev)) keepKey(canvas, ev, press, waiting);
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
