// The page's own save and the host's read-only are two things. `readonly` is the host's, and no save sets or lifts it.
// `draft-saving` is the page's (standalone-shell.js): "save" while an edit is stored, "load" while the page
// first comes or is replaced. `readOnly` is true for both, which is how panels know that a save is on its way.

/** Whether the editor takes no step now. While an edit is stored the author's steps are taken at once, in the order
 * they are made, and the next save takes them.
 * @param {{ readOnly: boolean, hasAttribute: (name: string) => boolean,
 *   getAttribute: (name: string) => string | null }} el */
export const locked = (el) => el.readOnly
  && (el.hasAttribute('readonly') || el.getAttribute('draft-saving') !== 'save');

/** @param {string | null} contract the host's; without one it is 0.1 */
export const supports = (contract) => [null, '0.1', '0.2'].includes(contract);

/** Follows the host's lock, contract and choice of document.
 * @param {HTMLElement & { readOnly: boolean }} el @param {() => void} lock @param {() => void} sync */
export function watchLock(el, lock, sync) {
  const Observer = el.ownerDocument.defaultView?.MutationObserver;
  const watch = Observer && new Observer((changes) => {
    if (changes.some(({ attributeName }) => attributeName === 'doc-id' || attributeName === 'dataset')) sync();
    else if (locked(el)) lock();
    else if (changes.some(({ attributeName, oldValue }) => attributeName === 'readonly' || !supports(oldValue))) sync();
  });
  watch?.observe(el, { attributeOldValue: true, attributeFilter: ['readonly', 'contract', 'doc-id', 'dataset'] });
  return watch;
}

/** Said when the host has locked the page. */
export const NO_EDIT = 'This page can’t be edited now.';
/** Said of words that wait for that. */
export const LOCKED = `${NO_EDIT} The words are still here.`;
export const LOCKED_SHORT = 'Can’t be edited now. The words are here.';

/** Whether another page is on its way in this one's place. What is typed now would be lost with this page.
 * @param {{ getAttribute: (name: string) => string | null }} el */
export const replacing = (el) => el.getAttribute('draft-saving') === 'load';
const FORM = '[aria-label="Edit paragraph"][role=group]';
const BOXES = `[data-slot=agility-text], ${FORM} :is(textarea, input)`;

/** What is on its way, or nothing. While the page is replaced a text or a form that is open on the canvas takes no
 * words. It keeps those it has, and takes more if the page stays. @param {Element} el
 * @param {'save' | 'load' | ''} kind */
export function markSaving(el, kind) {
  const hold = kind === 'load';
  if (hold !== replacing(el)) {
    for (const box of el.querySelectorAll(BOXES)) /** @type {HTMLInputElement} */ (box).readOnly = hold;
    for (const button of el.querySelectorAll(`${FORM} :is(ui-button, ui-button [data-slot=button])`)) {
      button.toggleAttribute(button.localName === 'ui-button' ? 'disabled' : 'data-disabled', hold);
    }
  }
  if (!kind) el.removeAttribute('draft-saving');
  else if (el.getAttribute('draft-saving') !== kind) el.setAttribute('draft-saving', kind);
}
