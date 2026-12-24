import { completeAddressBox, prepareAddressBox, syncAddressBox, watchAddressPresses } from './address-box.js';
import { pressOver } from './block-inspector-press.js';

const PANEL = '[data-slot="agility-block-inspector"]';
// An address or link target error (Link URL, Image URL, a heading's Link target) waits until the author leaves the
// field, presses Enter or tries Apply, then follows each edit until it is right. An emptied field says so at once,
// like every required field.
const WAITS = ['href', 'src', 'anchor'];
const isAddress = (/** @type {{ name?: string }} */ input) => input.name === 'href' || input.name === 'src';
const SEEN = 'data-issue-seen';
export const reveal = (/** @type {Element} */ input) => input.setAttribute(SEEN, '');
// Apply takes a completed address as it is pressed: a longer address can move the button from under the pointer.
const applyNow = new WeakMap();
/** @param {ParentNode} panel */
export const revealIssues = (panel) => WAITS.forEach((name) =>
  panel.querySelectorAll(`[name="${name}"]`).forEach((/** @type {HTMLInputElement} */ input) => {
    if (isAddress(input) && completeAddressBox(input)) applyNow.get(input)?.();
    reveal(input);
  }));

/** Marks a field with its issue, or clears it; returns 1 if an issue shows. A pasted image's size shows `atOnce`.
 * @param {{ field: Element, input: HTMLInputElement | HTMLTextAreaElement, error: HTMLElement | null,
 *   key: string }} draft @param {string} issue @param {boolean} [atOnce] */
export function showIssue({ field, input, error, key }, issue, atOnce = false) {
  syncAddressBox(input);
  if (!issue) input.toggleAttribute(SEEN, false);
  const wait = !atOnce && WAITS.includes(key) && input.value && !input.hasAttribute(SEEN);
  const shown = wait ? '' : issue;
  if (error) {
    if (shown && error.textContent !== shown) error.textContent = shown;
    error.hidden = !shown;
  }
  field.toggleAttribute('invalid', Boolean(shown));
  input.toggleAttribute('data-invalid', Boolean(shown));
  return shown ? 1 : 0;
}

/** @param {Element | null} panel @param {Element | null} target */
function rememberField(panel, target) {
  const name = target?.getAttribute('name');
  if (!panel || !name) return () => null;
  const matches = () => [...panel.querySelectorAll('input[name], textarea[name]')]
    .filter((field) => field.getAttribute('name') === name);
  const index = matches().indexOf(target);
  return () => /** @type {HTMLElement | undefined} */ (matches()[index]);
}

/** @param {{ composing: Set<Element>, refresh: () => void, submit: (input: Element) => boolean,
 *   canBlur: () => boolean }} options */
export function watchInspectorInput({ composing, refresh, submit, canBlur }) {
  return (/** @type {HTMLInputElement | HTMLTextAreaElement} */ input) => {
    if (isAddress(input)) {
      prepareAddressBox(input);
      watchAddressPresses(input, PANEL);
      applyNow.set(input, () => canBlur() && submit(input));
    }
    input.addEventListener('compositionstart', () => { composing.add(input); refresh(); });
    input.addEventListener('compositionend', () => { composing.delete(input); refresh(); });
    input.addEventListener('blur', (/** @type {FocusEvent} */ event) => {
      // Window blur leaves the input active, so switching apps leaves its draft open.
      if (input.ownerDocument.activeElement === input) return;
      reveal(input);
      if (!canBlur() || input.readOnly || composing.size) return;
      // Leaving a list item for its row actions applies too: the List keeps its rows when its own edit returns.
      // A pointer press on one holds the apply until its click (inspector-rows.js).
      const next = /** @type {Element | null} */ (event.relatedTarget);
      if (next?.closest('[data-inspector-cancel], [data-inspector-hold]')) return;
      pressOver(input.ownerDocument, () => {
        if (!canBlur() || composing.size) return;
        if (isAddress(input)) completeAddressBox(input);
        const panel = input.closest(PANEL);
        const nextField = rememberField(panel, next);
        // Tab onto Apply applies, and focus stays on Apply, dimmed: nothing is left to apply. It never jumps on to
        // Delete block, where the Enter meant for Apply would delete the block.
        if (!submit(input)) return;
        if (next && !next.isConnected) nextField()?.focus();
      });
    });
    input.addEventListener('keydown', (/** @type {KeyboardEvent} */ event) => {
      if (event.key !== 'Enter' || input.readOnly) return;
      if (event.isComposing || event.keyCode === 229 || composing.size) return;
      // The Link URL textarea keeps pasted line breaks for validation, but Enter applies it like a single line.
      const multiline = input.getAttribute('data-slot') === 'textarea' && input.name !== 'href';
      // A row of a list or a form handles plain Enter itself: it applies, then opens the next (inspector-rows.js).
      if ((multiline || input.hasAttribute('data-inspector-row')) && !event.metaKey && !event.ctrlKey) return;
      event.preventDefault();
      if (isAddress(input)) completeAddressBox(input);
      reveal(input);
      const field = rememberField(input.closest(PANEL), input);
      if (submit(input) && !input.isConnected) field()?.focus();
    });
  };
}
