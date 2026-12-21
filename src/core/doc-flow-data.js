// The built-ins doc-flow.js calls on its own copies, taken at load so a page that replaces an Array, Object, Math,
// String or WeakMap member later changes no flow. Every read goes through `own`, so an index past a list's end or a
// key a record lacks never reaches a planted prototype member, and every loop is indexed.
import { OpRefused } from '../ops/place.js';
import { put, reader } from './doc-flow-read.js';

const SavedReflect = Reflect, SavedObject = Object, SavedArray = Array, SavedMath = Math, SavedString = String;
const SavedWeakMap = WeakMap;
const apply = SavedReflect.apply, construct = SavedReflect.construct, ownKeys = SavedReflect.ownKeys;
const create = SavedObject.create, is = SavedObject.is, hasOwn = SavedObject.hasOwn, isArray = SavedArray.isArray;
const min = SavedMath.min, max = SavedMath.max, trunc = SavedMath.trunc;
const charCodeAt = SavedString.prototype.charCodeAt, sliceString = SavedString.prototype.slice;
const weakGet = SavedWeakMap.prototype.get, weakSet = SavedWeakMap.prototype.set;
const OBJECT = SavedObject.prototype;

export { put };

/** The saved Reflect.apply. */
export { apply };

/** A fresh map of the pairs one comparison is comparing. @returns {WeakMap<object, WeakMap<object, true>>} */
export const seen = () => construct(SavedWeakMap, []);

/** Whether `value` is a list. @param {unknown} value @returns {value is unknown[]} */
export const isList = (value) => apply(isArray, undefined, [value]);

/** Whether `value` is an object that is not a list. @param {unknown} value
 * @returns {value is Record<string, unknown>} */
export const isRecord = (value) => value !== null && typeof value === 'object' && !isList(value);

/** A fresh record with no prototype. @returns {Record<string, unknown>} */
export const record = () => apply(create, undefined, [null]);

/** A fresh list of our own. @returns {unknown[]} */
export const list = () => construct(SavedArray, []);

/** @param {unknown[]} target @param {unknown} value */
export const push = (target, value) => put(target, target.length, value);

/** Whether `entries` has `key` as its own. @param {unknown} entries @param {unknown} key */
export const has = (entries, key) => entries !== null && entries !== undefined && typeof key === 'string'
  && apply(hasOwn, undefined, [entries, key]);

/** The own value at `key`, else undefined. @param {unknown} entries @param {unknown} key @returns {unknown} */
export const own = (entries, key) => has(entries, key) || (typeof key === 'number' && has(entries, `${key}`))
  ? /** @type {Record<string, unknown>} */ (entries)[/** @type {string} */ (key)] : undefined;

/** The own string keys of a copy, a list's `length` left out. @param {unknown} value @returns {string[]} */
export function keysOf(value) {
  const keys = /** @type {string[]} */ (list());
  if (value === null || typeof value !== 'object') return keys;
  const all = apply(ownKeys, undefined, [value]);
  for (let i = 0; i < all.length; i++) if (all[i] !== 'length' && typeof all[i] === 'string') push(keys, all[i]);
  return keys;
}

/** A number arithmetic can take without running code: an object or a bigint is NaN. @param {unknown} value */
export const num = (value) => /** @type {number} */ (typeof value === 'object' && value !== null
  || typeof value === 'bigint' ? NaN : value);

/** @param {unknown} value @param {number} most */
export const clamp = (value, most) => apply(min, undefined, [most,
  apply(max, undefined, [0, apply(trunc, undefined, [num(value)]) || 0])]);

/** @param {string} text @param {number} start @param {number} [end] */
export const slice = (text, start, end) => apply(sliceString, text, end === undefined ? [start] : [start, end]);

/** Whether `offset` sits inside a surrogate pair of `text`. @param {string} text @param {number} offset */
export function insidePair(text, offset) {
  const high = apply(charCodeAt, text, [offset - 1]), low = apply(charCodeAt, text, [offset]);
  return high >= 0xd800 && high <= 0xdbff && low >= 0xdc00 && low <= 0xdfff;
}

/** `items` spliced into a new list of our own at `start`, `count` removed. @param {unknown[]} from
 * @param {number} start @param {number} count @param {unknown[]} items @returns {unknown[]} */
export function spliced(from, start, count, items) {
  const to = list();
  for (let i = 0; i < start && i < from.length; i++) push(to, from[i]);
  for (let i = 0; i < items.length; i++) push(to, items[i]);
  for (let i = start + count; i < from.length; i++) push(to, from[i]);
  return to;
}

/** A record of `from`'s own fields, then `extra`'s over them. @param {unknown} from @param {unknown} [extra] */
export function merged(from, extra) {
  const to = record();
  const a = keysOf(from), b = keysOf(extra);
  for (let i = 0; i < a.length; i++) put(to, a[i], own(from, a[i]));
  for (let i = 0; i < b.length; i++) put(to, b[i], own(extra, b[i]));
  return to;
}

/** A deep copy of our own data: records on `proto`, shared values shared once. @param {unknown} value
 * @param {object | null} proto @param {WeakMap<object, unknown>} memo @returns {unknown} */
function copy(value, proto, memo) {
  if (value === null || typeof value !== 'object') return value;
  const known = apply(weakGet, memo, [value]);
  if (known !== undefined) return known;
  const to = isList(value) ? list() : apply(create, undefined, [proto]);
  apply(weakSet, memo, [value, to]);
  const keys = keysOf(value);
  for (let i = 0; i < keys.length; i++) put(to, keys[i], copy(own(value, keys[i]), proto, memo));
  return to;
}

/** A fresh copy of our own data, on no prototype. @param {unknown} value @returns {unknown} */
export const dup = (value) => copy(value, null, construct(SavedWeakMap, []));

/** What a caller gets: a fresh copy of plain objects and lists. @param {unknown} value @returns {unknown} */
export const out = (value) => copy(value, OBJECT, construct(SavedWeakMap, []));

/**
 * Whether two copies hold the same data, whatever their key order. Each visit, an Object.is match included, is
 * charged and depth-checked first; each list of own keys is charged before it is walked. `seen` belongs to this one
 * comparison and holds the pairs already being compared.
 * @param {unknown} a @param {unknown} b @param {import('./doc-flow-read.js').Reader} r @param {string} code
 * @param {WeakMap<object, WeakMap<object, true>>} seen @param {number} [depth]
 */
export function same(a, b, r, code, seen, depth = 0) {
  r.visit(depth, code);
  if (apply(is, undefined, [a, b])) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || isList(a) !== isList(b)) return false;
  let pairs = apply(weakGet, seen, [a]);
  if (pairs !== undefined && apply(weakGet, pairs, [b]) === true) return true;
  if (pairs === undefined) {
    pairs = construct(SavedWeakMap, []);
    apply(weakSet, seen, [a, pairs]);
  }
  apply(weakSet, pairs, [b, true]);
  if (isList(a) && isList(b) && a.length !== b.length) return false;
  const keys = keysOf(a), others = keysOf(b);
  r.charge(keys.length + others.length, code);
  if (keys.length !== others.length) return false;
  for (let i = 0; i < keys.length; i++) {
    if (!has(b, keys[i]) || !same(own(a, keys[i]), own(b, keys[i]), r, code, seen, depth + 1)) return false;
  }
  return true;
}

/** Runs one call with its own reader; a stop of that reader leaves as an OpRefused with its code.
 * @template T @param {(r: import('./doc-flow-read.js').Reader) => T} run @returns {T} */
export function guard(run) {
  const r = reader();
  try {
    return run(r);
  } catch (error) {
    if (!r.stopped(error)) throw error;
    const { code, message } = r.why();
    throw new OpRefused(code, message);
  }
}
