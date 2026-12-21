// How a pasted block's document field binding is checked, renamed and fitted to the destination schema, on built-ins
// taken at load and on the clipboard's own copies (clipboard-read.js): every table here has no prototype, so a key a
// caller names never reaches Object.prototype, and the schema and field map are read once, as own data.
import { fieldPath } from '../model/binding.js';
import { ABSENT, field, has, invalid, isList, listOf, own, put } from './clipboard-read.js';

/** @typedef {Record<string, unknown>} Rec */
/** @typedef {{ call: import('./clipboard-read.js').Call, fieldMap: unknown, types: Rec | undefined,
 *   detachMissing: boolean }} Paste */

const apply = Reflect.apply, ownKeys = Reflect.ownKeys, isArray = Array.isArray;
const ABSENT_FIELD = 'the binding field is absent from the schema';
/** @type {Record<string, boolean>} */
const BINDING_KEYS = { __proto__: null, field: true, mode: true, fallback: true };
/** @type {Record<string, boolean>} */
const MODES = { __proto__: null, text: true, rich: true, media: true, link: true, value: true };
/** @type {Record<string, string>} */ const FIELD_MODES = { __proto__: null, string: 'text', text: 'text',
  portableDoc: 'rich', image: 'media', url: 'link', boolean: 'value', number: 'value' };
/** @type {Record<string, readonly string[]>} */ const BLOCK_MODES = { __proto__: null, heading: ['text'],
  text: ['text', 'rich'], paragraph: ['text', 'rich'], 'rich-text': ['rich', 'text'], image: ['media'],
  figure: ['media'], link: ['link'], button: ['link'] };

/** A record built here: an object that is no list. @param {unknown} value @returns {value is Rec} */
export const isRecord = (value) => value !== null && typeof value === 'object' && !apply(isArray, undefined, [value]);

/** A copy of a record built here, without `drop`. @param {Rec} record @param {string} [drop] @returns {Rec} */
function copyOf(record, drop) {
  /** @type {Rec} */ const next = {};
  const keys = /** @type {string[]} */ (apply(ownKeys, undefined, [record]));
  for (let i = 0; i < keys.length; i++) if (keys[i] !== drop) put(next, keys[i], record[keys[i]]);
  return next;
}

/** @param {Rec} record @param {string} key @param {unknown} value */
export function withKey(record, key, value) {
  const next = copyOf(record);
  put(next, key, value);
  return next;
}

/** @param {unknown} binding */
export function checkBinding(binding) {
  if (!isRecord(binding) || !fieldPath(own(binding, 'field'))) invalid('malformed document field binding');
  const keys = /** @type {string[]} */ (apply(ownKeys, undefined, [binding]));
  for (let i = 0; i < keys.length; i++) if (BINDING_KEYS[keys[i]] !== true) invalid('malformed document field binding');
  const mode = own(binding, 'mode');
  if ((has(binding, 'mode') && (typeof mode !== 'string' || MODES[mode] !== true))
    || (has(binding, 'fallback') && typeof own(binding, 'fallback') !== 'string'))
    invalid('malformed document field binding');
}

/** Why a binding does not fit the destination schema, if it does not. @param {Rec} block @param {Rec} binding
 * @param {Rec} types @returns {string | undefined} */
function bindingIssue(block, binding, types) {
  const name = own(binding, 'field');
  if (typeof name !== 'string' || !fieldPath(name)) return 'a binding needs a safe field path';
  if (!has(types, name)) return ABSENT_FIELD;
  const type = types[name], mode = typeof type === 'string' ? FIELD_MODES[type] : undefined;
  const allowed = BLOCK_MODES[/** @type {string} */ (own(block, 'type'))];
  let fits = !allowed;
  for (let i = 0; allowed && i < allowed.length; i++) if (allowed[i] === mode) fits = true;
  if (!mode || !fits || (has(binding, 'mode') && own(binding, 'mode') !== mode))
    return 'the field type and binding mode must fit the block';
}

/** The block without its binding, its fallback shown as the content its mode fills. @param {Rec} block
 * @param {Rec} binding */
function detach(block, binding) {
  const next = copyOf(block, 'binding'), content = own(binding, 'fallback');
  if (typeof content !== 'string') return next;
  put(next, 'content', content);
  const type = own(block, 'type'), modes = BLOCK_MODES[type === 'action' ? 'button' : /** @type {string} */ (type)];
  const mode = has(binding, 'mode') ? own(binding, 'mode') : modes?.[0];
  if (mode === 'text') {
    put(next, 'text', content);
    if (type === 'heading') put(next, 'heading', content);
  } else if (mode === 'rich') put(next, 'text', content);
  else if (mode === 'media') put(next, 'src', content);
  else if (mode === 'link') put(next, 'href', content);
  return next;
}

/** @param {Rec} block @param {Paste} paste @returns {Rec} */
export function pasteBinding(block, paste) {
  let binding = /** @type {Rec | undefined} */ (own(block, 'binding'));
  if (!binding) return block;
  const target = field(paste.call, paste.fieldMap, /** @type {string} */ (own(binding, 'field')),
    'unreadable field map');
  if (target !== ABSENT) {
    if (!fieldPath(target)) invalid('invalid destination field path');
    binding = withKey(binding, 'field', target);
    block = withKey(block, 'binding', binding);
  }
  if (!paste.types) return block;
  const issue = bindingIssue(block, binding, paste.types);
  if (!issue) return block;
  if (issue !== ABSENT_FIELD || !paste.detachMissing) invalid(issue);
  return detach(block, binding);
}

/** Each schema field's type by its name, the first of a name winning, read once as own data.
 * @param {import('./clipboard-read.js').Call} call @param {unknown} schema @returns {Rec} */
export function schemaTypes(call, schema) {
  const reason = 'unreadable destination schema', fields = field(call, schema, 'fields', reason);
  /** @type {Rec} */ const types = { __proto__: null };
  const list = isList(call, fields, reason) ? listOf(call, fields, reason) : [];
  for (let i = 0; i < list.length; i++) {
    const name = field(call, list[i], 'name', reason);
    if (typeof name !== 'string' || has(types, name)) continue;
    const type = field(call, list[i], 'type', reason);
    put(types, name, type === ABSENT ? undefined : type);
  }
  return types;
}
