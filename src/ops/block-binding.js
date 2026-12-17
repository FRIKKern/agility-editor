import { fieldPath, isRecord } from '../model/binding.js';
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

// Ops, sections and stored bindings arrive as runtime data that may be a proxy, carry accessors, or meet a polluted
// Object.prototype or Array.prototype. Each is read through its own data properties into a record the result is
// built from, so no getter runs and only an OpRefused leaves applyBlockBinding. Lists are filled by definition, never
// by assignment or Array methods, so an index or `constructor` on Array.prototype never takes part.

/** `value`'s own enumerable string-keyed data, read once into a record with no prototype. Null when it is no object,
 * holds an accessor, or a trap throws. @param {unknown} value @returns {Record<string, any> | null} */
function plain(value) {
  if (value === null || typeof value !== 'object') return null;
  try {
    /** @type {Record<string, any>} */ const data = Object.create(null);
    // By index, not for...of, so Array.prototype[Symbol.iterator] never runs.
    const keys = Reflect.ownKeys(value);
    for (let at = 0; at < keys.length; at++) {
      const key = keys[at];
      if (typeof key !== 'string') continue;
      const entry = Object.getOwnPropertyDescriptor(value, key);
      if (!entry?.enumerable) continue;
      if (!Object.hasOwn(entry, 'value')) return null;
      data[key] = entry.value;
    }
    return data;
  } catch {
    return null;
  }
}

/** The op's own data when it is a record naming one of the two verbs. @param {unknown} op */
const opData = (op) => {
  const data = isRecord(op) ? plain(op) : null;
  return data && VERBS.has(data.op) ? data : null;
};

/** A section id for a message; a symbol or an object whose toString throws is never formatted. @param {unknown} id */
const named = (id) => (typeof id === 'string' ? id : `a ${typeof id}`);

/** `value`'s own `id` data property; an accessor, a prototype or a trap supplies none. @param {unknown} value */
function ownId(value) {
  try {
    const object = value !== null && typeof value === 'object';
    const entry = object ? Object.getOwnPropertyDescriptor(value, 'id') : undefined;
    return entry && Object.hasOwn(entry, 'value') ? entry.value : undefined;
  } catch {
    return undefined;
  }
}

/** `values[at]`, defined as an own element: an index on Array.prototype is never assigned through.
 * @param {unknown[]} values @param {number} at @param {unknown} value */
const put = (values, at, value) =>
  Object.defineProperty(values, at, { value, writable: true, enumerable: true, configurable: true });

/** A block list's items, each its own data property below its own length. A list with a hole, an accessor, a length
 * no array has, or a trap that throws is refused; a value that is no list holds no blocks. @param {unknown} blocks */
function blockList(blocks) {
  const list = isList(blocks);
  // Array.isArray throws on a revoked proxy, which isList reads as no list; plain still tells it from a record.
  if (!list && (blocks === null || typeof blocks !== 'object' || plain(blocks))) return [];
  const length = list ? ownLength(blocks) : -1, data = length < 0 ? null : plain(blocks);
  /** @type {unknown[]} */ const items = [];
  for (let index = 0; data && index < length; index++) {
    if (!Object.hasOwn(data, index)) break;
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
  if (mode !== undefined && !MODES.has(/** @type {string} */ (mode)))
    throw new OpRefused('binding-type', 'the binding mode is not one of text, rich, media, link or value');
  if (fallback !== undefined && typeof fallback !== 'string')
    throw new OpRefused('binding-fallback', 'the binding fallback must be a string');
  return /** @type {FieldBinding} */ ({ field, ...(mode !== undefined && { mode }),
    ...(fallback !== undefined && { fallback }) });
}

/** A block's stored binding, refused unless it is exactly `{ field, mode?, fallback? }`. @param {unknown} prior */
function storedBinding(prior) {
  const data = isRecord(prior) ? plain(prior) : null;
  if (!data || Object.keys(data).some((key) => !SLOTS.has(key)))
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
  const shell = section !== null && typeof section === 'object' ? plain(section) : Object.create(null);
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
