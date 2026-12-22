// What the mail column join reads from its caller: the block ids, the rendered rows and the bands, each object
// described once per call as own data. One prototype, one key list and one descriptor per key: no getter, setter or
// prototype member runs or supplies a value. An object met twice is read once. A revoked or throwing proxy, a getter,
// a list with holes or extra keys, or an object with another prototype is no data. Every visit and every own key is
// charged to one budget per call, so a huge or repeating input stops with a RangeError. Every built-in is taken at
// load, so a page that later replaces one changes nothing read here.

const apply = Reflect.apply, ownKeys = Reflect.ownKeys, describe = Reflect.getOwnPropertyDescriptor;
const prototypeOf = Reflect.getPrototypeOf, define = Reflect.defineProperty, hasOwn = Object.hasOwn;
const isArray = Array.isArray, isSafeInteger = Number.isSafeInteger;
const OBJECT_PROTOTYPE = Object.prototype, ARRAY_PROTOTYPE = Array.prototype;
const SavedWeakMap = WeakMap, weakGet = WeakMap.prototype.get, weakSet = WeakMap.prototype.set;
const weakHas = WeakMap.prototype.has, SavedRangeError = RangeError;
const SavedTypeError = TypeError;

/** The most visits and own keys one call reads. */
export const MAX_STEPS = 100000;

/** @typedef {{ list: boolean, data: Record<string, unknown>, indexes: number, keys: number }} Read */
/** @typedef {import('./mail-columns.js').MailBand} MailBand */
/** The call's steps, its memo, and its own refusal once past the budget, so a trap's catch never swallows it and
 * no error from another call passes for it. @typedef {{ steps: number, memo: WeakMap<object, Read | null>,
 *   over: RangeError | null }} Budget */

/** Defines `value` at `key` as plain data: the descriptor has no prototype, and no setter runs.
 * @param {object} target @param {string | number} key @param {unknown} value */
export function put(target, key, value) {
  apply(define, undefined, [target, key, /** @type {PropertyDescriptor} */ (
    { __proto__: null, value, writable: true, enumerable: true, configurable: true })]);
}

/** One step more of the call's budget; past MAX_STEPS a RangeError of ours. @param {Budget} budget */
function charge(budget) {
  budget.steps += 1;
  if (budget.steps <= MAX_STEPS) return;
  budget.over ??= new SavedRangeError('The mail columns are too large to read.');
  throw budget.over;
}

/** An array index, written the one way String writes it, else -1. @param {string} key */
function indexOf(key) {
  const index = +key;
  return apply(isSafeInteger, undefined, [index]) && index >= 0 && index < 0xffffffff && '' + index === key
    ? index : -1;
}

/** A plain object's or array's own keys, each charged and then described once, into a record with no prototype.
 * Only a plain data value is kept; an accessor marks the read as not data. @param {Budget} budget
 * @param {object} value @param {boolean} list @returns {Read | null} */
function readOnce(budget, value, list) {
  /** @type {Record<string, unknown>} */ const data = { __proto__: null };
  const keys = apply(ownKeys, undefined, [value]);
  let indexes = 0;
  for (let i = 0; i < keys.length; i += 1) {
    charge(budget);
    const key = keys[i];
    if (typeof key !== 'string') return null;
    const field = apply(describe, undefined, [value, key]);
    if (field === undefined) return null;
    if (!apply(hasOwn, undefined, [field, 'value'])) return null;
    const at = list ? indexOf(key) : -1;
    if (at >= 0) indexes += 1;
    put(data, at >= 0 ? at : key, field.value);
  }
  return /** @type {Read} */ (/** @type {unknown} */ ({ __proto__: null, list, data, indexes, keys: keys.length }));
}

/** A fresh budget and memo for one call. @returns {Budget} */
export const budget = () => /** @type {Budget} */ (/** @type {unknown} */ (
  { __proto__: null, steps: 0, memo: new SavedWeakMap(), over: null }));

/** `value` read once in this call, charged as a visit; null when it is not a plain record or list.
 * @param {Budget} b @param {unknown} value @returns {Read | null} */
function read(b, value) {
  charge(b);
  if (value === null || typeof value !== 'object') return null;
  if (apply(weakHas, b.memo, [value])) return apply(weakGet, b.memo, [value]);
  /** @type {Read | null} */ let own = null;
  try {
    const prototype = apply(prototypeOf, undefined, [value]);
    const list = apply(isArray, undefined, [value]);
    const plain = list ? prototype === ARRAY_PROTOTYPE : prototype === OBJECT_PROTOTYPE || prototype === null;
    if (plain) own = readOnce(b, value, list);
  } catch (error) {
    if (b.over !== null) throw b.over;
    own = null;
  }
  apply(weakSet, b.memo, [value, own]);
  return own;
}

/** A plain record's own data, or null. @param {Budget} b @param {unknown} value */
export function recordOf(b, value) {
  const own = read(b, value);
  return own && !own.list ? own.data : null;
}

/** A plain list's items as a fresh array, when its own `length` is exactly the indexes it holds and it has no other
 * own key; each item is charged as a visit, placed by its own index. Else null.
 * @param {Budget} b @param {unknown} value @returns {unknown[] | null} */
export function listOf(b, value) {
  const own = read(b, value);
  if (!own || !own.list) return null;
  const length = own.data.length;
  if (typeof length !== 'number' || !apply(isSafeInteger, undefined, [length]) || length < 0 ||
    own.indexes !== length || own.keys !== length + 1) return null;
  /** @type {unknown[]} */ const out = [];
  for (let i = 0; i < length; i += 1) {
    charge(b);
    if (!apply(hasOwn, undefined, [own.data, i])) return null;
    put(out, i, own.data[i]);
  }
  return out;
}

/** `value` as a plain list read once, else a TypeError naming `what`. @param {Budget} b @param {unknown} value
 * @param {string} what */
export function listed(b, value, what) {
  const list = listOf(b, value);
  if (!list) throw new SavedTypeError(`expected ${what} as a list`);
  return list;
}

/** A band read as own data: a nonempty list of nonempty columns of block ids, and a number width per column or none at
 * all; `air` is the space over them when it isn't the usual (mail-columns-markup.js).
 * Anything else is no band. @param {Budget} b @param {unknown} value @returns {MailBand | null} */
export function bandOf(b, value) {
  const band = recordOf(b, value);
  const columns = band && listOf(b, band.columns), widths = band && listOf(b, band.widths);
  if (!columns || !widths || !columns.length || (widths.length && widths.length !== columns.length)) return null;
  /** @type {string[][]} */ const out = [];
  for (let i = 0; i < columns.length; i += 1) {
    const column = listOf(b, columns[i]);
    if (!column || !column.length || (widths.length && typeof widths[i] !== 'number')) return null;
    for (let j = 0; j < column.length; j += 1) if (typeof column[j] !== 'string') return null;
    put(out, i, column);
  }
  const air = typeof band.air === 'number' ? { air: band.air } : {};
  return { columns: out, widths: /** @type {number[]} */ (widths), ...air };
}
