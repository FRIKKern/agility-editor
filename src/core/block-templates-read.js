// What block-templates.js reads from a caller's state, blocks, places and options: own data only, with every built-in
// taken at load. One reader serves one call, and one WeakMap memo holds what it has asked each object: whether it is a
// list, its own keys, each key's descriptor and the copy made of it. So an object met twice (options passed as the
// state too, one block listed twice) is asked each question once. A getter never runs: an accessor, a trap that
// throws and a callable value are refused with the call's code. A list is read only when its own `length` is a whole
// number from 0 to 2^32 - 1 and its keys are exactly `length` and every index below it, all checked before any item
// is described. Every value met (a memo hit too), every own key listed and every key described counts one step
// against STEPS, and reads nest at most DEPTH deep, a reused copy's own height included: past either, the call
// refuses with its code, never a partial answer.
import { OpRefused } from '../ops/place.js';

const SavedReflect = Reflect, SavedObject = Object, SavedArray = Array, SavedNumber = Number, SavedMath = Math;
const SavedWeakMap = WeakMap, SavedSet = Set, SavedRegExp = RegExp, SavedTypeError = TypeError;
export const apply = SavedReflect.apply;
const construct = SavedReflect.construct, define = SavedReflect.defineProperty, ownKeys = SavedReflect.ownKeys;
const describe = SavedReflect.getOwnPropertyDescriptor, create = SavedObject.create;
export const hasOwn = SavedObject.hasOwn, isArray = SavedArray.isArray, clone = structuredClone;
export const isFinite = SavedNumber.isFinite, isSafeInteger = SavedNumber.isSafeInteger;
export const min = SavedMath.min, max = SavedMath.max, round = SavedMath.round, trunc = SavedMath.trunc;
export const sort = SavedArray.prototype.sort, exec = SavedRegExp.prototype.exec, keysOf = SavedObject.keys;
const weakGet = SavedWeakMap.prototype.get, weakSet = SavedWeakMap.prototype.set;
const setAdd = SavedSet.prototype.add, setHas = SavedSet.prototype.has;

/** How many values, own keys and descriptors one call may read from its caller. */
export const STEPS = 250000;
/** How deep one call's reads may nest: a frame's place's area's track sits at depth 8 of the state. */
export const DEPTH = 64;

const MAX_LENGTH = 0xffffffff;
// No descriptor at all, told apart from an own `{ value: undefined }` by identity alone.
const MISSING = /** @type {Entry} */ (SavedObject.freeze({ __proto__: null, value: undefined, shown: false }));

/** Defines `value` at `key` as plain data: no prototype setter runs. @param {object} target @param {PropertyKey} key
 * @param {unknown} value */
export function put(target, key, value) {
  apply(define, undefined, [target, key, { __proto__: null, value, writable: true, enumerable: true,
    configurable: true }]);
}

/** Appends to a list of ours by index. @param {unknown[]} list @param {unknown} value */
export const append = (list, value) => put(list, list.length, value);
/** A Set of ours. @returns {Set<unknown>} */
export const newSet = () => construct(SavedSet, []);
/** @param {Set<unknown>} set @param {unknown} value */
export const has = (set, value) => apply(setHas, set, [value]);
/** @param {Set<unknown>} set @param {unknown} value */
export const add = (set, value) => { apply(setAdd, set, [value]); };
/** @param {string} message */
export const typeError = (message) => construct(SavedTypeError, [message]);
/** An own value of a copy of ours, never one a prototype lends. @param {unknown} value @param {string} key */
export const own = (value, key) => value !== null && typeof value === 'object' && apply(hasOwn, undefined, [value, key])
  ? /** @type {Record<string, unknown>} */ (value)[key] : undefined;

/** An array index written the one way String writes it, else -1. @param {PropertyKey} key */
function indexOf(key) {
  if (typeof key !== 'string') return -1;
  const index = +key;
  return apply(isSafeInteger, undefined, [index]) && index >= 0 && index < MAX_LENGTH && `${index}` === key
    ? index : -1;
}

/** @typedef {{ value: unknown, shown: boolean }} Entry */
/** @typedef {{ value: object, list: boolean, keys: PropertyKey[] | undefined, length: number,
 *   entries: Record<string, Entry>, copy: unknown, height: number, busy: boolean }} Node */

/** A reader for one call: its memo, its step count and its own stop, thrown only by this call and caught by `run`.
 * @param {string} code */
function reader(code) {
  /** @type {WeakMap<object, Node>} */ const nodes = construct(SavedWeakMap, []);
  const stop = { __proto__: null, code, message: '' };
  let steps = 0, height = 0;
  /** @param {string} message @returns {never} */
  function halt(message) {
    stop.message = message;
    throw stop;
  }
  /** @param {number} count */
  function charge(count) {
    steps += count;
    if (steps > STEPS) halt(`the input is over ${STEPS} reads`);
  }
  /** One visit: a step, the depth, then the object's node, or null for a primitive.
   * @param {unknown} value @param {number} depth @returns {Node | null} */
  function visit(value, depth) {
    charge(1);
    if (depth > DEPTH) halt(`the input nests over ${DEPTH} deep`);
    if (typeof value === 'function') halt('a callable value is no data');
    if (value === null || typeof value !== 'object') return null;
    const known = apply(weakGet, nodes, [value]);
    if (known !== undefined) return known;
    let list = false, failed = false;
    try {
      list = apply(isArray, undefined, [value]);
    } catch {
      failed = true;
    }
    if (failed) halt('an unreadable object is no data');
    const node = /** @type {Node} */ ({ __proto__: null, value, list, keys: undefined, length: -1,
      entries: create(null), copy: undefined, height: 0, busy: false });
    apply(weakSet, nodes, [value, node]);
    return node;
  }
  /** The node's own keys, listed once and charged before any is described. @param {Node} node */
  function keys(node) {
    if (node.keys !== undefined) return node.keys;
    /** @type {PropertyKey[] | undefined} */ let found;
    try {
      found = apply(ownKeys, undefined, [node.value]);
    } catch {
      found = undefined;
    }
    if (found === undefined) halt('an unreadable object is no data');
    charge(found.length);
    node.keys = found;
    return found;
  }
  /** The key's own data, described once, or MISSING; an accessor or a throwing trap is refused.
   * @param {Node} node @param {string} key */
  function entry(node, key) {
    if (apply(hasOwn, undefined, [node.entries, key])) return node.entries[key];
    charge(1);
    /** @type {PropertyDescriptor | undefined | null} */ let found = null;
    try {
      found = apply(describe, undefined, [node.value, key]);
    } catch {
      found = null;
    }
    if (found === null || (found !== undefined && !apply(hasOwn, undefined, [found, 'value'])))
      halt('an accessor or unreadable key is no data');
    const read = found === undefined ? MISSING
      : /** @type {Entry} */ ({ __proto__: null, value: found.value, shown: found.enumerable === true });
    put(node.entries, key, read);
    return read;
  }
  /** A list's length once its keys are exactly `length` and each index below it, else -1. @param {Node} node */
  function size(node) {
    if (!node.list) return -1;
    if (node.length >= 0) return node.length;
    const listed = keys(node);
    for (let i = 0; i < listed.length; i++) {
      if (listed[i] !== 'length' && indexOf(listed[i]) < 0) halt('a list holds a key that is no index');
    }
    const found = entry(node, 'length'), length = found === MISSING ? undefined : found.value;
    if (typeof length !== 'number' || !apply(isSafeInteger, undefined, [length]) || length < 0 || length > MAX_LENGTH)
      halt('a list has no whole length');
    for (let i = 0; i < listed.length; i++) {
      if (listed[i] !== 'length' && indexOf(listed[i]) >= length) halt('a list holds an index past its length');
    }
    if (listed.length !== length + 1) halt('a list has holes');
    node.length = length;
    return length;
  }
  /** A listed item's own data. @param {Node} node @param {number} index */
  function itemAt(node, index) {
    const found = entry(node, `${index}`);
    if (found === MISSING) halt('a listed item has no descriptor');
    return found.value;
  }
  /** A plain copy: lists as lists by index, records with no prototype and only their shown string keys.
   * @param {unknown} value @param {number} depth @returns {unknown} */
  function copy(value, depth) {
    const node = visit(value, depth);
    height = 0;
    if (node === null) return value;
    if (node.busy || depth + node.height > DEPTH) halt(`the input nests over ${DEPTH} deep`);
    if (node.copy !== undefined) {
      height = node.height;
      return node.copy;
    }
    node.busy = true;
    let tallest = 0;
    /** @type {Record<PropertyKey, unknown>} */ let out;
    if (node.list) {
      const length = size(node);
      out = /** @type {Record<PropertyKey, unknown>} */ (/** @type {unknown} */ ([]));
      for (let i = 0; i < length; i++) {
        put(out, i, copy(itemAt(node, i), depth + 1));
        if (height + 1 > tallest) tallest = height + 1;
      }
    } else {
      const listed = keys(node);
      out = create(null);
      for (let i = 0; i < listed.length; i++) {
        const key = listed[i];
        if (typeof key !== 'string') continue;
        const found = entry(node, key);
        if (found === MISSING || !found.shown) continue;
        put(out, key, copy(found.value, depth + 1));
        if (height + 1 > tallest) tallest = height + 1;
      }
    }
    node.busy = false;
    node.copy = out;
    node.height = height = tallest;
    return out;
  }
  return {
    stop,
    copy,
    /** Later reads refuse with `next`. @param {string} next */
    as(next) { stop.code = next; },
    /** Whether the value is a readable object that is no list. @param {unknown} value @param {number} depth */
    isRecord(value, depth) {
      const node = visit(value, depth);
      return node !== null && !node.list;
    },
    /** An own key's value on a record, undefined if absent or `value` is no record.
     * @param {unknown} value @param {string} key @param {number} depth @returns {unknown} */
    field(value, key, depth) {
      const node = visit(value, depth), found = node === null || node.list ? MISSING : entry(node, key);
      if (found === MISSING) return undefined;
      visit(found.value, depth + 1);
      return found.value;
    },
    /** A list's length, or -1 for anything else. @param {unknown} value @param {number} depth */
    size(value, depth) {
      const node = visit(value, depth);
      return node === null ? -1 : size(node);
    },
    /** A list's item, undefined past its length. @param {unknown} value @param {number} index @param {number} depth */
    item(value, index, depth) {
      const node = visit(value, depth), length = node === null ? -1 : size(node);
      return node !== null && apply(isSafeInteger, undefined, [index]) && index >= 0 && index < length
        ? itemAt(node, index) : undefined;
    },
    /** A record's shown own string-keyed values in key order, or null for anything else.
     * @param {unknown} value @param {number} depth @returns {unknown[] | null} */
    values(value, depth) {
      const node = visit(value, depth);
      if (node === null || node.list) return null;
      const listed = keys(node);
      /** @type {unknown[]} */ const out = [];
      for (let i = 0; i < listed.length; i++) {
        const key = listed[i], found = typeof key === 'string' ? entry(node, key) : MISSING;
        if (found !== MISSING && found.shown) append(out, found.value);
      }
      return out;
    },
  };
}

/** @typedef {ReturnType<typeof reader>} Reader */

/** Runs `body` with a fresh reader; that reader's stop leaves as an OpRefused with its code, anything else as it was.
 * @template T @param {string} code @param {(r: Reader) => T} body @returns {T} */
export function run(code, body) {
  const r = reader(code);
  try {
    return body(r);
  } catch (error) {
    if (error === r.stop) throw new OpRefused(r.stop.code, r.stop.message);
    throw error;
  }
}
