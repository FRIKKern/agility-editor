// What a block on the canvas says when a field fills it: its words are the field's, and aren't written there.
import { shortLabel } from '../model/block-name.js';
import { fieldTitle } from '../model/bound-display.js';
import { fieldGone, NO_LONGER } from '../model/missing-field.js';

/** @typedef {import('../model/types.js').Block} Block */

/** The same for a phone's line: the panel's form names the field. */
export const FILLED_SHORT = 'Filled from a field. See Details.';

/** Why `block` is read-only on the canvas, or '' when it is not. A field binding owns its block's words; the note
 * names the field by its title in `fields`, else by its path, and a field `fields` lacks in quotes, as Block content.
 * @param {Block | undefined} block @param {import('../model/bound-display.js').FieldTitles} [fields]
 * @param {boolean} [full] */
export function boundNote(block, fields, full = false) {
  const binding = block?.binding;
  if (binding === undefined || binding === null) return '';
  const field = typeof binding === 'object' ? /** @type {{ field?: unknown }} */ (binding).field : undefined;
  if (typeof field === 'string' && field && fieldGone(field, fields)) {
    return `Filled from “${field}”, ${NO_LONGER}. Stop filling this block to edit these words.`;
  }
  const name = typeof field === 'string' && field ? fieldTitle(field, fields) : 'a document field';
  const label = full || name === field ? name : shortLabel(name);
  return `Filled from ${label}: edit the field, not the canvas`;
}

/** @param {HTMLElement} node @param {Block} block @param {import('../model/bound-display.js').FieldTitles} [fields] */
export function applyBoundNote(node, block, fields) {
  const note = boundNote(block, fields);
  if (note) {
    node.title = boundNote(block, fields, true);
    node.setAttribute('aria-description', note);
  }
}
