// What preview sync reads from its caller: the projections, their blocks and the focus input, each object described
// once per call as own data. One isArray, one key list and one descriptor per key: no getter, setter or prototype
// member runs or supplies a value, and an object met twice in a call is read once. An accessor is refused when its
// key is asked for; a revoked or throwing proxy is no data. Every visit and every own key is charged to one budget
// per call, so a huge or repeating input stops with a RangeError. Every built-in is taken at load, so a page that
// later replaces one changes nothing read here. The shape read is fixed (projections, projection, blocks, block,
// binding or intent, refs), so no read goes deeper than six objects and a cycle is never followed.

const apply = Reflect.apply, ownKeys = Reflect.ownKeys, describe = Reflect.getOwnPropertyDescriptor;
const define = Reflect.defineProperty, hasOwn = Object.hasOwn, isArray = Array.isArray;
const isSafeInteger = Number.isSafeInteger;
const SavedWeakMap = WeakMap, weakGet = WeakMap.prototype.get, weakSet = WeakMap.prototype.set;
const weakHas = WeakMap.prototype.has, SavedTypeError = TypeError, SavedRangeError = RangeError;
const SavedMap = Map, mapGet = Map.prototype.get, mapSet = Map.prototype.set, mapHas = Map.prototype.has;

/** The most visits and own keys one call reads. */
export const MAX_STEPS = 100000;

/** A slot that holds a getter or setter: never run, refused when its key is asked for. */
const ACCESSOR = Object.freeze({ __proto__: null });

/** @typedef {{ list: boolean, data: Record<string, unknown> }} Read */
/** The call's steps, its memo, and its own refusal once past the budget, so a trap's catch never swallows it and no
 * error from another call passes for it. @typedef {{ steps: number, memo: WeakMap<object, Read | null>,
 *   over: RangeError | null }} Reader */

/** A fresh reader for one call. @returns {Reader} */
export const reader = () => /** @type {Reader} */ (/** @type {unknown} */ (
  { __proto__: null, steps: 0, memo: new SavedWeakMap(), over: null }));

/** Defines `value` at `key` as plain data: the descriptor has no prototype, and no setter runs.
 * @param {object} target @param {string | number} key @param {unknown} value */
export function put(target, key, value) {
  apply(define, undefined, [target, key, /** @type {PropertyDescriptor} */ (
    { __proto__: null, value, writable: true, enumerable: true, configurable: true })]);
}

/** `count` steps more of the call's budget; past MAX_STEPS the call's own RangeError.
 * @param {Reader} r @param {number} count */
function charge(r, count) {
  r.steps += count;
  if (r.steps <= MAX_STEPS) return;
  r.over ??= new SavedRangeError('Preview sync input is too large to read');
  throw r.over;
}

/** An array index, written the one way String writes it, else -1. @param {string} key */
function indexOf(key) {
  const index = +key;
  return apply(isSafeInteger, undefined, [index]) && index >= 0 && index < 0xffffffff && '' + index === key
    ? index : -1;
}

/** The slot's value, or ACCESSOR for a getter or setter. @param {object} value @param {string} key */
function slot(value, key) {
  const field = apply(describe, undefined, [value, key]);
  if (field === undefined) return undefined;
  return apply(hasOwn, undefined, [field, 'value']) ? field.value : ACCESSOR;
}

/** An object's own string keys, all charged before any is described. A list's own `length` is described first and
 * must be a whole number above every index key it has, before any item is described.
 * @param {Reader} r @param {object} value @returns {Read | null} */
function readOnce(r, value) {
  const list = apply(isArray, undefined, [value]);
  const keys = apply(ownKeys, undefined, [value]);
  charge(r, keys.length);
  /** @type {Record<string, unknown>} */ const data = { __proto__: null };
  if (list) {
    const length = slot(value, 'length');
    if (typeof length !== 'number' || !apply(isSafeInteger, undefined, [length]) || length < 0) return null;
    for (let i = 0; i < keys.length; i += 1) {
      const key = keys[i];
      if (typeof key === 'string' && indexOf(key) >= length) return null;
    }
    put(data, 'length', length);
  }
  for (let i = 0; i < keys.length; i += 1) {
    const key = keys[i];
    if (typeof key !== 'string' || (list && key === 'length')) continue;
    const at = slot(value, key);
    if (at !== undefined) put(data, key, at);
  }
  return /** @type {Read} */ (/** @type {unknown} */ ({ __proto__: null, list, data }));
}

/** An object read once in this call, charged as a visit. A revoked or throwing proxy, or a list whose length lies,
 * is refused with a TypeError. @param {Reader} r @param {object} value @returns {Read} */
function readOf(r, value) {
  charge(r, 1);
  /** @type {Read | null} */ let own;
  if (apply(weakHas, r.memo, [value])) own = apply(weakGet, r.memo, [value]);
  else {
    try {
      own = readOnce(r, value);
    } catch (error) {
      if (r.over !== null && error === r.over) throw error;
      own = null;
    }
    apply(weakSet, r.memo, [value, own]);
  }
  if (own === null) throw new SavedTypeError('Preview sync requires plain data');
  return own;
}

/** The own data value at `key`, or undefined when there is none. An accessor there is refused with a TypeError.
 * @param {Reader} r @param {unknown} value @param {string | number} key @returns {unknown} */
export function own(r, value, key) {
  if (value == null || typeof value !== 'object') return charge(r, 1);
  const read = readOf(r, value);
  if (!apply(hasOwn, undefined, [read.data, key])) return undefined;
  const at = read.data[key];
  if (at === ACCESSOR) throw new SavedTypeError(`Preview sync requires a data property for ${key}`);
  return at;
}

/** A list's items as a fresh array, each placed by its own index and charged as a visit; [] for none. Anything
 * but a list, or one with a hole, is refused with a TypeError naming `key`.
 * @param {Reader} r @param {unknown} value @param {string} key @returns {unknown[]} */
export function items(r, value, key) {
  if (value == null) return [];
  const read = typeof value === 'object' ? readOf(r, value) : charge(r, 1);
  if (!read || !read.list) throw new SavedTypeError(`${key} must be an array`);
  const length = /** @type {number} */ (read.data.length);
  /** @type {unknown[]} */ const out = [];
  for (let index = 0; index < length; index += 1) {
    charge(r, 1);
    if (!apply(hasOwn, undefined, [read.data, index])) {
      throw new SavedTypeError(`${key} must contain data at index ${index}`);
    }
    const item = read.data[index];
    if (item === ACCESSOR) throw new SavedTypeError(`Preview sync requires a data property for ${index}`);
    if (item === undefined) throw new SavedTypeError(`${key} must contain data at index ${index}`);
    put(out, index, item);
  }
  return out;
}

// The maps and key lists preview sync keeps of its own, through the members saved above.
/** Strings in the order first met, each once. @typedef {{ list: string[], seen: Map<string, true> }} Keys */
/** @template K, V @param {Map<K, V>} map @param {K} key @returns {V | undefined} */
export const get = (map, key) => apply(mapGet, map, [key]);
/** @template K, V @param {Map<K, V>} map @param {K} key @param {V} value */
export const set = (map, key, value) => { apply(mapSet, map, [key, value]); };
/** @param {Map<unknown, unknown> | undefined} map @param {unknown} key */
export const has = (map, key) => map !== undefined && apply(mapHas, map, [key]);
/** @returns {Keys} */
export const keys = () => ({ list: [], seen: new SavedMap() });
/** @param {Keys} k @param {string} key */
export function add(k, key) {
  if (has(k.seen, key)) return;
  set(k.seen, key, true);
  put(k.list, k.list.length, key);
}
