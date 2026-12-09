// What the dev server's PUT /api/draft may store: a section and the document field list saved beside it.
import { docFields, fieldsError } from '../../src/model/doc-fields.js';
import { validateSection } from '../../src/model/place.js';

/** Why a section cannot be the draft's, or undefined when it can. */
export function sectionError(section) {
  const validId = (id) => typeof id === 'string' && id.trim() && !Object.hasOwn(Object.prototype, id);
  if (!validId(section?.id)) return 'The section needs an ID.';
  if (!Array.isArray(section.blocks)) return 'Blocks must be a list.';
  const ids = section.blocks.map((block) => block?.id);
  if (!ids.every(validId) || new Set(ids).size !== ids.length) return 'Blocks need unique IDs.';
  return validateSection(section)[0]?.message;
}

/**
 * The section and fields a PUT body asks to store, or the error that refuses it. The body is `{ section, fields?,
 * rev? }` or a bare section; one without `fields` keeps the stored list. The list stored is read against the section,
 * so a bound block's field is always in it.
 * @param {any} body @param {import('../../src/model/doc-fields.js').DocField[]} stored
 */
export function readDraftBody(body, stored) {
  const section = body?.section ?? body;
  const fields = body?.section && body.fields !== undefined ? body.fields : stored;
  const error = sectionError(section) || fieldsError(fields);
  return error ? { error } : { section, fields: docFields(fields, section) };
}
