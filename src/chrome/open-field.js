// Takes an author to a block, and on to the field that has to be changed, where the app has the block's panel.
import { shortLabel } from '../model/short-label.js';

/** @typedef {{ id: string, name: string, field?: string }} Goal */

/** @param {any} editor a <bp-agility> @param {Goal} goal @returns {boolean} whether the block is on the page */
export function openField(editor, { id, name, field }) {
  if (!editor.focusBlock?.(id)) return false;
  const Event = editor.ownerDocument.defaultView?.CustomEvent;
  // The panel answers it (block-inspector-keyboard.js), as it answers Enter on a block. Without one, focus stays.
  if (field && Event) editor.dispatchEvent(new Event('bp-agility:edit-block',
    { bubbles: true, cancelable: true, detail: { id, label: shortLabel(name), field } }));
  return true;
}
