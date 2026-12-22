// Undo and Redo by key: who gets them, and what comes before.
import { isForm } from '../canvas/open-box.js';

/** What a key asks for, unless words are being written. The buttons of an open form belong to its words: the form takes
 * its own keys. @param {KeyboardEvent} ev @returns {'undo' | 'redo' | ''} */
function askedSide(ev) {
  if (ev.defaultPrevented || ev.isComposing || ev.altKey || !(ev.metaKey || ev.ctrlKey)) return '';
  const key = ev.key.toLowerCase();
  if (key !== 'z' && !(key === 'y' && ev.ctrlKey && !ev.shiftKey)) return '';
  if (ev.composedPath().some((target) => {
    const node = /** @type {Element} */ (target);
    return ['bp-paper-editor', 'input', 'textarea'].includes(node.localName)
      || node.matches?.(':read-write') || isForm(node);
  })) return '';
  return key === 'y' || ev.shiftKey ? 'redo' : 'undo';
}

/** The canvas gets the key first, and passes on one it has no step for. An embedded editor listens on its host, the
 * standalone page on the document too.
 * @param {Document | HTMLElement} target
 * @param {() => void} undo @param {() => void} [redo]
 */
export function mountUndoKeys(target, undo, redo) {
  target.addEventListener('keydown', (/** @type {KeyboardEvent} */ ev) => {
    const side = askedSide(ev), run = side === 'redo' ? redo : undo;
    if (!side || !run) return;
    ev.preventDefault();
    if (!ev.repeat) run();
  });
}

/** The canvas takes the key before the bar does, so what must be in the page first is asked before both.
 * @param {Document | HTMLElement} target @param {() => boolean} ready false when nothing is to happen */
export function askBeforeUndoKeys(target, ready) {
  target.addEventListener('keydown', (/** @type {KeyboardEvent} */ ev) => {
    if (askedSide(ev) && !ready()) ev.preventDefault();
  }, true);
}
