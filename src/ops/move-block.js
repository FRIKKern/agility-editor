// move-block: moves one block in reading order. It reads each value it is given once, as own data, through built-ins
// saved at load, so a getter, a hostile, stateful or revoked proxy, a polluted prototype or a replaced built-in cannot
// change which block moves or which refusal comes back, or make it something other than an OpRefused. The moved
// section is checked against seam 1 on that one copy (move-block-seam.js), as model/place.js's validateSection does.
import { isList, ownData } from '../model/own-data.js';
import { seamFindings, unreadable } from './move-block-seam.js';
import { OpRefused } from './place.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {{ op: 'move-block', section?: string, id: string, to: number }} MoveBlockOp */
/** @typedef {Record<PropertyKey, unknown>} Data */

const GLOBAL = globalThis;
const REFLECT = GLOBAL.Reflect;
const apply = REFLECT.apply, construct = REFLECT.construct, ownKeys = REFLECT.ownKeys;
const ownDescriptor = REFLECT.getOwnPropertyDescriptor, defineOwn = REFLECT.defineProperty;
const protoOf = REFLECT.getPrototypeOf, hasOwn = GLOBAL.Object.hasOwn, isInteger = GLOBAL.Number.isInteger;
const OBJECT_PROTO = GLOBAL.Object.prototype, ErrorCtor = GLOBAL.Error, trim = GLOBAL.String.prototype.trim;
const NONE = { __proto__: null };

/** Defines `value` at `key` as plain data; the descriptor has no prototype, so a planted `get` or `set` cannot join
 * it, and no setter on a prototype runs. @param {object} target @param {PropertyKey} key @param {unknown} value */
function put(target, key, value) {
  const entry = /** @type {PropertyDescriptor} */ (
    { __proto__: null, value, writable: true, enumerable: true, configurable: true });
  apply(defineOwn, REFLECT, [target, key, entry]);
}

/** A record with no prototype. @returns {Data} */
const bare = () => /** @type {Data} */ (/** @type {unknown} */ ({ __proto__: null }));

/** An OpRefused built with the saved Error and own data fields. @param {string} code @param {string} message
 * @param {unknown[]} [findings] @returns {Error} */
function refusal(code, message, findings = []) {
  const error = construct(ErrorCtor, [message], OpRefused);
  put(error, 'name', 'OpRefused');
  put(error, 'code', code);
  put(error, 'findings', findings);
  return error;
}

/** Whether `value` is a plain record, read once: its prototype is Object.prototype or null; a throwing trap makes
 * it none. @param {unknown} value @returns {value is object} */
function isDataRecord(value) {
  if (value === null || typeof value !== 'object') return false;
  try {
    const proto = apply(protoOf, REFLECT, [value]);
    return proto === OBJECT_PROTO || proto === null;
  } catch { return false; }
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

/** One read of the section's own keys and of each key's descriptor: its enumerable data, in order, with whether an
 * accessor was passed over; null when a trap throws. @param {object} section */
function copySection(section) {
  const data = bare();
  /** @type {PropertyKey[]} */ const keys = [];
  let mixed = false;
  try {
    const all = apply(ownKeys, REFLECT, [section]);
    for (let i = 0; i < all.length; i++) {
      const entry = apply(ownDescriptor, REFLECT, [section, all[i]]);
      if (entry === undefined || entry.enumerable !== true) continue;
      if (!apply(hasOwn, undefined, [entry, 'value'])) { mixed = true; continue; }
      put(data, all[i], entry.value);
      put(keys, keys.length, all[i]);
    }
  } catch { return null; }
  return { data, keys, mixed };
}

/** A list's first `length` items, each read once as its own data, in a fresh array; null for a hole, an accessor or
 * a trap that throws. @param {unknown[]} list @param {number} length @returns {unknown[] | null} */
function readItems(list, length) {
  /** @type {unknown[]} */ const items = [];
  for (let i = 0; i < length; i++) {
    const item = ownValue(list, `${i}`);
    if (item === undefined || item === NONE) return null;
    put(items, i, item);
  }
  return items;
}

/**
 * Move a block in reading order (seam 1 rule 8) and return the op that puts it back.
 * @param {unknown} section @param {unknown} op
 * @returns {{ section: Section, inverse: MoveBlockOp }}
 */
export function applyMoveBlock(section, op) {
  if (!isDataRecord(op) || ownValue(op, 'op') !== 'move-block') throw refusal('op', 'expected a move-block op');
  const copy = isDataRecord(section) ? copySection(section) : null;
  const sectionId = copy === null ? undefined : copy.data.id, list = copy === null ? undefined : copy.data.blocks;
  if (copy === null || !isId(sectionId) || !isList(list)) {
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
  const blocks = readItems(list, count);
  if (blocks === null) throw refusal('blocks', 'expected a list of blocks with ids');

  const ids = bare();
  let from = -1, twice = false;
  for (let i = 0; i < count; i++) {
    const record = isDataRecord(blocks[i]), data = record ? ownData(blocks[i]) : null;
    if (record && data === null) {
      const findings = unreadable();
      throw refusal('invalid', `invalid section: ${findings[0].message}`, findings);
    }
    const own = data === null ? NONE : data.id;
    if (!isId(own)) throw refusal('blocks', 'expected a list of blocks with ids');
    put(ids, own, true);
    if (own !== id) continue;
    if (from === -1) from = i; else twice = true;
  }
  if (from === -1 || twice) throw refusal('block', 'the block id must name exactly one child of this section');
  if (copy.mixed) throw refusal('section', 'expected a section of own data');
  /** @type {unknown[]} */ const moved = [];
  for (let i = 0, j = 0; i < count; i++) {
    if (i === to) put(moved, i, blocks[from]);
    else {
      if (j === from) j++;
      put(moved, i, blocks[j++]);
    }
  }
  put(copy.data, 'blocks', moved);
  const findings = seamFindings(copy.data, ids);
  if (findings.length) throw refusal('invalid', `invalid section: ${findings[0].message}`, findings);
  const next = {};
  for (let i = 0; i < copy.keys.length; i++) put(next, copy.keys[i], copy.data[copy.keys[i]]);
  /** @type {MoveBlockOp} */
  const inverse = target === undefined ? { op: 'move-block', id, to: from }
    : { op: 'move-block', section: sectionId, id, to: from };
  return { section: /** @type {Section} */ (next), inverse };
}
