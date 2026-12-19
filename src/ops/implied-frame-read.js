// One reader per call for implied-frame.js: each object it meets is asked for its list-ness, its own keys and each
// string key's descriptor at most once per call, into records with no prototype, and all through built-ins taken at
// load. A WeakMap memo holds every object read, a failed one included, and is checked before any live check. A
// function, a callable proxy included, is no data and is never asked anything. Every visit and every own key (string
// or symbol) is charged, memo hits included, and a list's length costs one more step one level deeper; sort
// comparisons and every key a copy writes are charged too. Past MAX_VISITS steps or MAX_DEPTH levels the reader
// throws its call's own stop token, which only that call's guard catches.
const apply = Reflect.apply, construct = Reflect.construct, ownKeys = Reflect.ownKeys;
const describe = Reflect.getOwnPropertyDescriptor, define = Reflect.defineProperty, hasOwn = Object.hasOwn;
const isArray = Array.isArray, SavedWeakMap = WeakMap, deleteKey = Reflect.deleteProperty;
const memoGet = WeakMap.prototype.get, memoSet = WeakMap.prototype.set, memoHas = WeakMap.prototype.has;
const memoDelete = WeakMap.prototype.delete;

export const MAX_VISITS = 2 ** 20, MAX_DEPTH = 256;

/** @typedef {{ data: boolean, enumerable: boolean, value: unknown }} Field */
/** @typedef {{ failed: boolean, list: boolean, count: number, length: number, keys: string[],
 *   fields: Record<string, Field> }} Entry */
/** @typedef {{ memo: WeakMap<object, Entry>, path: WeakMap<object, boolean>, steps: number, stop: object }} Reader */

/** Defines `value` at `key` as plain data: no setter runs and `__proto__` stays a key.
 * @param {object} target @param {string | number} key @param {unknown} value */
export const put = (target, key, value) => apply(define, undefined, [target, key,
  { __proto__: null, value, enumerable: true, writable: true, configurable: true }]);

/** A fresh reader with its own memo and its own stop token. @returns {Reader} */
export function reader() {
  return /** @type {Reader} */ (/** @type {unknown} */ ({ __proto__: null, memo: construct(SavedWeakMap, []),
    path: construct(SavedWeakMap, []), steps: 0, stop: { __proto__: null } }));
}

/** Charges `n` steps at `depth`, and stops the call past either limit. @param {Reader} r @param {number} n
 * @param {number} depth */
export function charge(r, n, depth) {
  r.steps += n;
  if (r.steps > MAX_VISITS || depth > MAX_DEPTH) throw r.stop;
}

/** @param {Reader} r @param {object} value @param {Entry} entry */
function remember(r, value, entry) {
  apply(memoSet, r.memo, [value, entry]);
  return entry.failed ? null : entry;
}

/** @param {boolean} list @param {number} count @returns {Entry} */
const failed = (list, count) => /** @type {Entry} */ (/** @type {unknown} */ ({ __proto__: null, failed: true,
  list, count, length: 0, keys: [], fields: { __proto__: null } }));

/**
 * `value`'s own string keys and their descriptors, read once per call; null for no object, a function, or one whose
 * list-ness, keys, a descriptor or (for a list) its length a trap or a lie makes unreadable. A failed list stays a
 * list, so each later visit still charges its length.
 * @param {Reader} r @param {unknown} value @param {number} depth @returns {Entry | null}
 */
export function read(r, value, depth) {
  charge(r, 1, depth);
  if (value === null || typeof value !== 'object') return null;
  const known = apply(memoGet, r.memo, [value]);
  if (known !== undefined) {
    charge(r, known.count, depth);
    if (known.list) charge(r, 1, depth + 1);
    return known.failed ? null : known;
  }
  let list = false, keys;
  try {
    list = !!apply(isArray, undefined, [value]);
  } catch {
    charge(r, 1, depth + 1);
    return remember(r, value, failed(true, 0));
  }
  if (list) charge(r, 1, depth + 1);
  try {
    keys = apply(ownKeys, undefined, [value]);
  } catch {
    return remember(r, value, failed(list, 0));
  }
  const n = keys.length, entry = failed(list, n);
  charge(r, n, depth);
  let length = -1;
  for (let i = 0; i < n; i++) {
    const key = keys[i];
    if (typeof key !== 'string') continue;
    let d;
    try {
      d = apply(describe, undefined, [value, key]);
    } catch {
      return remember(r, value, entry);
    }
    if (d === undefined) continue;
    const data = apply(hasOwn, undefined, [d, 'value']), got = data ? d.value : undefined;
    if (list && key === 'length') {
      length = data && typeof got === 'number' && got >>> 0 === got ? got : -2;
      continue;
    }
    const enumerable = apply(hasOwn, undefined, [d, 'enumerable']) && d.enumerable === true;
    if (apply(hasOwn, undefined, [entry.fields, key])) continue;
    put(entry.fields, key, { __proto__: null, data, enumerable, value: got });
    put(entry.keys, entry.keys.length, key);
  }
  if (list && length < 0) return remember(r, value, entry);
  entry.length = length;
  entry.failed = false;
  return remember(r, value, entry);
}

/** `key`'s own data value in a read entry, or undefined: an accessor, a missing key and, with `enumerable`, a
 * non-enumerable key give none. @param {Entry | null} entry @param {string} key @param {boolean} enumerable */
export function field(entry, key, enumerable) {
  if (entry === null || !apply(hasOwn, undefined, [entry.fields, key])) return undefined;
  const f = entry.fields[key];
  return f.data && (!enumerable || f.enumerable) ? f.value : undefined;
}

/** Whether a read entry holds `key` as own data (with `enumerable`, own enumerable data), whatever its value.
 * @param {Entry} entry @param {string} key @param {boolean} enumerable */
export function has(entry, key, enumerable) {
  if (!apply(hasOwn, undefined, [entry.fields, key])) return false;
  const f = entry.fields[key];
  return f.data && (!enumerable || f.enumerable);
}

/** Takes `key` out of a read entry after the caller deleted it, so a later visit sees what a fresh read would.
 * @param {Reader} r @param {Entry} entry @param {string} key */
export function forget(r, entry, key) {
  if (!apply(hasOwn, undefined, [entry.fields, key])) return;
  const keys = entry.keys, n = keys.length;
  charge(r, n, 0);
  /** @type {string[]} */ const kept = [];
  for (let i = 0; i < n; i++) if (keys[i] !== key) put(kept, kept.length, keys[i]);
  apply(deleteKey, undefined, [entry.fields, key]);
  entry.keys = kept;
  entry.count -= 1;
}

/** An array index, 0 to 2^32 - 2, written the one way String writes it. @param {string} key */
const indexOf = (key) => {
  const n = +key;
  return n >>> 0 === n && n !== 0xffffffff && '' + n === key ? n : -1;
};

/** Index keys in ascending order whatever order they came in: one charged pass when already in order, else a charged
 * stable merge sort. @param {Reader} r @param {number[]} xs @param {number} depth @returns {number[]} */
function ascending(r, xs, depth) {
  const n = xs.length;
  let sorted = true;
  for (let i = 1; i < n && sorted; i++) {
    charge(r, 1, depth);
    sorted = xs[i - 1] < xs[i];
  }
  if (sorted) return xs;
  let from = xs;
  for (let width = 1; width < n; width *= 2) {
    /** @type {number[]} */ const to = [];
    for (let lo = 0; lo < n; lo += 2 * width) {
      const mid = lo + width < n ? lo + width : n, hi = lo + 2 * width < n ? lo + 2 * width : n;
      let a = lo, b = mid;
      while (a < mid || b < hi) {
        if (a < mid && b < hi) charge(r, 1, depth);
        const takeA = b >= hi || (a < mid && from[a] <= from[b]);
        put(to, to.length, takeA ? from[a++] : from[b++]);
      }
    }
    from = to;
  }
  return from;
}

/**
 * A copy of `value`'s own enumerable data: a function, a symbol, what cannot be read and a cycle are left out (as
 * undefined). A list keeps its own length, trailing holes included, writable and never configurable, and its items in
 * index order below it. @param {Reader} r @param {unknown} value @param {number} depth @returns {unknown}
 */
export function copy(r, value, depth) {
  charge(r, 1, depth);
  if (typeof value === 'function' || typeof value === 'symbol') return undefined;
  if (value === null || typeof value !== 'object') return value;
  const e = read(r, value, depth);
  if (e === null || apply(memoHas, r.path, [value])) return undefined;
  apply(memoSet, r.path, [value, true]);
  const out = e.list ? [] : {}, keys = e.keys, n = keys.length;
  /** @type {number[]} */ const indices = [];
  for (let i = 0; i < n; i++) {
    const key = keys[i], at = e.list ? indexOf(key) : -1;
    if (at >= 0) {
      if (at < e.length) put(indices, indices.length, at);
      continue;
    }
    const kept = copy(r, field(e, key, true), depth + 1);
    charge(r, 1, depth);
    if (kept !== undefined) put(out, key, kept);
  }
  if (e.list) {
    charge(r, e.length, depth);
    apply(define, undefined, [out, 'length', { __proto__: null, value: e.length, writable: true }]);
    const order = ascending(r, indices, depth + 1);
    for (let i = 0; i < order.length; i++) {
      const kept = copy(r, field(e, '' + order[i], true), depth + 1);
      charge(r, 1, depth);
      if (kept !== undefined) put(out, order[i], kept);
    }
  }
  apply(memoDelete, r.path, [value]);
  return out;
}
