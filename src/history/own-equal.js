// Value equality over own data, for points a caller may hand back as proxies.
// Each object is described once per call, with every built-in taken at module load: no getter, setter or prototype
// member runs or supplies a value, a hostile or revoked proxy equals nothing, and nothing throws.

const apply = Reflect.apply, ownKeys = Reflect.ownKeys, describe = Reflect.getOwnPropertyDescriptor;
const protoOf = Reflect.getPrototypeOf, define = Object.defineProperty, hasOwn = Object.hasOwn;
const isArray = Array.isArray, isInteger = Number.isInteger, SavedMap = Map, OBJECT = Object.prototype;
const mapGet = Map.prototype.get, mapSet = Map.prototype.set;
// Objects nested deeper than this equal nothing, so a value inside itself or nested past any real point costs a
// bounded walk and never runs out of stack.
const MAX_DEPTH = 256;
// A list longer than this equals nothing, so a spoofed length cannot pass for a real list.
const MAX_LENGTH = 65535;

/** @typedef {{ ok: boolean, list: boolean, length: number, keys: string[], data: Record<string, unknown> }} Own */
/** @type {Own} */
const NONE = Object.freeze({ __proto__: null, ok: false, list: false, length: -1,
  keys: /** @type {string[]} */ (Object.freeze([])), data: Object.freeze({ __proto__: null }) });

/** Defines `value` at `key` as plain data, so no prototype setter runs. @param {object} target
 * @param {string | number} key @param {unknown} value */
function put(target, key, value) {
  define(target, key, /** @type {PropertyDescriptor} */
    ({ __proto__: null, value, writable: true, enumerable: true, configurable: true }));
}

/** A list index, written the one way String writes it, else -1. @param {string} key */
function indexOf(key) {
  const index = +key;
  return isInteger(index) && index >= 0 && '' + index === key ? index : -1;
}

/** One pass over the value's own string keys, each described once. A list is its own data `length` from 0 to
 * MAX_LENGTH and its own items below it; any other key of a list is never read. A record has Object.prototype or no
 * prototype. An accessor at a kept key, or a trap that throws, makes the whole value NONE.
 * @param {object} value @returns {Own} */
function describeAll(value) {
  /** @type {Record<string, unknown>} */ const data = { __proto__: null };
  /** @type {string[]} */ const keys = [];
  let list = false, length = 0;
  try {
    list = isArray(value);
    if (list) {
      const entry = describe(value, 'length');
      length = entry !== undefined && hasOwn(entry, 'value') ? entry.value : -1;
      if (!isInteger(length) || length < 0 || length > MAX_LENGTH) return NONE;
    } else {
      const proto = protoOf(value);
      if (proto !== OBJECT && proto !== null) return NONE;
    }
    const own = ownKeys(value);
    for (let i = 0; i < own.length; i += 1) {
      const key = own[i];
      if (typeof key !== 'string') continue;
      if (list) {
        const index = indexOf(key);
        if (index < 0 || index >= length) continue;
      }
      const entry = describe(value, key);
      if (entry === undefined) continue;
      if (!hasOwn(entry, 'value')) return NONE;
      if (entry.enumerable !== true) continue;
      put(data, key, entry.value);
      put(keys, keys.length, key);
    }
  } catch {
    return NONE;
  }
  return /** @type {Own} */ ({ __proto__: null, ok: true, list, length, keys, data });
}

/** Whether `a` is the same primitive as `b`, or plain JSON-shaped data equal to it, read by own enumerable data only,
 * so no accessor runs and Object.prototype or Array.prototype never supplies a value. A list is its own length and
 * the own items below it: a hole differs from any item, and a spoofed length costs nothing. An object is read even
 * when it is `b` itself, so one holding an own accessor, or one a trap makes unreadable, equals nothing, not even
 * itself. Each object is described once however often it is met, each pair compared once at each depth, and objects
 * nested past MAX_DEPTH equal nothing, so a value inside itself is unequal and nothing throws.
 * @param {unknown} a @param {unknown} b @returns {boolean} */
export function sameOwnData(a, b) {
  const seen = new SavedMap(), done = new SavedMap();
  /** @param {object} value @returns {Own} */
  const read = (value) => {
    let found = apply(mapGet, seen, [value]);
    if (found === undefined) apply(mapSet, seen, [value, found = describeAll(value)]);
    return found;
  };
  /** @param {unknown} x @param {unknown} y @param {number} depth @returns {boolean} */
  const same = (x, y, depth) => {
    if (x === y && (x === null || (typeof x !== 'object' && typeof x !== 'function'))) return true;
    if (x === null || y === null || typeof x !== 'object' || typeof y !== 'object' || depth > MAX_DEPTH) return false;
    let pairs = apply(mapGet, done, [x]);
    if (pairs === undefined) apply(mapSet, done, [x, pairs = new SavedMap()]);
    /** @type {Record<number, boolean>} */ let depths = apply(mapGet, pairs, [y]);
    if (depths === undefined) {
      depths = /** @type {Record<number, boolean>} */ ({ __proto__: null });
      apply(mapSet, pairs, [y, depths]);
    }
    if (hasOwn(depths, depth)) return depths[depth];
    const one = read(x), two = read(y);
    let equal = one.ok && two.ok && one.list === two.list && one.length === two.length
      && one.keys.length === two.keys.length;
    for (let i = 0; equal && i < one.keys.length; i += 1) {
      const key = one.keys[i];
      equal = hasOwn(two.data, key) && same(one.data[key], two.data[key], depth + 1);
    }
    put(depths, depth, equal);
    return equal;
  };
  return same(a, b, 0);
}
