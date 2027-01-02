// What the author works with, a finger or keys, for every sentence that says how to go on. One place decides it.
import { deepActiveElement, isTextInput } from './canvas-focus.js';
import { NEVER, NOT_HERE } from './refused-text.js';

/** Whether each page was last used by touch. @type {WeakMap<Document, boolean>} */
const touched = new WeakMap();
/** Whether the author works by touch, where advice about keys is of no use: what they used last, not how wide the page
 * is. Before they have used anything, whether the device has a mouse. @param {Document} doc */
export const byTouch = (doc) => touched.get(doc) ?? doc.defaultView?.matchMedia?.('(hover: none)').matches ?? false;

// A keyboard on the screen sends keys too, but only into a text, and it has none of these. Letters it is still
// composing (Process, Unidentified, 229) say nothing, wherever they arrive.
const REAL = /^(Escape|Tab|Alt|Control|Meta|F\d+)$/, COMPOSED = /^(Process|Unidentified)$/;
const fromScreen = (/** @type {KeyboardEvent} */ ev) => ev.isComposing || ev.keyCode === 229 || COMPOSED.test(ev.key)
  || (!REAL.test(ev.key) && !ev.altKey && !ev.ctrlKey && !ev.metaKey && isTextInput(ev));

/** Follows what the author uses, and calls `changed` when it turns from touch to keys or mouse, or back.
 * @param {Document} doc @param {() => void} changed @returns {() => void} stops it */
export function followHands(doc, changed) {
  const win = doc.defaultView;
  let was = byTouch(doc);
  const use = (/** @type {Event} */ event) => {
    const press = event.type === 'pointerdown';
    if (!press && fromScreen(/** @type {KeyboardEvent} */ (event))) return;
    const now = press && /** @type {PointerEvent} */ (event).pointerType !== 'mouse';
    touched.set(doc, now);
    if (now === was) return;
    was = now;
    changed();
  };
  // Written out: Node's own page, in the tests, takes nothing away for a plain `true`.
  const how = { capture: true }, types = ['pointerdown', 'keydown'];
  for (const type of types) win?.addEventListener?.(type, use, how);
  return () => { for (const type of types) win?.removeEventListener?.(type, use, how); };
}

/** How to send a refused text again. With lines below it, Enter can split one of them (clean-text.js).
 * Leaving the box does it too, but takes no empty block away in a free grid.
 * @param {Document} doc @param {string} value
 * @param {{ empty?: string, field?: string, lines?: { on: boolean } }} edit @param {string} why */
export function toRetry(doc, value, { empty, field, lines }, why) {
  if (why === NEVER || why === NOT_HERE) return 'Copy your words.';
  if (byTouch(doc) && (value || empty !== 'backspace')) return 'Tap in the text, then outside it, to retry.';
  return `Press ${!value && empty ? 'Backspace' : field && !lines?.on ? 'Enter' : 'Esc'} to retry.`;
}
/** Says that `words` weren't taken, why, and how to send them again. `box` is where they stand.
 * @param {HTMLTextAreaElement} box @param {import('./text-edit-types.js').TextEdit} edit @param {string} value as they
 * were sent @param {string} words @param {string} why @param {import('./text-edit-types.js').Advance} [advance]
 * they were to be joined with another text, or lines were pasted in them. They stand as before that, and are sent when
 * the author leaves them */
export function sayRefused(box, edit, value, words, why, advance) {
  if (advance === 'across' && edit.replaces) {
    // Every text is as it was, and so is this one. What was written in place of the others is named.
    const { raw, at, lost, heard } = edit.replaces, letters = lost(words, box.selectionEnd);
    box.value = raw;
    box.setSelectionRange(at, at);
    [edit.refused, edit.lines, edit.replaces] = [undefined, undefined, undefined];
    // Whoever heard the letters hears that they are gone. Without any, Undo is still the page's own.
    if (heard) {
      const { Event } = /** @type {Window & typeof globalThis} */ (box.ownerDocument.defaultView);
      box.dispatchEvent(new Event('input', { bubbles: true }));
    }
    edit.notDone?.(advance, why, letters);
    if (deepActiveElement(box) !== box) edit.send?.();
    return;
  }
  if (advance === 'above' || advance === 'below' || (advance === 'pasted' && words === edit.pasted?.raw)) {
    edit.refused = undefined;
    edit.notDone?.(advance, why, edit.pasted?.words);
    if (deepActiveElement(box) !== box) edit.send?.();
    return;
  }
  const how = toRetry(box.ownerDocument, value, edit, why);
  box.title = `${edit.label} not saved: ${why}`;
  edit.say(`${box.title}. The words stay in the box. ${how}`);
  edit.unsaved?.(why, !!words.trim(), how);
}
/** What puts the old words back in a text that can't be empty. @param {Document} doc */
export const toCancel = (doc) => byTouch(doc) ? 'tap outside' : 'Esc';
