// The mail transform's inputs read as data: its refusal, the copy it makes of a section, a document or a schema, and
// the context it is given. Every read here is of an own data property, read once, so a getter never runs, a key only
// Object.prototype holds is unset, and a proxy that throws or is revoked is a MailTransformError, never what it threw.
import { fieldPath, isFieldType } from '../model/binding.js';
import { copyData, isDataRecord } from '../model/intent.js';

/** @import { DocSchema, DocValues, FieldSchema } from '../model/binding.js' */
/** @import { Finding } from '../model/types.js' */
/** @typedef {{ doc?: DocValues, schema?: DocSchema }} BindingContext */

export class MailTransformError extends Error {
  /** @param {Finding} finding */
  constructor(finding) {
    super(`${finding.path}: ${finding.message}`);
    this.name = 'MailTransformError';
    this.finding = finding;
  }
}

/** @param {string} code @param {string} path @param {string} message @returns {never} */
export function refuse(code, path, message) {
  throw new MailTransformError({ code, path, message });
}

/** A copy of `value` as JSON data, or a mail-data refusal. copyData throws a fresh TypeError, never what a trap threw,
 * for a proxy it cannot read; that is refused here too, so a hostile value is a MailTransformError like any other.
 * @param {unknown} value @param {string} path */
export function snapshot(value, path) {
  try {
    return copyData(value, path, (at, message) => refuse('mail-data', at, message));
  } catch (error) {
    if (error instanceof MailTransformError) throw error;
    refuse('mail-data', path, 'expected JSON data that can be read');
  }
}

// Taken at load, so a built-in replaced later cannot change what an own data read returns.
const { getOwnPropertyDescriptor: ownDescriptor, hasOwn } = Object;

/** `record`'s own data property `key`, read from its descriptor, so no getter runs. A key only Object.prototype
 * holds, a getter, a value that is not an object, or a proxy that throws reads as undefined.
 * @template R @template {string} K @param {R} record @param {K} key
 * @returns {(K extends keyof R ? R[K] : unknown) | undefined} */
export function field(record, key) {
  if (record === null || typeof record !== 'object') return undefined;
  try {
    const entry = ownDescriptor(record, key);
    return entry && hasOwn(entry, 'value') ? entry.value : undefined;
  } catch { return undefined; }
}

/** The context's `doc` and `schema`, each read once as an own data property. Null or no context reads as none; a key
 * only Object.prototype holds is unset; a getter, or a proxy that throws or is revoked, is refused at `context`.
 * @param {unknown} context @returns {{ doc: unknown, schema: unknown }} */
function contextData(context) {
  if (context === null || (typeof context !== 'object' && typeof context !== 'function'))
    return { doc: {}, schema: { type: '', fields: [] } };
  /** @type {(PropertyDescriptor | undefined)[]} */ let slots = [];
  try {
    slots = ['doc', 'schema'].map((key) => Object.getOwnPropertyDescriptor(context, key));
  } catch {
    refuse('mail-data', 'context', 'expected a context that can be read');
  }
  if (slots.some((slot) => slot && !Object.hasOwn(slot, 'value')))
    refuse('mail-data', 'context', 'expected doc and schema as data properties');
  const [doc, schema] = slots.map((slot) => slot?.value);
  return { doc: doc === undefined ? {} : doc, schema: schema === undefined ? { type: '', fields: [] } : schema };
}

/** @param {unknown} context */
export function bindingContext(context) {
  const read = contextData(context);
  const doc = /** @type {DocValues} */ (snapshot(read.doc, 'doc'));
  const schema = /** @type {DocSchema} */ (snapshot(read.schema, 'schema'));
  const list = isDataRecord(schema) ? field(schema, 'fields') : undefined;
  if (!isDataRecord(doc) || !Array.isArray(list))
    refuse('mail-schema', 'schema', 'expected document values and a field schema');
  /** @type {Map<string, FieldSchema>} */ const fields = new Map();
  for (const entry of list) {
    // Each entry's own name, type, title and required, never one Object.prototype holds.
    const [name, type, title, required] = ['name', 'type', 'title', 'required']
      .map((key) => isDataRecord(entry) ? field(entry, key) : undefined);
    if (typeof name !== 'string' || !fieldPath(name) || !isFieldType(type) || typeof title !== 'string' ||
      (required !== undefined && typeof required !== 'boolean') || fields.has(name))
      refuse('mail-schema', 'schema.fields', 'expected unique safe field names, types, titles and required flags');
    fields.set(name, entry);
  }
  return { doc, schema, fields };
}
