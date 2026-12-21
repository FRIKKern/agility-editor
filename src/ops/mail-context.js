// The mail transform's inputs read as data: its refusal, the copy it makes of a section, a document or a schema, and
// the context it is given. Every read here is of an own data property, read once, so a getter never runs, a key only
// Object.prototype holds is unset, and a proxy that throws or is revoked is a MailTransformError, never what it threw.
// Built-ins are taken at load, so one replaced later, or a setter planted on a prototype, changes nothing here.
import { fieldPath, isFieldType } from '../model/binding.js';
import { copyData, isDataRecord } from '../model/intent.js';

/** @import { DocSchema, DocValues, FieldSchema } from '../model/binding.js' */
/** @import { Finding } from '../model/types.js' */
/** @typedef {{ doc?: DocValues, schema?: DocSchema }} BindingContext */

// Taken at load, so a built-in replaced later cannot change what an own data read returns or how a refusal is built.
const { getOwnPropertyDescriptor: ownDescriptor, hasOwn } = Object;
const { apply, defineProperty: defineOwn } = Reflect;
const { isArray } = Array;
const MapCtor = Map, mapHas = Map.prototype.has, mapSet = Map.prototype.set;

/** Sets `key` on `target` as an own data property, so a setter planted on a prototype never runs.
 * @param {object} target @param {string} key @param {unknown} value */
function own(target, key, value) {
  defineOwn(target, key, /** @type {PropertyDescriptor} */ ({ __proto__: null, value, writable: true,
    enumerable: true, configurable: true }));
}

export class MailTransformError extends Error {
  // A class field is defined, never assigned, so a setter planted for it on a prototype does not run either.
  /** @type {Finding} */ finding;
  /** @param {Finding} finding */
  constructor(finding) {
    super(`${finding.path}: ${finding.message}`);
    own(this, 'name', 'MailTransformError');
    own(this, 'finding', finding);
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

/** The context's own data property `key`, read once: undefined when it has none. A getter, or a proxy that throws or
 * is revoked, is refused at `context`. @param {object} context @param {string} key */
function slot(context, key) {
  /** @type {PropertyDescriptor | undefined} */ let entry;
  try {
    entry = ownDescriptor(context, key);
  } catch {
    refuse('mail-data', 'context', 'expected a context that can be read');
  }
  if (entry && !hasOwn(entry, 'value')) refuse('mail-data', 'context', 'expected doc and schema as data properties');
  return entry?.value;
}

/** The context's `doc` and `schema`, each read once as an own data property. Null or no context reads as none; a key
 * only Object.prototype holds is unset; a getter, or a proxy that throws or is revoked, is refused at `context`.
 * @param {unknown} context @returns {{ doc: unknown, schema: unknown }} */
function contextData(context) {
  if (context === null || (typeof context !== 'object' && typeof context !== 'function'))
    return { doc: {}, schema: { type: '', fields: [] } };
  const doc = slot(context, 'doc'), schema = slot(context, 'schema');
  return { doc: doc === undefined ? {} : doc, schema: schema === undefined ? { type: '', fields: [] } : schema };
}

/** @param {unknown} context */
export function bindingContext(context) {
  const read = contextData(context);
  return bindCopies(snapshot(read.doc, 'doc'), snapshot(read.schema, 'schema'));
}

/** Validate fresh JSON copies from either reader without applying a second reader's limits.
 * @param {unknown} values @param {unknown} definition */
export function bindCopies(values = {}, definition = { type: '', fields: [] }) {
  const doc = /** @type {DocValues} */ (values);
  const schema = /** @type {DocSchema} */ (definition);
  const list = isDataRecord(schema) ? field(schema, 'fields') : undefined;
  if (!isDataRecord(doc) || !isArray(list))
    refuse('mail-schema', 'schema', 'expected document values and a field schema');
  /** @type {Map<string, FieldSchema>} */ const fields = new MapCtor();
  // The list is a fresh copy, so its length and entries are own data; no iterator or Map method is looked up.
  for (let i = 0, count = /** @type {unknown[]} */ (list).length; i < count; i += 1) {
    const entry = /** @type {unknown[]} */ (list)[i], data = isDataRecord(entry) ? entry : undefined;
    // Each entry's own name, type, title and required, never one Object.prototype holds.
    const name = field(data, 'name'), type = field(data, 'type'), title = field(data, 'title');
    const required = field(data, 'required');
    if (typeof name !== 'string' || !fieldPath(name) || !isFieldType(type) || typeof title !== 'string' ||
      (required !== undefined && typeof required !== 'boolean') || apply(mapHas, fields, [name]))
      refuse('mail-schema', 'schema.fields', 'expected unique safe field names, types, titles and required flags');
    apply(mapSet, fields, [name, entry]);
  }
  return { doc, schema, fields };
}
