// The document fields a "+ Block" template adds (the form group's title and instructions), for a host that keeps the
// draft's field list (the standalone shell's `setFields`). The new fields join that list before the insertion is
// applied, so the save it starts carries them, and the list goes back as it was when the insertion is refused.
import { docFields } from '../model/doc-fields.js';

/** @typedef {import('../model/doc-fields.js').DocField} DocField */
/** @typedef {import('./block-palette.js').Insertion} Insertion */

/**
 * The draft's field list as the binding panel reads it: the saved fields, then any field a bound block needs.
 * @param {{ fields?: DocField[] } | undefined} draft @param {unknown} section @returns {DocField[]}
 */
export function draftFields(draft, section) {
  return docFields(draft?.fields, /** @type {any} */ (section));
}

/**
 * `fields` and then each field the insertion adds, as `{ name, title, type }`.
 * @param {DocField[]} fields @param {Insertion} insertion @returns {DocField[]}
 */
export function withTemplateFields(fields, { state, fieldNames }) {
  const added = state.schema.fields.filter(({ name }) => fieldNames.includes(name));
  return [...fields, ...added.map(({ name, title, type }) => ({ name, title, type }))];
}
