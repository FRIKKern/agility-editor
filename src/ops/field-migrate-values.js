// The values a field migration writes: coercions, splits and merges, worked on the copies field-migrate-read.js
// made, with every built-in taken at load. Records here have no prototype, and every loop is charged to the call.
import { acceptsFieldValue, fieldPath, isFieldType } from '../model/binding.js';
import { validateFieldSchema } from './field-schema.js';
import { OpRefused } from './place.js';
import { append, isRecord, own, put, refuse } from './field-migrate-read.js';

const apply = Reflect.apply, exec = RegExp.prototype.exec, trim = String.prototype.trim;
const lower = String.prototype.toLowerCase, indexOf = String.prototype.indexOf, slice = String.prototype.slice;
const isArray = Array.isArray, isFiniteNumber = Number.isFinite, hasOwn = Object.hasOwn, sameValue = Object.is;
const NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i, BOOLEAN = /^(?:true|false)$/i;

const MODE = { __proto__: null, string: 'text', text: 'text', number: 'value', boolean: 'value', url: 'link',
  image: 'media', portableDoc: 'rich' };
/** The binding mode a field type asks for, or undefined. @param {unknown} type @returns {string | undefined} */
export const modeOf = (type) => typeof type === 'string' && hasOwn(MODE, type) ? MODE[type] : undefined;

/** @typedef {import('./field-migrate-read.js').Reader} Reader */
/** @typedef {Record<string, unknown>} Data */
/** @typedef {{ field: Data | undefined, value: unknown }} Source */
/** @typedef {{ __proto__: null, rewrites: unknown[], conflicts: unknown[], coercions: unknown[],
 *   warnings: unknown[], unchanged: unknown[] }} Plan */
/** @returns {Plan} */
export const ledger = () => ({ __proto__: null, rewrites: [], conflicts: [], coercions: [], warnings: [],
  unchanged: [] });

/** @param {Reader} r @param {string} text @param {string} separator */
function split(r, text, separator) {
  const parts = [];
  for (let from = 0; ;) {
    r.charge(1);
    const at = apply(indexOf, text, [separator, from]);
    append(parts, apply(slice, text, [from, at < 0 ? text.length : at]));
    if (at < 0) return parts;
    from = at + separator.length;
  }
}
/** @param {Reader} r @param {unknown[]} list @param {number} from @param {string} separator */
function join(r, list, from, separator) {
  let text = '';
  for (let i = from; i < list.length; i++) {
    r.charge(1);
    text += i > from ? `${separator}${list[i]}` : `${list[i]}`;
  }
  return text;
}

/** @param {unknown} value @param {unknown} type */
function convert(value, type) {
  if (value == null || acceptsFieldValue(/** @type {never} */ (type), value)) return value;
  if (modeOf(type) === 'text' && (typeof value === 'number' || typeof value === 'boolean')) return `${value}`;
  if (typeof value !== 'string') return;
  const input = apply(trim, value, []);
  if (type === 'number' && apply(exec, NUMBER, [input]) !== null) {
    const n = +input;
    if (isFiniteNumber(n)) return n;
  }
  if (type === 'boolean' && apply(exec, BOOLEAN, [input]) !== null) return apply(lower, input, []) === 'true';
  if (type === 'portableDoc') return { __proto__: null, blocks: [{ __proto__: null, type: 'text', text: value }] };
}

/** @param {unknown} before @param {unknown} type @param {unknown} path @param {Plan} plan */
function coerce(before, type, path, plan) {
  const after = convert(before, type);
  if (before != null && after === undefined) refuse('field-coercion', path);
  if (sameValue(before, after)) append(plan.unchanged, path);
  else append(plan.coercions, { __proto__: null, field: path, before, after });
  if (typeof before === 'string' && modeOf(type) === 'value' && `${after}` !== before) {
    append(plan.warnings, { __proto__: null, field: path, code: 'spelling-loss' });
  }
  return after;
}

/** @param {unknown} name */
const text = (name) => ({ __proto__: null, name, type: 'string', title: name });

/** The fields and values a migration writes, as [field, value] pairs.
 * @param {Reader} r @param {Record<string, unknown>} op @param {Source[]} sources @param {Plan} plan
 * @returns {[Record<string, unknown>, unknown][]} */
export function outputs(r, op, sources, plan) {
  const source = sources[0].field, value = sources[0].value;
  const kind = op.op, from = op.from, to = op.to, separator = op.separator;
  if (kind === 'coerceFieldType') {
    const name = op.field, type = op.to;
    if (!isFieldType(type)) refuse('field-type', name);
    /** @type {Data} */ const field = { __proto__: null, title: name, name, ...source, type };
    if (op.constraints !== undefined) field.constraints = op.constraints;
    if (field.default !== undefined) field.default = coerce(field.default, type, `${name} (default)`, plan);
    return [[field, coerce(value, type, name, plan)]];
  }
  if (kind === 'renameField') return [[{ __proto__: null, ...source, name: to }, value]];
  if (kind === 'splitField') {
    const into = op.into, bindTo = op.bindTo;
    if (!isArray(into) || into.length < 2 || typeof separator !== 'string' || !separator
      || bindTo !== undefined && r.find(into, bindTo) < 0) refuse('field-split', from);
    if (value != null && typeof value !== 'string') refuse('field-type', from);
    const parts = value == null ? [] : split(r, /** @type {string} */ (value), separator), out = [];
    for (let i = 0; i < into.length; i++) {
      r.charge(1);
      const last = i === into.length - 1;
      append(out, [text(into[i]), value == null ? value : last ? join(r, parts, i, separator)
        : i < parts.length ? parts[i] : '']);
    }
    return out;
  }
  if (op.take !== undefined) {
    const index = r.find(/** @type {unknown[]} */ (from), op.take);
    if (index < 0) refuse('field-merge', op.take);
    const after = sources[index].value;
    for (let i = 0; i < sources.length; i++) {
      r.charge(1);
      const before = sources[i].value;
      if (i !== index && before !== undefined) {
        append(plan.conflicts, { __proto__: null, field: from[i], before, after });
      }
    }
    return [[{ __proto__: null, ...sources[index].field, name: to }, after]];
  }
  const kept = [];
  let blank;
  for (let i = 0; i < sources.length; i++) {
    r.charge(1);
    const item = sources[i].value;
    if (item != null) append(kept, item);
    else if (item === null) blank = null;
  }
  const glue = separator == null ? ' ' : separator;
  let texts = typeof glue === 'string';
  for (let i = 0; i < kept.length; i++) if (typeof kept[i] !== 'string') texts = false;
  if (!texts) refuse('field-merge', to);
  if (kept.length > 1) append(plan.warnings, { __proto__: null, field: to, code: 'boundary-loss' });
  return [[text(to), kept.length ? join(r, kept, 0, /** @type {string} */ (glue)) : blank]];
}

/** Whether `value` is a list of copied records, each charged. @param {Reader} r @param {unknown} value */
export function records(r, value) {
  if (!isArray(value)) return false;
  for (let i = 0; i < value.length; i++) {
    r.charge(1);
    if (!isRecord(value[i])) return false;
  }
  return true;
}

/** The schema field named `name` in our own list, or undefined. @param {Reader} r @param {unknown[]} list
 * @param {unknown} name @returns {Record<string, unknown> | undefined} */
export function fieldNamed(r, list, name) {
  for (let i = 0; i < list.length; i++) {
    r.charge(1);
    if (own(list[i], 'name') === name) return /** @type {Record<string, unknown>} */ (list[i]);
  }
}

/** @param {unknown} findings */
export function check(findings) {
  if (!isArray(findings) || findings.length === 0) return;
  const first = findings[0];
  throw new OpRefused(own(first, 'code'), own(first, 'message'), findings);
}

/** @param {unknown} schema @returns {Data[] | null} */
export function schemaFields(schema) {
  if (schema === undefined) return null;
  check(validateFieldSchema(/** @type {never} */ (schema)));
  const fields = own(schema, 'fields');
  if (!isArray(fields)) refuse('field-schema', 'schema');
  return fields;
}

/** @param {Reader} r @param {Data} parent @param {unknown} name @param {boolean} [create] */
export function slot(r, parent, name, create = false) {
  const parts = fieldPath(name);
  if (!parts) refuse('binding-path', 'field');
  for (let i = 0; i < parts.length - 1; i++) {
    r.charge(1);
    const part = parts[i];
    if (create && !hasOwn(parent, part)) put(parent, part, { __proto__: null });
    parent = own(parent, part);
    if (parent === undefined) return { __proto__: null, parent: undefined, key: undefined, value: undefined };
    if (!isRecord(parent)) refuse('field-path', name);
  }
  const key = parts[parts.length - 1];
  return { __proto__: null, parent, key, value: own(parent, key) };
}
