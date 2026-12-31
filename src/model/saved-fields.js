// Which document fields the draft has once a save is stored. The server keeps these (scripts/lib/draft.mjs), and the
// page asks the same when it has to tell its own save from somebody else's (../chrome/standalone-request.js).
import { docFields } from './doc-fields.js';

/** @typedef {import('./doc-fields.js').DocField} DocField */
/** @typedef {{ blocks?: unknown } | null | undefined} Section */

/** Before replacing the open page or writing a draft, check that the panel can keep all the fields.
 * @param {unknown} fields */
export function fieldCopyError(fields) {
  try { docFields(fields, null, true); } catch (error) { return error.message; }
  return '';
}

/** The list a save asks for, tidied, with the bound fields it lacks. One that the draft had, listed or bound, or that
 * is named in `missing`, stays out when the list leaves it out. A save without a list keeps the stored one.
 * @param {{ section: Section, fields?: unknown, missing?: unknown }} sent
 * @param {{ section?: Section, fields?: unknown }} stored what it is saved on top of
 * @returns {{ fields: DocField[], had: Set<unknown> }} `had`: the fields that would stay out */
export function savedFields({ section, fields, missing }, stored) {
  const input = fields === undefined ? stored.fields : fields;
  const listed = new Set(docFields(input, null).map(({ name }) => name));
  // `missing`: bound fields the list leaves out on purpose, as an Undo of Stop filling one the draft had lost.
  const kept = Array.isArray(missing) ? missing : [];
  const had = new Set(fields === undefined ? []
    : [...docFields(stored.fields, stored.section).map(({ name }) => name), ...kept]);
  return { had, fields: docFields(input, section).filter(({ name }) => listed.has(name) || !had.has(name)) };
}
