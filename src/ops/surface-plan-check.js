// The source half of the surface plan: the schema, the field values, the document's blocks and an artifact's field
// coverage, each checked on our own copies (surface-plan-read.js) with built-ins taken at load. Lists are walked by
// index, records keyed by text stand in for Set and Map, and every read and comparison counts against the call.
import { acceptsFieldValue, bindingFinding, fieldPath, isFieldType } from '../model/binding.js';
import { append, charge, isList, isRec, own, put, sorted } from './surface-plan-read.js';

const apply = Reflect.apply, hasOwn = Object.hasOwn, ownKeys = Reflect.ownKeys, trim = String.prototype.trim;

/** @typedef {import('./surface-plan-read.js').Reads} Reads */
/** @typedef {(code: string, path: string, message: string) => void} Report */
/** @typedef {{ blockId: string, field: string }} FieldRef */
/** @typedef {{ __proto__?: null, type: unknown, fields: Record<string, unknown>[] }} Schema */

/** Whether `value` is text with something besides white space. @param {unknown} value @returns {value is string} */
export const hasText = (value) => typeof value === 'string' && apply(trim, value, []).length > 0;

/** A fresh record with no prototype. @returns {Record<string, unknown>} */
export const record = () => /** @type {Record<string, unknown>} */ (/** @type {unknown} */ ({ __proto__: null }));

/** Whether our own record holds `key`. @param {Record<string, unknown>} map @param {string} key */
export const holds = (map, key) => apply(hasOwn, undefined, [map, key]);

/** A fresh ordinary field reference. @param {string} blockId @param {string} field @returns {FieldRef} */
export function fieldRef(blockId, field) {
  const ref = /** @type {FieldRef} */ (/** @type {unknown} */ ({}));
  put(ref, 'blockId', blockId);
  put(ref, 'field', field);
  return ref;
}

/** The key one reference is kept under: the ID's length first, so no two pairs share one. @param {FieldRef} ref */
const refKey = (ref) => `${ref.blockId.length}:${ref.blockId}${ref.field}`;

/** Whether `a` sorts before `b`: by block ID, then by field path. @param {FieldRef} a @param {FieldRef} b */
const refBefore = (a, b) => a.blockId < b.blockId || (a.blockId === b.blockId && a.field < b.field);

/** The value at a field path in our own copy of the values; a list or other value holds none.
 * @param {Reads} reads @param {unknown} values @param {string[]} parts */
function valueAt(reads, values, parts) {
  /** @type {unknown} */ let value = values;
  for (let i = 0; i < parts.length; i += 1) value = own(reads, value, parts[i]);
  return value;
}

/** The schema's valid fields, each named once; findings for the rest and for stored values that do not fit.
 * @param {Reads} reads @param {unknown} schema @param {unknown} values @param {Report} report @returns {Schema} */
export function checkSchema(reads, schema, values, report) {
  const fields = own(reads, schema, 'fields'), type = own(reads, schema, 'type');
  /** @type {Record<string, unknown>[]} */ const valid = [];
  if (!isRec(schema) || !hasText(type) || !isList(fields)) {
    report('field-schema', 'schema', 'A Document Field schema needs a type and an ordered field list');
    return { __proto__: null, type: 'page', fields: valid };
  }
  if (!isRec(values)) report('field-values', 'values', 'Document Field values must be a record');
  const seen = record();
  for (let index = 0; index < fields.length; index += 1) {
    const field = fields[index], path = `schema.fields[${index}]`;
    const name = own(reads, field, 'name'), kind = own(reads, field, 'type');
    const title = own(reads, field, 'title'), required = own(reads, field, 'required');
    const parts = fieldPath(name);
    if (!parts || !isFieldType(kind) || typeof title !== 'string'
        || (required !== undefined && typeof required !== 'boolean')) {
      report('field-schema', path, 'A field needs a safe path, supported type, title and valid required flag');
      continue;
    }
    const key = /** @type {string} */ (name);
    if (holds(seen, key)) {
      report('field-duplicate', path, `The schema already declares ${key}`);
      continue;
    }
    put(seen, key, true);
    const value = valueAt(reads, values, parts);
    if (value == null && required === true) {
      report('field-required', `values.${key}`, 'A required Document Field has no stored value');
    } else if (value != null && !acceptsFieldValue(/** @type {never} */ (kind), value)) {
      report('field-value', `values.${key}`, 'The stored value has the wrong Document Field type');
    }
    // Only what the binding check and the names read, so a wide field record is never copied once per block.
    const slim = record();
    put(slim, 'name', key);
    put(slim, 'type', kind);
    put(slim, 'title', title);
    append(valid, slim);
  }
  return { __proto__: null, type, fields: valid };
}

/** Whether the valid schema declares `name`. @param {Reads} reads @param {Schema} schema @param {unknown} name */
function declares(reads, schema, name) {
  for (let i = 0; i < schema.fields.length; i += 1) if (own(reads, schema.fields[i], 'name') === name) return true;
  return false;
}

/** The block's bound and referenced fields, sorted and each once. @param {Reads} reads
 * @param {Record<string, unknown>} block @param {Schema} schema @param {string} path @param {Report} report */
function blockFields(reads, block, schema, path, report) {
  /** @type {string[]} */ const names = [];
  const seen = record();
  const add = (/** @type {string} */ name) => {
    if (holds(seen, name)) return;
    put(seen, name, true);
    append(names, name);
  };
  charge(reads, schema.fields.length + 1); // bindingFinding scans the schema's fields once
  const issue = bindingFinding(/** @type {never} */ (block), /** @type {never} */ (schema), `${path}.binding`);
  const binding = own(reads, block, 'binding');
  if (issue) {
    report(/** @type {string} */ (own(reads, issue, 'code')), /** @type {string} */ (own(reads, issue, 'path')),
      /** @type {string} */ (own(reads, issue, 'message')));
  } else if (binding) add(/** @type {string} */ (own(reads, binding, 'field')));
  const refs = own(reads, own(reads, block, 'intent'), 'boundFieldRefs');
  if (refs !== undefined && !isList(refs)) {
    report('field-refs', `${path}.intent.boundFieldRefs`, 'Author intent needs a list of Document Field paths');
  }
  for (let index = 0; isList(refs) && index < refs.length; index += 1) {
    const field = refs[index];
    if (!fieldPath(field) || !declares(reads, schema, field)) {
      const at = `${path}.intent.boundFieldRefs[${index}]`;
      report('field-ref', at, 'The field reference must name a Document Field in the schema');
    } else add(/** @type {string} */ (field));
  }
  const order = sorted(reads, names, (a, b) => a < b);
  /** @type {FieldRef[]} */ const out = [];
  for (let i = 0; i < order.length; i += 1) append(out, fieldRef(/** @type {string} */ (block.id), order[i]));
  return out;
}

/** Every block's field references in document order, the blocks kept by ID for naming; a finding for each block
 * list that is none, each block with no unique ID and type, and a document with nothing to render.
 * @param {Reads} reads @param {unknown} doc @param {Schema} schema @param {Report} report
 * @param {Record<string, unknown>} byId @returns {FieldRef[]} */
export function sourceFields(reads, doc, schema, report, byId) {
  /** @type {FieldRef[]} */ const refs = [];
  let leaves = 0;
  /** @param {unknown} blocks @param {string} path */
  function visit(blocks, path) {
    if (!isList(blocks)) {
      report('block-list', path, 'An ordered block list is required');
      return;
    }
    for (let index = 0; index < blocks.length; index += 1) {
      const block = blocks[index], at = `${path}[${index}]`;
      const id = own(reads, block, 'id'), type = own(reads, block, 'type');
      if (!isRec(block) || !hasText(id) || !hasText(type) || holds(byId, id)) {
        report('block-identity', at, 'Each block needs a unique ID and a type');
        continue;
      }
      put(byId, id, block);
      const found = blockFields(reads, block, schema, at, report);
      for (let i = 0; i < found.length; i += 1) append(refs, found[i]);
      if (type === 'section') visit(own(reads, block, 'blocks'), `${at}.blocks`);
      else leaves += 1;
    }
  }
  visit(own(reads, doc, 'blocks'), 'doc.blocks');
  if (!leaves) report('empty-web', 'doc.blocks', 'The canonical Web document needs a renderable block');
  return refs;
}

/** Which expected references an artifact's coverage misses and which it adds, each with a finding.
 * @param {Reads} reads @param {readonly FieldRef[]} expected @param {unknown} actual @param {string} path
 * @param {Report} report @param {(id: string) => string} nameOf
 * @returns {{ missing: FieldRef[], unexpected: FieldRef[] }} */
export function checkCoverage(reads, expected, actual, path, report, nameOf) {
  const covered = record();
  if (actual !== undefined && !isList(actual)) {
    report('field-coverage', path, 'Field coverage must list block IDs and Document Field paths');
  }
  for (let index = 0; isList(actual) && index < actual.length; index += 1) {
    const ref = actual[index], blockId = own(reads, ref, 'blockId'), field = own(reads, ref, 'field');
    if (!isRec(ref) || !hasText(blockId) || typeof field !== 'string' || !fieldPath(field)) {
      report('field-coverage', `${path}[${index}]`, 'Coverage needs a block ID and a safe Document Field path');
      continue;
    }
    const entry = fieldRef(blockId, field);
    put(covered, refKey(entry), entry);
  }
  /** @type {FieldRef[]} */ const missing = [];
  for (let i = 0; i < expected.length; i += 1) {
    const key = refKey(expected[i]);
    if (holds(covered, key)) delete covered[key];
    else append(missing, fieldRef(expected[i].blockId, expected[i].field));
  }
  for (let i = 0; i < missing.length; i += 1) {
    report('field-missing', path, `“${nameOf(missing[i].blockId)}” needs coverage for ${missing[i].field}`);
  }
  const keys = apply(ownKeys, undefined, [covered]);
  /** @type {FieldRef[]} */ const left = [];
  for (let i = 0; i < keys.length; i += 1) append(left, covered[/** @type {string} */ (keys[i])]);
  const unexpected = sorted(reads, left, refBefore);
  for (let i = 0; i < unexpected.length; i += 1) {
    const { blockId, field } = unexpected[i];
    report('field-unexpected', path, `“${nameOf(blockId)}” introduces a reference to ${field}`);
  }
  return { missing, unexpected };
}
