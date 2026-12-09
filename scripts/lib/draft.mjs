// What the dev server's PUT /api/draft may store: a section and the document field list saved beside it.
import { bindingFinding } from '../../src/model/binding.js';
import { docFields, fieldsError, MAX_DOC_FIELDS, TOO_MANY_FIELDS } from '../../src/model/doc-fields.js';
import { DRAFT_TOO_LARGE, MAX_DRAFT_BYTES } from '../../src/model/draft-size.js';
import { validateSection } from '../../src/model/place.js';

const MAX_DRAIN_BYTES = 2 * MAX_DRAFT_BYTES;
const BODY_TOO_LARGE = { status: 413, error: DRAFT_TOO_LARGE };

/**
 * Reads one bounded JSON body, including when its length is unknown.
 * @param {import('node:http').IncomingMessage} req
 */
export async function readDraftJson(req) {
  let oversized = Number(req.headers['content-length']) > MAX_DRAFT_BYTES;
  try {
    const chunks = [];
    let bytes = 0;
    // Let modestly oversized uploads finish so closing the socket does not reset Chrome's response.
    for await (const chunk of req.iterator({ destroyOnReturn: false })) {
      bytes += chunk.length;
      if (bytes > MAX_DRAIN_BYTES) return BODY_TOO_LARGE;
      if (bytes > MAX_DRAFT_BYTES) oversized = true;
      if (oversized) chunks.length = 0;
      else chunks.push(chunk);
    }
    if (oversized) return BODY_TOO_LARGE;
    return { body: JSON.parse(Buffer.concat(chunks).toString()) };
  } catch {
    return { status: 400, error: 'Invalid JSON.' };
  }
}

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
 * rev? }` or a bare section; one without `fields` keeps the stored list. Safe missing fields are recovered, and a
 * binding that does not fit the resulting list refuses the whole save.
 * @param {any} body @param {import('../../src/model/doc-fields.js').DocField[]} stored
 */
export function readDraftBody(body, stored) {
  const section = body?.section ?? body;
  const input = body?.section && body.fields !== undefined ? body.fields : stored;
  const error = sectionError(section) || fieldsError(input);
  if (error) return { error };
  const fields = docFields(input, section);
  if (fields.length > MAX_DOC_FIELDS) return { error: TOO_MANY_FIELDS };
  const byName = new Map(fields.map((field) => [field.name, field]));
  for (const block of section.blocks) {
    if (block.binding === undefined) continue;
    const field = byName.get(block.binding?.field);
    const finding = bindingFinding(block, { type: 'document', fields: field ? [field] : [] }, 'binding');
    if (finding) return { error: `Block "${block.id}" has an invalid binding (${finding.message}).` };
  }
  return { section, fields };
}
