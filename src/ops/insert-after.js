// insert-after: the seam 2 verb that puts one block right after another, shaped as Barkpark's golden
// (goldens/ops/insert-after.json: { op, afterId, block }). It acts on one section's own blocks, the list the element
// edits, so block order stays the reading order (seam 1 rule 8). Pure, and its inverse is plain data: a remove-block.
// It takes no field beyond the golden's that would change the result: Patch ignores keys it does not know, so a key
// the element acted on would make host and element disagree. `places` is refused for that reason.
//
// applyInsertAfter reads only own data properties, each once, through built-ins saved at load, and works on its own
// copy of the section and block. A getter, a hostile or revoked proxy, a polluted prototype or a replaced built-in
// cannot change the result or the refusal, or make it something other than an OpRefused.

import { validateSection } from '../model/place.js';
import { OpRefused } from './place.js';

/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {{ op: 'remove-block', section?: string, id: string }} RemoveBlockOp */
/** @typedef {{ op: 'insert-after', section?: string, afterId: string, block: Block }} InsertAfterOp */

const GLOBAL = globalThis;
const REFLECT = GLOBAL.Reflect, ObjectCtor = GLOBAL.Object, ArrayCtor = GLOBAL.Array;
const ErrorCtor = GLOBAL.Error, StringCtor = GLOBAL.String;
const apply = REFLECT.apply, construct = REFLECT.construct, ownKeys = REFLECT.ownKeys;
const ownDescriptor = REFLECT.getOwnPropertyDescriptor, defineOwn = REFLECT.defineProperty;
const protoOf = REFLECT.getPrototypeOf, hasOwn = ObjectCtor.hasOwn, isArray = ArrayCtor.isArray;
const isSafeInteger = GLOBAL.Number.isSafeInteger;
const OBJECT_PROTO = ObjectCtor.prototype, ARRAY_PROTO = ArrayCtor.prototype;
/** @type {object} */
const NONE = { __proto__: null };
const BLOCK = 'insert-after adds one block that has an id and a type';

/** An OpRefused built with the saved Error and own data fields, so a setter planted on a prototype for `name`,
 * `code` or `findings` never runs. @param {string} code @param {string} message @param {unknown[]} [findings]
 * @returns {Error} */
function refusal(code, message, findings = []) {
  const error = construct(ErrorCtor, [message], OpRefused);
  put(error, 'name', 'OpRefused');
  put(error, 'code', code);
  put(error, 'findings', findings);
  return error;
}

/** Defines `value` as `target`'s own data property `key`. @param {object} target @param {PropertyKey} key
 * @param {unknown} value */
function put(target, key, value) {
  const slot = /** @type {PropertyDescriptor} */ ({ __proto__: null, value, writable: true, enumerable: true,
    configurable: true });
  apply(defineOwn, REFLECT, [target, key, slot]);
}

/** @param {unknown} v @returns {v is Record<string, unknown>} */
export function isRecord(v) {
  if (v === null || typeof v !== 'object') return false;
  try { return !apply(isArray, ArrayCtor, [v]); } catch { return false; }
}
/** @param {unknown} v @returns {v is string} */
const isId = (v) => typeof v === 'string' && v !== '';
const key = (/** @type {{ code: string, path: string }} */ f) => `${f.code} ${f.path}`;
/** `op`'s own `key`, never one only Object.prototype holds.
 * @template {object} R
 * @template {string} K
 * @param {R} op @param {K} key
 * @returns {(K extends keyof R ? R[K] : unknown) | undefined} */
export function opField(op, key) {
  if (!apply(hasOwn, ObjectCtor, [op, key])) return undefined;
  return /** @type {K extends keyof R ? R[K] : unknown} */ (/** @type {Record<string, unknown>} */ (op)[key]);
}

/** The value of `record`'s own data property `key`: undefined when it has none, NONE for an accessor or a read
 * that throws. @param {unknown} record @param {PropertyKey} key @returns {unknown} */
function ownValue(record, key) {
  try {
    const d = apply(ownDescriptor, REFLECT, [record, key]);
    if (d === undefined) return undefined;
    return apply(hasOwn, ObjectCtor, [d, 'value']) ? d.value : NONE;
  } catch { return NONE; }
}

/** Text for a refusal: a primitive as String writes it, anything else by its kind. @param {unknown} v */
function shown(v) {
  const kind = typeof v;
  if (v === undefined || v === null || kind === 'string' || kind === 'number' || kind === 'boolean'
    || kind === 'bigint' || kind === 'symbol') return apply(StringCtor, undefined, [v]);
  return kind === 'function' ? 'a function' : 'an object';
}

/** A copy of `value` from own data properties only, each read once: records keep Object.prototype (or none) and
 * arrays keep their holes. An accessor, a cycle, a function, a symbol, another prototype or what a trap makes
 * unreadable gives NONE. @param {unknown} value @param {object[]} [path] @returns {unknown} */
function copied(value, path = []) {
  const kind = typeof value;
  if (value === undefined || value === null || kind === 'string' || kind === 'number' || kind === 'boolean'
    || kind === 'bigint') return value;
  if (kind !== 'object') return NONE;
  const object = /** @type {object} */ (value);
  for (let i = 0; i < path.length; i += 1) if (path[i] === object) return NONE;
  try {
    const list = apply(isArray, ArrayCtor, [object]), proto = apply(protoOf, REFLECT, [object]);
    if (list ? proto !== ARRAY_PROTO : proto !== OBJECT_PROTO && proto !== null) return NONE;
    const length = list ? ownValue(object, 'length') : 0;
    if (list && !(apply(isSafeInteger, undefined, [length]) && /** @type {number} */ (length) >= 0)) return NONE;
    const copy = list ? construct(ArrayCtor, [length]) : proto === null ? { __proto__: null } : {};
    const keys = apply(ownKeys, REFLECT, [object]);
    put(path, path.length, object);
    for (let i = 0; i < keys.length; i += 1) {
      const name = keys[i];
      if (list && name === 'length') continue;
      const d = apply(ownDescriptor, REFLECT, [object, name]);
      if (d === undefined || !d.enumerable) continue;
      if (typeof name !== 'string' || !apply(hasOwn, ObjectCtor, [d, 'value'])) return NONE;
      const item = copied(d.value, path);
      if (item === NONE) return NONE;
      put(copy, name, item);
    }
    path.length -= 1;
    return copy;
  } catch { return NONE; }
}

/**
 * Checks an op names `verb` and this section, and that the section has a block list.
 * @param {unknown} section @param {unknown} op @param {string} verb
 * @returns {asserts op is { op: string, section?: string } & Record<string, unknown>}
 */
export function checkTarget(section, op, verb) {
  if (!isRecord(op) || opField(op, 'op') !== verb) throw refusal('op', `expected a ${verb} op`);
  if (!isRecord(section) || !apply(isArray, ArrayCtor, [section.blocks]))
    throw refusal('section', 'expected a section with a list of blocks');
  const target = opField(op, 'section');
  if (target !== undefined && target !== section.id)
    throw refusal('section', `the op is for section ${target}, not ${section.id}`);
}

/** The section after `next`, or a refusal when it holds a seam 1 fault that `section` did not. */
/** @param {Section} section @param {Section} next @param {string} verb */
export function refuseNewFaults(section, next, verb) {
  const old = validateSection(section), faults = validateSection(next);
  /** @type {Record<string, boolean>} */ const before = { __proto__: null };
  for (let i = 0; i < old.length; i += 1) before[key(old[i])] = true;
  /** @type {typeof faults} */ const added = [];
  for (let i = 0; i < faults.length; i += 1) if (before[key(faults[i])] !== true) put(added, added.length, faults[i]);
  if (added.length) throw refusal('invalid', `${verb} would break seam 1: ${added[0].message}`, added);
  return next;
}

/** The index in `blocks` of the block whose own id is `id`, or -1. @param {unknown[]} blocks @param {unknown} id */
function indexOf(blocks, id) {
  for (let i = 0; i < blocks.length; i += 1) {
    if (apply(hasOwn, ObjectCtor, [blocks, i]) && isRecord(blocks[i]) && ownValue(blocks[i], 'id') === id) return i;
  }
  return -1;
}

/** A new list of `blocks` with `block` at `at`, each item defined, never set, so no setter planted on
 * Array.prototype for an index runs; a hole stays a hole. @param {unknown[]} blocks @param {number} at
 * @param {unknown} block */
function inserted(blocks, at, block) {
  const length = blocks.length, list = construct(ArrayCtor, [length + 1]);
  for (let i = 0; i < length; i += 1) {
    if (apply(hasOwn, ObjectCtor, [blocks, i])) put(list, i < at ? i : i + 1, blocks[i]);
  }
  put(list, at, block);
  return list;
}

/** @param {Section} section @param {unknown} op @returns {{ section: Section, inverse: RemoveBlockOp }} */
export function applyInsertAfter(section, op) {
  const record = isRecord(op);
  const verb = record ? ownValue(op, 'op') : NONE;
  if (verb !== 'insert-after') throw refusal('op', 'expected a insert-after op');
  const before = isRecord(section) ? copied(section) : NONE;
  const list = before === NONE ? NONE : ownValue(before, 'blocks');
  if (list === NONE || !apply(isArray, ArrayCtor, [list]))
    throw refusal('section', 'expected a section with a list of blocks');
  const blocks = /** @type {unknown[]} */ (list);
  const target = ownValue(op, 'section'), id = ownValue(before, 'id');
  if (target === NONE) throw refusal('section', 'the op names its section through an accessor');
  if (target !== undefined && target !== id)
    throw refusal('section', `the op is for section ${shown(target)}, not ${shown(id)}`);
  const given = ownValue(op, 'block'), block = isRecord(given) ? copied(given) : NONE;
  const blockId = block === NONE ? NONE : ownValue(block, 'id');
  if (!isId(blockId) || !isId(ownValue(block, 'type'))) throw refusal('block', BLOCK);
  if (ownValue(op, 'places') !== undefined) throw refusal('places', 'Barkpark\'s insert-after takes no places');
  const afterId = ownValue(op, 'afterId'), index = isId(afterId) ? indexOf(blocks, afterId) : -1;
  const named = afterId === NONE ? 'an accessor' : shown(afterId);
  if (index < 0) throw refusal('block', `${named} is not a block of this section`);
  if (indexOf(blocks, blockId) >= 0) throw refusal('id', `${blockId} is already a block of this section`);
  const next = /** @type {object} */ (copied(before));
  put(next, 'blocks', inserted(/** @type {unknown[]} */ (ownValue(next, 'blocks')), index + 1, block));
  /** @type {RemoveBlockOp} */
  const inverse = target === undefined ? { op: 'remove-block', id: blockId }
    : { op: 'remove-block', section: /** @type {string} */ (target), id: blockId };
  const sections = /** @type {Section[]} */ ([before, next]);
  return { section: refuseNewFaults(sections[0], sections[1], 'insert-after'), inverse };
}
