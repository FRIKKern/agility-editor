// The page's own save and the host's read-only are two things. `readonly` is the host's, and no save sets or lifts it.
// `draft-saving` is the page's (standalone-shell.js): "save" while an edit is stored, "load" while the page
// first comes or is replaced. `readOnly` is true for both, which is how panels know that a save is on its way.

import { formIn } from '../canvas/open-form.js';

/** A save lets the author keep writing unless the host or the contract locks the page.
 * @param {{ readOnly: boolean, supported?: boolean, getAttribute(name: string): string | null }} el */
export const locked = (el) => el.readOnly
  && (el.supported === false || el.getAttribute('readonly') !== null || el.getAttribute('draft-saving') !== 'save');

/** Said when the host has locked the page. */
export const NO_EDIT = 'This page can’t be edited now.';
/** Said of words that wait for that. */
export const LOCKED = `${NO_EDIT} The words are still here.`;
export const LOCKED_SHORT = 'Can’t be edited now. The words are here.';

/** Whether another page is on its way in this one's place. What is typed now would be lost with this page.
 * @param {{ getAttribute: (name: string) => string | null }} el */
export const replacing = (el) => el.getAttribute('draft-saving') === 'load';

/** Keep open words available to copy. @param {Element & { supported?: boolean }} el @param {boolean} [loading] */
export function holdWords(el, loading = replacing(el)) {
  const hold = loading || el.supported === false;
  const form = formIn(el)?.form;
  const boxes = [...el.querySelectorAll('[data-slot="agility-text"]')];
  if (form) boxes.push(...form.querySelectorAll('textarea, input'));
  for (const box of /** @type {(HTMLInputElement | HTMLTextAreaElement)[]} */ (boxes)) {
    if (box.readOnly !== hold) box.readOnly = hold;
  }
  for (const button of form?.querySelectorAll('ui-button, ui-button [data-slot=button]') ?? []) {
    button.toggleAttribute(button.localName === 'ui-button' ? 'disabled' : 'data-disabled', hold);
  }
}

/** What is on its way, or nothing. While the page is replaced a text or a form that is open on the canvas takes no
 * words. It keeps those it has, and takes more if the page stays. @param {Element} el
 * @param {'save' | 'load' | ''} kind */
export function markSaving(el, kind) {
  const hold = kind === 'load';
  if (hold !== replacing(el)) holdWords(el, hold);
  if (!kind) el.removeAttribute('draft-saving');
  else if (el.getAttribute('draft-saving') !== kind) el.setAttribute('draft-saving', kind);
}
