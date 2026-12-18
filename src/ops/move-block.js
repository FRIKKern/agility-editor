// move-block: moves one block in reading order. It reads only own data properties, through built-ins saved at load,
// so a getter, a hostile or revoked proxy, a polluted prototype or a replaced built-in cannot change which block
// moves or which refusal comes back, or make it something other than an OpRefused.
import { validateSection } from '../model/place.js';
import { OpRefused } from './place.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {{ op: 'move-block', section?: string, id: string, to: number }} MoveBlockOp */

const GLOBAL = globalThis;
const REFLECT = GLOBAL.Reflect;
const apply = REFLECT.apply, construct = REFLECT.construct, ownKeys = REFLECT.ownKeys;
const ownDescriptor = REFLECT.getOwnPropertyDescriptor, defineOwn = REFLECT.defineProperty;
const protoOf = REFLECT.getPrototypeOf;
const hasOwn = GLOBAL.Object.hasOwn, isArray = GLOBAL.Array.isArray, isInteger = GLOBAL.Number.isInteger;
const OBJECT_PROTO = GLOBAL.Object.prototype, ErrorCtor = GLOBAL.Error, trim = GLOBAL.String.prototype.trim;
const NONE = { __proto__: null };

/** Defines `value` at `key` as plain data; the descriptor has no prototype, so a planted `get` or `set` cannot join
 * it, and no setter on a prototype runs. @param {object} target @param {PropertyKey} key @param {unknown} value */
function put(target, key, value) {
  const entry = /** @type {PropertyDescriptor} */ (
    { __proto__: null, value, writable: true, enumerable: true, configurable: true });
  apply(defineOwn, REFLECT, [target, key, entry]);
}

/** An OpRefused built with the saved Error and own data fields. @param {string} code @param {string} message
 * @param {unknown[]} [findings] @returns {Error} */
function refusal(code, message, findings = []) {
  const error = construct(ErrorCtor, [message], OpRefused);
  put(error, 'name', 'OpRefused');
  put(error, 'code', code);
  put(error, 'findings', findings);
  return error;
}

/** Whether `value` is a plain record: its prototype is Object.prototype or null. A trap that throws makes it none.
 * @param {unknown} value @returns {value is object} */
function isDataRecord(value) {
  if (value === null || typeof value !== 'object') return false;
  try {
    const proto = apply(protoOf, REFLECT, [value]);
    return proto === OBJECT_PROTO || proto === null;
  } catch { return false; }
}

/** Array.isArray, but a revoked proxy is no list. @param {unknown} value @returns {value is unknown[]} */
function isList(value) {
  try { return apply(isArray, undefined, [value]); } catch { return false; }
}

/** `record`'s own data at `key`: undefined when it has none, NONE for an accessor or a read that throws.
 * @param {unknown} record @param {PropertyKey} key */
function ownValue(record, key) {
  try {
    const entry = apply(ownDescriptor, REFLECT, [record, key]);
    if (entry === undefined) return undefined;
    return apply(hasOwn, undefined, [entry, 'value']) ? entry.value : NONE;
  } catch { return NONE; }
}

/** @param {unknown} value @returns {value is string} */
const isId = (value) => typeof value === 'string' && apply(trim, value, []).length > 0;

/** @param {unknown} value @returns {value is number} */
const isIndex = (value) => typeof value === 'number' && apply(isInteger, undefined, [value]) && value >= 0;

/** A list's first `length` items, each its own data, in a fresh array; null for a hole, an accessor, or a trap
 * that throws. @param {unknown[]} list @param {number} length @returns {unknown[] | null} */
function ownItems(list, length) {
  /** @type {unknown[]} */ const items = [];
  for (let i = 0; i < length; i++) {
    const entry = ownValue(list, `${i}`);
    if (entry === undefined || entry === NONE) return null;
    put(items, i, entry);
  }
  return items;
}

/** The section's own enumerable data with `blocks` in its place; null when a field is an accessor or a trap
 * throws. @param {object} section @param {unknown[]} blocks */
function withBlocks(section, blocks) {
  /** @type {Record<PropertyKey, unknown>} */ const next = {};
  try {
    const keys = apply(ownKeys, REFLECT, [section]);
    for (let i = 0; i < keys.length; i++) {
      const entry = apply(ownDescriptor, REFLECT, [section, keys[i]]);
      if (entry === undefined || entry.enumerable !== true) continue;
      if (!apply(hasOwn, undefined, [entry, 'value'])) return null;
      put(next, keys[i], keys[i] === 'blocks' ? blocks : entry.value);
    }
  } catch { return null; }
  return next;
}

/**
 * Move a block in reading order (seam 1 rule 8) and return the op that puts it back.
 * @param {unknown} section @param {unknown} op
 * @returns {{ section: Section, inverse: MoveBlockOp }}
 */
export function applyMoveBlock(section, op) {
  if (!isDataRecord(op) || ownValue(op, 'op') !== 'move-block') throw refusal('op', 'expected a move-block op');
  const sectionId = isDataRecord(section) ? ownValue(section, 'id') : NONE;
  const list = isDataRecord(section) ? ownValue(section, 'blocks') : NONE;
  if (!isDataRecord(section) || !isId(sectionId) || !isList(list)) {
    throw refusal('section', 'expected a section id and a list of blocks');
  }
  const target = ownValue(op, 'section'), id = ownValue(op, 'id'), to = ownValue(op, 'to');
  if (target !== undefined && target !== sectionId) {
    throw refusal('section', 'move-block names a different section');
  }
  if (!isId(id)) throw refusal('id', 'move-block names one block id');
  const count = ownValue(list, 'length');
  if (!isIndex(count)) throw refusal('section', 'expected a section id and a list of blocks');
  if (!isIndex(to) || to >= count) throw refusal('to', 'move-block needs an index within the block list');
  const blocks = ownItems(list, count);
  if (blocks === null) throw refusal('blocks', 'expected a list of blocks with ids');

  let from = -1, twice = false;
  for (let i = 0; i < count; i++) {
    const block = blocks[i];
    const own = isDataRecord(block) ? ownValue(block, 'id') : NONE;
    if (!isId(own)) throw refusal('blocks', 'expected a list of blocks with ids');
    if (own !== id) continue;
    if (from === -1) from = i; else twice = true;
  }
  if (from === -1 || twice) throw refusal('block', 'the block id must name exactly one child of this section');
  /** @type {unknown[]} */ const moved = [];
  for (let i = 0, j = 0; i < count; i++) {
    if (i === to) put(moved, i, blocks[from]);
    else {
      if (j === from) j++;
      put(moved, i, blocks[j++]);
    }
  }
  const built = withBlocks(section, moved);
  if (built === null) throw refusal('section', 'expected a section of own data');
  const next = /** @type {Section} */ (/** @type {unknown} */ (built));
  const findings = validateSection(next);
  if (findings.length) throw refusal('invalid', `invalid section: ${findings[0].message}`, findings);
  /** @type {MoveBlockOp} */
  const inverse = target === undefined ? { op: 'move-block', id, to: from }
    : { op: 'move-block', section: sectionId, id, to: from };
  return { section: next, inverse };
}
