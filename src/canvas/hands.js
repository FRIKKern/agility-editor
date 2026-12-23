// What the author works with, a finger or keys, for every sentence that says how to go on. One place decides it.
import { ended } from '../core/app-reason.js';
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
  return [`Press ${key} in the text to retry.`, `${key} tries again.`];
}
/** A sentence, and what stands for it by touch and in little room (../chrome/said-fit.js).
 * @typedef {[text: string, how: { short: string, keys?: boolean, touch?: string, tap?: string, own?: string }]}
 *   Refusal */
/** Why a text isn't saved: the host said no to it; its page or its block is gone; it was to be
 * deleted, and something else was written meanwhile. */
export const REFUSED = 'the editor refused the edit', REPLACED = 'the page was replaced',
  DELETED = 'the block was deleted', CHANGED = 'the paragraph changed',
  TAKEN = 'another text was opened in its place', IN_FORM = 'the paragraph was opened in the form';
/** Why the host said no: in its own words, where it gave any. @param {string} [reason] */
export const refusedWith = (reason) => reason ? `${REFUSED}: ${reason}` : REFUSED;
/** A refused text is still in its box. In few words too it is named: another text can be open, or wait as this does.
 * @param {string} why @param {string} value @param {{ name: string, empty?: string, field?: string }} edit
 * @returns {Refusal} */
export function stillOpen(why, value, edit) {
  const kept = `${edit.name} not saved: ${ended(why)} The words stay in the box. `;
  // What the app itself says is never left out. It can take a line more: it may be all the author has to go on.
  const own = why.startsWith(`${REFUSED}: `) ? why.slice(REFUSED.length + 2) : '', said = own ? `: ${ended(own)}` : '.';
  const few = `${/“.*”/.exec(edit.name)?.[0] ?? edit.name} not saved${said} `;
  const [[keys, short], [touch, tap]] = [toRetry(false, value, edit), toRetry(true, value, edit)];
  return [kept + keys, { short: few + short, keys: true, touch: kept + touch, tap: few + tap, own: own && `: ${own}` }];
}
/** What follows the name of a text that can't be empty: with keys, and by touch. Either puts the old words back. */
export const EMPTY = ['Esc', 'tap outside'].map((way) => ` cannot be empty: type words, or ${way} to cancel.`);
/** The same with the name. @param {string} name @returns {Refusal} */
export const emptyText = (name) => [name + EMPTY[0], { short: 'Cannot be empty. Esc cancels.', keys: true,
  touch: name + EMPTY[1], tap: 'Cannot be empty. Tap outside to cancel.' }];
