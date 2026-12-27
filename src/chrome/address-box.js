// A box for an address: puts https:// in front of a web address typed without it, and mailto: in front of an email
// address in a link, in the box, where the author sees it before it is checked and stored, and says so under the box.
// The rule is ../core/web-address.js.
import { completeAddress, MAIL_START, START } from '../core/web-address.js';

/** @typedef {HTMLInputElement | HTMLTextAreaElement} Box */
/** `typed` is what the author last typed: an address that was stored like that is left alone. `put` is what the note is
 * about, and `later` says it once a press has ended. @type {WeakMap<Box, { note: HTMLElement, typed: string | null,
 *   put: string, composing: boolean, pressing: boolean, later: (() => void) | null }>} */
const boxes = new WeakMap();
// A screen reader reads a status that was there before its words. Empty, it takes no room.
const EMPTY = 'position:absolute;margin:0';
const FULL = 'margin:0;font-size:0.8125rem;line-height:1.4;color:var(--ui-foreground)';

/** @param {Box} input @param {string} put the address the note is about, or '' to clear it */
function say(input, put) {
  const box = boxes.get(input);
  if (!box || box.put === put) return;
  box.put = put;
  box.note.style.cssText = put ? FULL : EMPTY;
  box.note.textContent = put && `Added ${put.startsWith(MAIL_START) ? MAIL_START : START} to the start: ${put}`;
}

/** Drops the note, and what was typed, once the box holds something else: Escape, Undo or another block filled it.
 * @param {Box} input */
export function syncAddressBox(input) {
  const box = boxes.get(input);
  if (box && box.typed !== input.value) box.typed = null;
  if (box?.put !== input.value) say(input, '');
}

/** Gets a box ready to complete and to speak. @param {Box} input */
export function prepareAddressBox(input) {
  if (boxes.has(input)) return;
  const note = input.ownerDocument.createElement('p');
  note.dataset.slot = 'agility-address-note';
  note.setAttribute('role', 'status');
  note.style.cssText = EMPTY;
  const box = { note, typed: input.value, put: '', composing: false, pressing: false, later: null };
  boxes.set(input, box);
  // Last, so the box's help text stays where it was. Edit paragraph's box has none, and no field around it.
  (input.closest('ui-field')?.querySelector('ui-field-error') ?? input.parentElement)?.after(note);
  input.addEventListener('input', () => { box.typed = input.value; syncAddressBox(input); });
  input.addEventListener('focus', () => say(input, ''));
  input.addEventListener('compositionstart', () => { box.composing = true; });
  input.addEventListener('compositionend', () => { box.composing = false; });
}

/** Completes the address the author typed in the box, if it needs it, and answers whether it did. The box hears it as
 * typing. @param {Box} input */
export function completeAddressBox(input) {
  const ready = boxes.has(input);
  prepareAddressBox(input);
  const box = boxes.get(input);
  if (input.readOnly || box.composing || box.typed !== input.value) return false;
  const address = completeAddress(input.name === 'src' ? 'src' : 'href', input.value);
  if (address === input.value) return false;
  input.value = address;
  input.dispatchEvent(new (input.ownerDocument.defaultView?.Event ?? Event)('input', { bubbles: true }));
  const tell = () => { if (input.value === address) say(input, address); };
  if (box.pressing) box.later = tell;
  else if (ready) tell();
  else setTimeout(tell, 100); // the status is there first
  return true;
}

/** Completes the address before a press outside `panel` is answered. A press on another block selects it, and applies
 * this one, before focus leaves the box. During any press the note waits: its line would move the pressed button away
 * from the pointer. @param {Box} input @param {string} panel */
export function watchAddressPresses(input, panel) {
  const doc = input.ownerDocument, box = boxes.get(input);
  const end = () => setTimeout(() => {
    const { later } = box;
    Object.assign(box, { pressing: false, later: null });
    later?.();
  });
  const press = (/** @type {Event} */ event) => {
    box.pressing = true;
    for (const type of ['pointerup', 'pointercancel']) doc.addEventListener(type, end, { once: true, capture: true });
    if (!input.closest(panel)?.contains(/** @type {Node} */ (event.target))) completeAddressBox(input);
  };
  input.addEventListener('focus', () => doc.addEventListener('pointerdown', press, true));
  input.addEventListener('blur', () => doc.removeEventListener('pointerdown', press, true));
}
