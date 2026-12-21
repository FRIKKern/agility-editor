import { fieldPath } from '../model/binding.js';
import { isList, ownLength } from '../model/own-data.js';
import { OpRefused } from './place.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../model/binding.js').FieldBinding} FieldBinding */
/** @typedef {{ op: 'set-block-binding', section?: string, id: string } & FieldBinding} SetBlockBinding */
/** @typedef {{ op: 'clear-block-binding', section?: string, id: string }} ClearBlockBinding */
/** @typedef {SetBlockBinding | ClearBlockBinding} BlockBindingOp */

const MODES = new Set(['text', 'rich', 'media', 'link', 'value']);
const SLOTS = new Set(['field', 'mode', 'fallback']);
const VERBS = new Set(['set-block-binding', 'clear-block-binding']);
// Built-ins taken once at load and called through the saved Reflect.apply, so a page that later replaces one, or a
// member of Set.prototype or Array.prototype, never takes part in a read.
const apply = Reflect.apply, defineProperty = Reflect.defineProperty, ownKeys = Reflect.ownKeys;
const describe = Object.getOwnPropertyDescriptor, hasOwn = Object.hasOwn, create = Object.create;
const keysOf = Object.keys, setHas = Set.prototype.has;

// Ops, sections and stored bindings arrive as runtime data that may be a proxy, carry accessors, or meet a polluted
// Object.prototype or Array.prototype. Each is read through its own data properties into a record the result is
// built from, so no getter runs and only an OpRefused leaves applyBlockBinding. Lists are filled by definition, never
// by assignment or Array methods, so an index or `constructor` on Array.prototype never takes part. Descriptors have
// no prototype, so a `get` or `set` on Object.prototype never makes one an accessor.

/** `value` is in `set`, asked through the Set.prototype.has taken at load. @param {Set<unknown>} set
 * @param {unknown} value */
const has = (set, value) => apply(setHas, set, [value]);

/** An object that is no list; a revoked proxy is none. @param {unknown} value @returns {value is object} */
const isRecord = (value) => value !== null && typeof value === 'object' && !isList(value);

/** `target[key]`, defined as its own plain data: an index or setter on a prototype is never assigned through, and a
 * descriptor with no prototype never inherits a `get` or `set`. @param {object} target @param {string | number} key
 * @param {unknown} value */
function put(target, key, value) {
  const entry = { __proto__: null, value, writable: true, enumerable: true, configurable: true };
  apply(defineProperty, undefined, [target, key, entry]);
}

/** `value`'s own enumerable string-keyed data, read once into a record with no prototype. Null when it is no object,
 * holds an accessor, or a trap throws. @param {unknown} value @returns {Record<string, any> | null} */
function plain(value) {
  if (value === null || typeof value !== 'object') return null;
  try {
    /** @type {Record<string, any>} */ const data = apply(create, undefined, [null]);
    // By index, not for...of, so Array.prototype[Symbol.iterator] never runs.
    const keys = apply(ownKeys, undefined, [value]);
    for (let at = 0; at < keys.length; at++) {
      const key = keys[at];
      if (typeof key !== 'string') continue;
      const entry = apply(describe, undefined, [value, key]);
      if (!entry?.enumerable) continue;
      if (!apply(hasOwn, undefined, [entry, 'value'])) return null;
      put(data, key, entry.value);
    }
    return data;
  } catch {
    return null;
  }
}

/** The op's own data when it is a record naming one of the two verbs. @param {unknown} op */
const opData = (op) => {
  const data = isRecord(op) ? plain(op) : null;
  return data && has(VERBS, data.op) ? data : null;
};

/** A section id for a message; a symbol or an object whose toString throws is never formatted. @param {unknown} id */
const named = (id) => (typeof id === 'string' ? id : `a ${typeof id}`);

/** `value`'s own `id` data property; an accessor, a prototype or a trap supplies none. @param {unknown} value */
function ownId(value) {
  try {
    const object = value !== null && typeof value === 'object';
    const entry = object ? apply(describe, undefined, [value, 'id']) : undefined;
    return entry && apply(hasOwn, undefined, [entry, 'value']) ? entry.value : undefined;
  } catch {
    return undefined;
  }
}

/** A block list's items, each its own data property below its own length. A list with a hole, an accessor, a length
 * no array has, or a trap that throws is refused; a value that is no list holds no blocks. @param {unknown} blocks */
function blockList(blocks) {
  const list = isList(blocks);
  // Array.isArray throws on a revoked proxy, which isList reads as no list; plain still tells it from a record.
  if (!list && (blocks === null || typeof blocks !== 'object' || plain(blocks))) return [];
  const length = list ? ownLength(blocks) : -1, data = length < 0 ? null : plain(blocks);
  /** @type {unknown[]} */ const items = [];
  for (let index = 0; data && index < length; index++) {
    if (!apply(hasOwn, undefined, [data, index])) break;
    put(items, index, data[index]);
  }
  if (!data || items.length !== length)
    throw new OpRefused('section', 'the block list must hold its blocks as plain data, with no holes');
  return items;
}

/**
 * The host-local binding verbs. They are not seam 2 verbs and not core/session.js's `bind-field`/`unbind-field`:
 * those check the field against the document schema and, on unbind, write the bound value into the block. A host
 * without document values (the standalone page) only sets or clears the block's binding slot, so the verbs say so.
 * @param {unknown} op @returns {op is BlockBindingOp}
 */
export function isBlockBindingOp(op) {
  return opData(op) !== null;
}

/** The binding slots a block keeps, checked for shape.
 * @param {{ field?: unknown, mode?: unknown, fallback?: unknown }} source @returns {FieldBinding}
 */
function bindingOf({ field, mode, fallback }) {
  if (!fieldPath(field)) throw new OpRefused('binding-path', 'a binding needs a safe field path');
  if (mode !== undefined && !has(MODES, mode))
    throw new OpRefused('binding-type', 'the binding mode is not one of text, rich, media, link or value');
  if (fallback !== undefined && typeof fallback !== 'string')
    throw new OpRefused('binding-fallback', 'the binding fallback must be a string');
  return /** @type {FieldBinding} */ ({ field, ...(mode !== undefined && { mode }),
    ...(fallback !== undefined && { fallback }) });
}

/** A block's stored binding, refused unless it is exactly `{ field, mode?, fallback? }`. @param {unknown} prior */
function storedBinding(prior) {
  const data = isRecord(prior) ? plain(prior) : null;
  const keys = data ? apply(keysOf, undefined, [data]) : [];
  let slots = data !== null;
  for (let at = 0; slots && at < keys.length; at++) slots = has(SLOTS, keys[at]);
  if (!slots)
    throw new OpRefused('binding', 'the block binding holds only field, mode and fallback');
  return bindingOf(data);
}

/**
 * Sets or clears one block's document field binding. Pure, and the inverse is plain data, so the editor's history
 * can store, clone and replay it like any other op. Only the binding's shape is checked here: whether the field
 * exists and fits the block is the host's call, since the host owns the document's fields.
 * @param {Section} section @param {BlockBindingOp} op @returns {{ section: Section, inverse: BlockBindingOp }}
 */
export function applyBlockBinding(section, op) {
  const data = opData(op);
  if (!data) throw new OpRefused('op', 'expected a set-block-binding or clear-block-binding op');
  const shell = section !== null && typeof section === 'object' ? plain(section) : apply(create, undefined, [null]);
  if (!shell) throw new OpRefused('section', 'the section must hold its fields as plain data');
  if (data.section !== undefined && (typeof data.section !== 'string' || data.section !== shell.id))
    throw new OpRefused('section', `the op is for section ${named(data.section)}, not ${named(shell.id)}`);
  const blocks = blockList(shell.blocks);
  let index = -1;
  for (let at = 0; typeof data.id === 'string' && index < 0 && at < blocks.length; at++) {
    if (ownId(blocks[at]) === data.id) index = at;
  }
  if (index === -1) throw new OpRefused('block', 'the binding op needs an existing block');
  // The id is read again with the rest of the block, so a trap that answers twice must answer the same.
  const block = plain(blocks[index]);
  if (!block || block.id !== data.id) throw new OpRefused('block', 'the block must hold its fields as plain data');
  const { binding: stored, ...rest } = block;
  const prior = stored === undefined ? undefined : storedBinding(stored);
  /** @type {Section['blocks'][number]} */ let next = /** @type {any} */ ({ ...rest });
  if (data.op === 'set-block-binding') next = { ...next, binding: bindingOf(data) };
  else if (prior === undefined) throw new OpRefused('binding', 'the block has no binding');

  const at = { ...(data.section !== undefined && { section: data.section }), id: data.id };
  /** @type {BlockBindingOp} */
  const inverse = prior === undefined ? { op: 'clear-block-binding', ...at }
    : { op: 'set-block-binding', ...at, ...prior };
  /** @type {unknown[]} */ const list = [];
  for (let at = 0; at < blocks.length; at++) put(list, at, at === index ? next : blocks[at]);
  const after = /** @type {Section} */ ({ ...shell, blocks: list });
  return { section: after, inverse };
}
