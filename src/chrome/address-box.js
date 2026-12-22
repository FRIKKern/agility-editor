// A box for an address: puts https:// in front of a web address typed without it, in the box, where the author sees it
// before it is checked and stored, and says so under the box. The rule is ../core/web-address.js.
import { completeAddress, START } from '../core/web-address.js';

/** @typedef {HTMLInputElement | HTMLTextAreaElement} Box */
/** `typed` is what the author last typed: an address that was stored like that is left alone. `put` is what the note is
 * about. @type {WeakMap<Box, { note: HTMLElement, typed: string, put: string, composing: boolean }>} */
const boxes = new WeakMap();
// A screen reader reads a status that was there before its words. Empty, it takes no room.
const EMPTY = 'position:absolute;margin:0', FULL = 'margin:0;color:var(--ui-foreground)';

/** @param {Box} input @param {string} put the address the note is about, or '' to clear it */
function say(input, put) {
  const box = boxes.get(input);
  if (!box || box.put === put) return;
  box.put = put;
  box.note.style.cssText = put ? FULL : EMPTY;
  box.note.textContent = put && `Added ${START} to the start: ${put}`;
}

/** Drops the note once the box holds something else. @param {Box} input */
export const syncAddressBox = (input) => { if (boxes.get(input)?.put !== input.value) say(input, ''); };

/** Gets a box ready to complete and to speak. @param {Box} input */
export function prepareAddressBox(input) {
  if (boxes.has(input)) return;
  const note = input.ownerDocument.createElement('p');
  note.dataset.slot = 'agility-address-note';
  note.setAttribute('role', 'status');
  note.style.cssText = EMPTY;
  const box = { note, typed: input.value, put: '', composing: false };
  boxes.set(input, box);
  input.parentElement?.after(note);
  input.addEventListener('input', () => { box.typed = input.value; syncAddressBox(input); });
  input.addEventListener('focus', () => say(input, ''));
  input.addEventListener('compositionstart', () => { box.composing = true; });
  input.addEventListener('compositionend', () => { box.composing = false; });
}

/** Completes the address the author typed in the box, if it needs it. The box hears it as typing. @param {Box} input */
export function completeAddressBox(input) {
  const ready = boxes.has(input);
  prepareAddressBox(input);
  const box = boxes.get(input);
  if (input.readOnly || box.composing || box.typed !== input.value) return;
  const address = completeAddress(input.name === 'src' ? 'src' : 'href', input.value);
  if (address === input.value) return;
  input.value = address;
  input.dispatchEvent(new (input.ownerDocument.defaultView?.Event ?? Event)('input', { bubbles: true }));
  if (ready) say(input, address);
  else setTimeout(() => { if (input.value === address) say(input, address); }, 100); // the status is there first
}

/** Completes the address before a press outside `panel` is answered. A press on another block selects it, and applies
 * this one, before focus leaves the box. @param {Box} input @param {string} panel */
export function completeOnPressOutside(input, panel) {
  const doc = input.ownerDocument;
  const press = (/** @type {Event} */ event) => {
    if (!input.closest(panel)?.contains(/** @type {Node} */ (event.target))) completeAddressBox(input);
  };
  input.addEventListener('focus', () => doc.addEventListener('pointerdown', press, true));
  input.addEventListener('blur', () => doc.removeEventListener('pointerdown', press, true));
}
