// The page's own save and the host's read-only are two things. `readonly` is the host's, and no save sets or lifts it.
// `draft-saving` is the page's (standalone-shell.js): "save" while an edit is stored, "load" while the page
// first comes or is replaced. `readOnly` is true for both, which is how panels know that a save is on its way.

/** Whether the editor takes no step now. While an edit is stored the author's steps are taken at once, in the order
 * they are made, and the next save takes them.
 * @param {{ readOnly: boolean, hasAttribute: (name: string) => boolean,
 *   getAttribute: (name: string) => string | null }} el */
export const locked = (el) => el.readOnly
  && (el.hasAttribute('readonly') || el.getAttribute('draft-saving') !== 'save');

/** What is on its way, or nothing. @param {Element} el @param {'save' | 'load' | ''} kind */
export function markSaving(el, kind) {
  if (!kind) el.removeAttribute('draft-saving');
  else if (el.getAttribute('draft-saving') !== kind) el.setAttribute('draft-saving', kind);
}
