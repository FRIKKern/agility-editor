// The keys for Undo and Redo, outside a text and in one that nothing has been written in yet.
import { isTextInput } from '../canvas/canvas-focus.js';

/** The canvas gets the key first, and passes on one it has no step for. An embedded editor listens on its host, the
 * standalone page on the document too. `can`: whether anything here takes the keys now.
 * @param {Document | HTMLElement} target
 * @param {() => void} undo @param {() => void} [redo] @param {() => boolean} [can]
 */
export function mountUndoKeys(target, undo, redo, can = () => true) {
  target.addEventListener('keydown', (/** @type {KeyboardEvent} */ ev) => {
    if (ev.defaultPrevented || ev.isComposing || ev.keyCode === 229 || ev.altKey || !(ev.metaKey || ev.ctrlKey)) return;
    const key = ev.key.toLowerCase();
    if (key !== 'z' && !(key === 'y' && ev.ctrlKey && !ev.shiftKey)) return;
    const run = key === 'y' || ev.shiftKey ? redo : undo;
    // In a text nothing has been written in yet, Undo is the page's.
    const { dataset } = /** @type {HTMLElement} */ (ev.target);
    if (!run || !can() || (isTextInput(ev) && dataset?.untouched === undefined)) return;
    ev.preventDefault();
    // A confirmation describes the page as it was when the question opened.
    const dialog = /** @type {Element} */ (ev.target).closest?.('[data-slot="dialog-content"]');
    if (dialog?.querySelector('[data-dialog-actions] ui-dialog-close')) return;
    if (!ev.repeat) run();
  });
}
