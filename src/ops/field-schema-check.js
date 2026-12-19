// The checks field-schema.js runs on a schema it has read as JSON (field-schema-read.js). Each reads the snapshot's
// own data only, so a key Object.prototype holds never supplies a bound, a flag or a type, and calls no built-in a
// page could replace but the Number members taken here at load.
import { acceptsFieldValue, fieldPath, isFieldType } from '../model/binding.js';
import { at, has, isList, isRecord, keys, push, table, text } from './field-schema-data.js';
import { BAD } from './field-schema-read.js';

const SavedNumber = Number, apply = Reflect.apply;
const isFinite = SavedNumber.isFinite, isSafeInteger = SavedNumber.isSafeInteger;

/** @typedef {import('../model/binding.js').FieldSchema['type']} FieldType */

/** A bound's own number, else `none`. @param {unknown} bounds @param {string} key @param {number} none */
const bound = (bounds, key, none) => {
  const n = at(bounds, key);
  return typeof n === 'number' ? n : none;
};

/** @param {unknown} type */
export const textType = (type) => type === 'string' || type === 'text';

/** @param {unknown} type @param {unknown} bounds */
function validBounds(type, bounds) {
  if (!isRecord(bounds)) return false;
  const names = keys(bounds);
  for (let i = 0; i < names.length; i++) {
    const key = names[i], n = bounds[key];
    const fits = type === 'number' ? (key === 'min' || key === 'max') && apply(isFinite, undefined, [n])
      : (textType(type) || type === 'url') && (key === 'minLength' || key === 'maxLength')
        && apply(isSafeInteger, undefined, [n]) && /** @type {number} */ (n) >= 0;
    if (!fits) return false;
  }
  return bound(bounds, 'min', -Infinity) <= bound(bounds, 'max', Infinity)
    && bound(bounds, 'minLength', 0) <= bound(bounds, 'maxLength', Infinity);
}

/** Whether a field's type and own bounds accept `value`. @param {unknown} field @param {unknown} value */
export function accepts(field, value) {
  const type = at(field, 'type'), bounds = at(field, 'constraints');
  if (!acceptsFieldValue(/** @type {FieldType} */ (type), value)) return false;
  if (typeof value === 'number') {
    return value >= bound(bounds, 'min', -Infinity) && value <= bound(bounds, 'max', Infinity);
  }
  return typeof value !== 'string'
    || value.length >= bound(bounds, 'minLength', 0) && value.length <= bound(bounds, 'maxLength', Infinity);
}

/** Whether `to` asks more of a value than `from`, by their own flags and bounds. @param {unknown} from
 * @param {unknown} to */
export function tighter(from, to) {
  const a = at(from, 'constraints'), b = at(to, 'constraints');
  return (at(to, 'required') && !at(from, 'required')) || bound(b, 'min', -Infinity) > bound(a, 'min', -Infinity)
    || bound(b, 'max', Infinity) < bound(a, 'max', Infinity) || bound(b, 'minLength', 0) > bound(a, 'minLength', 0)
    || bound(b, 'maxLength', Infinity) < bound(a, 'maxLength', Infinity);
}

/** Whether a proper prefix of `parts` is a field name. @param {string[]} parts @param {{ has: Function }} names */
function overlaps(parts, names) {
  let prefix = '';
  for (let i = 0; i + 1 < parts.length; i++) {
    prefix = i > 0 ? `${prefix}.${parts[i]}` : parts[i];
    if (names.has(prefix)) return true;
  }
  return false;
}

/** The findings on a schema snapshot; BAD is one that could not be read as JSON.
 * @param {unknown} schema @returns {import('../model/types.js').Finding[]} */
export function validateSnap(schema) {
  if (schema === BAD) return [{ code: 'schema-data', path: '', message: 'invalid JSON' }];
  const fields = at(schema, 'fields');
  if (!isRecord(schema) || !fieldPath(at(schema, 'type')) || !isList(fields))
    return [{ code: 'field-schema', path: '', message: 'invalid schema' }];
  /** @type {import('../model/types.js').Finding[]} */ const findings = [];
  /** @type {import('./field-schema-data.js').Table<true>} */ const names = table();
  /** @type {import('./field-schema-data.js').Table<true>} */ const seen = table();
  for (let index = 0; index < fields.length; index++) {
    const field = fields[index];
    /** @param {string} code @param {string} slot @param {string} message */
    const add = (code, slot, message) => push(findings, { code, path: `fields[${index}]${slot}`, message });
    if (!isRecord(field)) {
      add('field', '', 'invalid');
      continue;
    }
    const name = at(field, 'name'), type = at(field, 'type'), required = at(field, 'required');
    const constraints = at(field, 'constraints'), key = has(field, 'key') ? field.key : name;
    if (!fieldPath(name) || names.has(name)) add('field-name', '.name', 'invalid field name');
    if (!fieldPath(key) || seen.has(key)) add('field-key', '.key', 'invalid field key');
    names.set(name, true);
    seen.set(key, true);
    if (!isFieldType(type)) add('field-type', '.type', 'unsupported');
    if (typeof at(field, 'title') !== 'string') add('field-title', '.title', 'invalid title');
    if (required !== undefined && typeof required !== 'boolean') add('field-required', '.required', 'expected boolean');
    if (constraints !== undefined && !validBounds(type, constraints))
      add('field-constraints', '.constraints', 'invalid bounds');
    else if (has(field, 'default') && !accepts(field, field.default))
      add('field-default', '.default', 'invalid default');
  }
  for (let i = 0; i < names.order.length; i++) {
    const name = text(names.order[i]), parts = fieldPath(name);
    if (parts && overlaps(parts, names)) {
      push(findings, { code: 'field-overlap', path: 'fields', message: `overlapping path ${name}` });
    }
  }
  return findings;
}
