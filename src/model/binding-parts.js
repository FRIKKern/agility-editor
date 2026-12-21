// The parts binding.js reads a binding by: a field path, a doc's live value, a block's binding, a schema field and
// what a field type accepts. Each takes the call's own reader, so every object is read once per call as own data.
// Every String, Array, RegExp, Set, Map, Number and URL member is taken at load, so a page that replaces one cannot
// make an unsafe path pass or a safe one fail.
/** @typedef {import('./binding.js').FieldSchema} FieldSchema */
/** @typedef {import('./types.js').Finding} Finding */
/** @typedef {import('./binding-read.js').Data} Data */
/** @typedef {ReturnType<typeof import('./binding-read.js').reader>} Reader */
/** @typedef {{ field: unknown, mode: unknown, fallback: unknown }} ReadBinding */

import { at, bare, MISSING, push } from './binding-read.js';

const apply = Reflect.apply, isArray = Array.isArray, isFinite = Number.isFinite;
const exec = RegExp.prototype.exec, indexOf = String.prototype.indexOf, slice = String.prototype.slice;
// A host without URL (a bare script context) accepts only relative links.
const trim = String.prototype.trim, SavedURL = typeof URL === 'function' ? URL : undefined;
const canParse = SavedURL?.canParse;
const setHas = Set.prototype.has, mapHas = Map.prototype.has, mapGet = Map.prototype.get;
const SEGMENT = /^[a-zA-Z_][a-zA-Z0-9_-]*$/, SPACE = /[\s\\]/, RELATIVE = /^(?:\/|#|\?|\.\.?\/)/;
const ABSOLUTE = /^(?:https?:\/\/|mailto:|tel:)/i;
const UNSAFE = new Set(['__proto__', 'constructor', 'prototype']);
const FIELD_MODES = new Map([
  ['string', 'text'], ['text', 'text'], ['portableDoc', 'rich'], ['image', 'media'],
  ['url', 'link'], ['boolean', 'value'], ['number', 'value'],
]);
const BLOCK_MODES = new Map([
  ['heading', bare(['text'])], ['text', bare(['text', 'rich'])], ['paragraph', bare(['text', 'rich'])],
  ['rich-text', bare(['rich', 'text'])], ['image', bare(['media'])], ['figure', bare(['media'])],
  ['link', bare(['link'])], ['button', bare(['link'])],
]);
const NO_MODES = bare([]);

/** @param {unknown} field @returns {string[] | undefined} */
export function fieldPath(field) {
  if (typeof field !== 'string') return;
  /** @type {string[]} */ const parts = [];
  for (let from = 0; ;) {
    const dot = apply(indexOf, field, ['.', from]);
    const part = apply(slice, field, [from, dot < 0 ? field.length : dot]);
    if (apply(exec, SEGMENT, [part]) === null || apply(setHas, UNSAFE, [part])) return;
    // Defined, not assigned, so an index setter on Array.prototype never sees a part.
    push(parts, part);
    if (dot < 0) return parts;
    from = dot + 1;
  }
}

/** A revoked proxy, on which Array.isArray throws, is no record, and a callable never is.
 * @param {unknown} value @returns {value is Record<string, unknown>} */
export function isRecord(value) {
  try {
    return value !== null && typeof value === 'object' && !apply(isArray, undefined, [value]);
  } catch {
    return false;
  }
}

/** The own value at `key`, or undefined. @param {Data | null} data @param {string} key */
export function value(data, key) {
  const found = at(data, key);
  return found === MISSING ? undefined : found;
}

/** A path's live value in the doc, through records only; each step visited one level deeper.
 * @param {Reader} read @param {unknown} doc @param {string[] | undefined} path */
export function readField(read, doc, path) {
  if (!path) return;
  let found = doc;
  for (let i = 0; i < path.length; i++) {
    // The memo is asked first: a proxy revoked after its first read keeps the data read then.
    const next = at(read.record(found, i), path[i]);
    if (next === MISSING) return;
    found = next;
  }
  read.visit(path.length);
  return found;
}

/** The binding in a block's own data, each part read once; undefined when the block has none. A binding there that
 * cannot be read as data, or a block a trap makes unreadable, has no parts, so its path is refused.
 * @param {Reader} read @param {Data | null} block @param {number} depth @returns {ReadBinding | undefined} */
export function readBinding(read, block, depth) {
  const own = block === null ? undefined : at(block, 'binding');
  if (own === MISSING) return;
  // An own `undefined` is a value read, so it is charged like any other.
  if (block !== null && own === undefined) return void read.visit(depth + 1);
  const binding = block === null ? null : read.record(own, depth + 1);
  const part = (/** @type {string} */ key) => (read.visit(depth + 2), value(binding, key));
  return /** @type {ReadBinding} */ ({ __proto__: null, field: part('field'), mode: part('mode'),
    fallback: part('fallback') });
}

/** The schema field named exactly `name`, its type read once; none when the schema cannot be read.
 * @param {Reader} read @param {unknown} schema @param {string} name @returns {{ type: unknown } | undefined} */
function schemaField(read, schema, name) {
  // Only shown slots are fields: a hole or a hidden slot is skipped, and the slots after it still count.
  const fields = read.shown(value(read.record(schema, 0), 'fields'), 1);
  if (fields === null) return;
  for (let i = 0; i < fields.keys.length; i++) {
    const field = read.record(fields.values[fields.keys[i]], 2);
    read.visit(3);
    if (value(field, 'name') !== name) continue;
    read.visit(3);
    return /** @type {{ type: unknown }} */ ({ __proto__: null, type: value(field, 'type') });
  }
}

/** The type in a block's own data: the only one its modes are looked up by. @param {Data | null} block */
export function blockType(block) {
  const type = value(block, 'type');
  return typeof type === 'string' ? type : '';
}

/** A block type's modes, a list of our own. @param {string} type @returns {string[]} */
export const blockModes = (type) => apply(mapGet, BLOCK_MODES, [type]) ?? NO_MODES;

/** The first of a list of our own, bounds-checked so Array.prototype never supplies it. @param {string[]} list */
export const first = (list) => list.length > 0 ? list[0] : undefined;

/** @param {unknown} type @returns {type is FieldSchema['type']} */
export function isFieldType(type) {
  return typeof type === 'string' && apply(mapHas, FIELD_MODES, [type]);
}

/** @param {unknown} url */
function isUrl(url) {
  return typeof url === 'string' && apply(trim, url, []) === url && apply(exec, SPACE, [url]) === null
    && (apply(exec, RELATIVE, [url]) !== null || (apply(exec, ABSOLUTE, [url]) !== null
      && typeof canParse === 'function' && apply(canParse, SavedURL, [url])));
}

/** Whether a live value, already visited at `depth`, fits a field type.
 * @param {Reader} read @param {FieldSchema['type']} type @param {unknown} live @param {number} depth */
export function accepts(read, type, live, depth) {
  const data = () => read.record(live, depth);
  switch (type) {
    case 'string':
    case 'text': return typeof live === 'string';
    case 'url': return isUrl(live);
    case 'image': {
      const own = typeof live === 'string' ? null : data();
      // `src` and `alt` sit one level under the image: each is visited there, so the depth cap holds for them too.
      const part = (/** @type {string} */ key) => own === null ? undefined : (read.visit(depth + 1), value(own, key));
      const src = typeof live === 'string' ? live : part('src'), alt = part('alt');
      const text = typeof src === 'string' && apply(trim, src, []).length > 0;
      return text && (alt === undefined || typeof alt === 'string');
    }
    // Any list is blocks, holes included, as Array.isArray reads it.
    case 'portableDoc': return read.shown(value(data(), 'blocks'), depth + 1) !== null;
    case 'boolean': return typeof live === 'boolean';
    case 'number': return typeof live === 'number' && apply(isFinite, undefined, [live]);
    default: return false;
  }
}

/** A finding as a plain record. @param {string} code @param {string} path @param {string} message
 * @returns {Finding} */
export const finding = (code, path, message) => /** @type {Finding} */ ({ code, path, message });

/** @typedef {{ finding: Finding | undefined, parts: string[] | undefined, type: string | undefined }} Checked */
/** @param {Finding | undefined} found @param {string[]} [parts] @param {string} [type] @returns {Checked} */
const checked = (found, parts, type) => /** @type {Checked} */ ({ __proto__: null, finding: found, parts, type });

/** The finding, or the path and type of a binding that fits; all three are always the result's own.
 * @param {Reader} read @param {Data | null} block the block's own data @param {unknown} schema
 * @param {string} path @param {number} depth @returns {Checked} */
export function checkBinding(read, block, schema, path, depth) {
  const binding = readBinding(read, block, depth);
  if (!binding) return checked(undefined);
  const parts = fieldPath(binding.field), field = `${path}.field`;
  if (!parts) return checked(finding('binding-path', field, 'a binding needs a safe field path'));
  const entry = schemaField(read, schema, /** @type {string} */ (binding.field));
  if (!entry) return checked(finding('binding-field', field, 'the binding field is absent from the schema'));
  const type = isFieldType(entry.type) ? entry.type : undefined;
  const mode = type && apply(mapGet, FIELD_MODES, [type]);
  const allowed = apply(mapGet, BLOCK_MODES, [blockType(block)]);
  let fits = allowed === undefined;
  for (let i = 0; allowed !== undefined && i < allowed.length; i++) if (allowed[i] === mode) fits = true;
  if (!type || !mode || !fits || (binding.mode !== undefined && binding.mode !== mode))
    return checked(finding('binding-type', path, 'the field type and binding mode must fit the block'));
  if (binding.fallback !== undefined && typeof binding.fallback !== 'string')
    return checked(finding('binding-fallback', `${path}.fallback`, 'the binding fallback must be a string'));
  return checked(undefined, parts, type);
}

/** A caller's path as text: anything else, a record with no prototype included, is no path. @param {unknown} path */
export const pathOf = (path) => typeof path === 'string' ? path : '';
