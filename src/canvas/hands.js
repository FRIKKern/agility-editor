// What the author works with, a finger or keys, for every sentence that says how to go on. One place decides it.
import { isTextInput } from './canvas-focus.js';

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

/** How to send a refused text again, in full and in few words. Leaving the box does it too, but takes no empty block
 * away in a free grid.
 * @param {boolean} touch @param {string} value @param {{ empty?: string, field?: string }} edit */
function toRetry(touch, value, { empty, field }) {
  if (touch && (value || empty !== 'backspace')) {
    return ['Tap in the text, then outside it, to retry.', 'Tap in it, then outside.'];
  }
  const key = !value && empty ? 'Backspace' : field ? 'Enter' : 'Esc';
  return [`Press ${key} to retry.`, `${key} tries again.`];
}
/** A sentence, and what stands for it by touch and in little room (../chrome/said-fit.js).
 * @typedef {[text: string, how: { short: string, keys?: boolean, touch?: string, tap?: string }]} Refusal */
/** A refused text is still in its box. @param {string} what what was not saved, and why @param {string} value
 * @param {{ empty?: string, field?: string }} edit @returns {Refusal} */
export function stillOpen(what, value, edit) {
  const kept = `${what}. The words stay in the box. `;
  const [[keys, short], [touch, tap]] = [toRetry(false, value, edit), toRetry(true, value, edit)];
  return [kept + keys, { short: 'Not saved. ' + short, keys: true, touch: kept + touch, tap: 'Not saved. ' + tap }];
}
/** A refused text has no box any more. @param {string} what what was not saved, and why @param {string} words
 * @returns {Refusal} */
export const dropped = (what, words) => [`${what}. Dropped: ${words}`,
  { short: 'Not saved. Your words were dropped.' }];
/** What follows the name of a text that can't be empty: with keys, and by touch. Either puts the old words back. */
export const EMPTY = ['Esc', 'tap outside'].map((way) => ` cannot be empty: type words, or ${way} to cancel.`);
/** The same with the name. @param {string} name @returns {Refusal} */
export const emptyText = (name) => [name + EMPTY[0], { short: 'Cannot be empty. Esc cancels.', keys: true,
  touch: name + EMPTY[1], tap: 'Cannot be empty. Tap outside to cancel.' }];
