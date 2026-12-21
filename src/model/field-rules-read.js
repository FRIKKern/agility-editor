// The one read of the schema and values a field-rules pass is built from. It runs beside page code that may
// replace a Reflect, Object, Array, Number, String, RegExp, Math, Set or Map member, or plant a getter,
// setter or key on Object.prototype or Array.prototype, so every built-in it uses is taken here, at load,
// and called through the saved Reflect.apply. Each object's keys, prototype and descriptors are read once
// per call: no getter runs, no prototype supplies a value, and a proxy whose `getPrototypeOf` returns a
// different answer each call is caught by the memo. The total count of own keys includes Symbol keys,
// keys with no descriptor and accessor keys, so a list with an extra Symbol key or ghost key is refused.
// A trap that throws makes that value unreadable, and what it threw is never touched.
const Reflect_ = Reflect, Object_ = Object, Array_ = Array, Number_ = Number, String_ = String;
const RegExp_ = RegExp, Set_ = Set, Math_ = Math, Intl_ = Intl, Symbol_ = Symbol;
export const apply = Reflect_.apply, construct = Reflect_.construct;
const defineProperty = Reflect_.defineProperty, ownKeys = Reflect_.ownKeys;
const describe = Reflect_.getOwnPropertyDescriptor, protoOf = Reflect_.getPrototypeOf;
const SavedWeakMap = WeakMap;
const weakGet = WeakMap.prototype.get, weakSet = WeakMap.prototype.set;
export const hasOwnSaved = Object_.hasOwn, objectKeysSaved = Object_.keys;
const isArraySaved = Array_.isArray, isIntegerSaved = Number_.isInteger;
export const isSafeIntegerSaved = Number_.isSafeInteger, isFiniteSaved = Number_.isFinite;
export const mathMinSaved = Math_.min, BigIntSaved = BigInt;
export const SavedSet = Set_;
const setHas = Set_.prototype.has, setAdd = Set_.prototype.add;
export const strReplace = String_.prototype.replace, strSlice = String_.prototype.slice;
export const strSplit = String_.prototype.split, strTrim = String_.prototype.trim;
export const strStartsWith = String_.prototype.startsWith, strLower = String_.prototype.toLowerCase;
const strCharCodeAt = String_.prototype.charCodeAt, strFromCodePoint = String_.fromCodePoint;
export const regexExec = RegExp_.prototype.exec;
const SegmenterCtor = Intl_.Segmenter, segmentFn = Intl_.Segmenter.prototype.segment;
const _segOpts = /** @type {Intl.SegmenterOptions} */ ({ __proto__: null, granularity: 'grapheme' });
const _seg = construct(SegmenterCtor, ['und', _segOpts]);
const _parts = apply(segmentFn, _seg, ['a']);
const segmentsIter = apply(protoOf, undefined, [_parts])[Symbol_.iterator];
const segIterNext = /** @type {Record<string, (...a: unknown[]) => { done: boolean }>} */
  (apply(protoOf, undefined, [apply(segmentsIter, _parts, [])])).next;
const OBJECT = Object_.prototype;
const MAX_LENGTH = 0xffffffff;

/** Defines `value` at `key` as plain data: the descriptor has no prototype, and no setter runs.
 * @param {object} target @param {string | number} key @param {unknown} value */
export function put(target, key, value) {
  const entry = { __proto__: null, value, enumerable: true, writable: true, configurable: true };
  apply(defineProperty, undefined, [target, key, /** @type {PropertyDescriptor} */ (entry)]);
}

/** Whether `record` has own key `key`, by the saved hasOwn. @param {object} record @param {string} key */
export const has = (record, key) => apply(hasOwnSaved, undefined, [record, key]);

/** A new empty Set, by the saved constructor. @returns {Set<unknown>} */
export const newSet = () => construct(SavedSet, []);
/** Set membership by the saved has. @param {Set<unknown>} set @param {unknown} key */
export const inSet = (set, key) => apply(setHas, set, [key]);
/** Add to a set by the saved add. @param {Set<unknown>} set @param {unknown} key */
export const addSet = (set, key) => { apply(setAdd, set, [key]); };

/** The own data of a value read once. `kind` is 'record' when the prototype is Object.prototype or null,
 * 'list' when `Array.isArray` says so, 'other' otherwise. `hasAccessor` is true when any own key is a getter
 * or setter instead of plain data. `totalKeys` counts every own key (Symbols, missing descriptors, accessors)
 * so a list whose own keys are not exactly 'length' plus its indices is refused.
 * @typedef {{ data: Record<string, unknown>, keys: string[], readable: boolean,
 *   kind: 'record' | 'list' | 'other', accessorIndex: boolean, lengthData: boolean,
 *   hasAccessor: boolean, totalKeys: number }} Snapshot */

/** @type {WeakMap<object, Snapshot> | null} */ let memo = null;
let depth = 0;

/** Runs `read` with one memo for the whole call, nested calls included. @template T @param {() => T} read
 * @returns {T} */
export function oneCall(read) {
  if (depth++ === 0) memo = construct(SavedWeakMap, []);
  try {
    return read();
  } finally {
    if (--depth === 0) memo = null;
  }
}

/** An array index written the one way String writes it. @param {string} key */
function isIndex(key) {
  const index = +key;
  return apply(isIntegerSaved, undefined, [index]) && index >= 0 && index < MAX_LENGTH && `${index}` === key;
}

/** `value` read once: its prototype, its keys and each key's descriptor. @param {object} value
 * @returns {Snapshot} */
function snapshot(value) {
  const known = memo === null ? undefined : apply(weakGet, memo, [value]);
  if (known !== undefined) return known;
  /** @type {Snapshot} */
  let read = { data: { __proto__: null }, keys: [], readable: false, kind: 'other', accessorIndex: false,
    lengthData: false, hasAccessor: false, totalKeys: 0 };
  try {
    const list = apply(isArraySaved, undefined, [value]);
    const proto = apply(protoOf, undefined, [value]);
    const kind = list ? 'list' : proto === OBJECT || proto === null ? 'record' : 'other';
    const all = apply(ownKeys, undefined, [value]);
    /** @type {Record<string, unknown>} */ const data = { __proto__: null };
    /** @type {string[]} */ const keys = [];
    let accessorIndex = false, lengthData = false, hasAccessor = false;
    for (let i = 0; i < all.length; i++) {
      const key = all[i];
      if (typeof key !== 'string') continue;
      const slot = apply(describe, undefined, [value, key]);
      if (slot === undefined) continue;
      if (!apply(hasOwnSaved, undefined, [slot, 'value'])) {
        hasAccessor = true;
        accessorIndex = accessorIndex || isIndex(key);
        continue;
      }
      put(data, key, slot.value);
      put(keys, keys.length, key);
      if (key === 'length') lengthData = true;
    }
    read = { data, keys, readable: true, kind, accessorIndex, lengthData, hasAccessor, totalKeys: all.length };
  } catch {
    // Unreadable: no data, and no list.
  }
  if (memo !== null) apply(weakSet, memo, [value, read]);
  return read;
}

/** Whether `value` is a plain record: a non-null object with `Object.prototype` or no prototype, and no list.
 * The kind is read from the one memoized snapshot, so a Proxy whose `getPrototypeOf` returns a different
 * prototype on a later call cannot slip past. @param {unknown} value
 * @returns {value is Record<string, unknown>} */
export function isRecord(value) {
  if (value === null || typeof value !== 'object') return false;
  const read = snapshot(value);
  return read.readable && read.kind === 'record';
}

/** `value` read once as own data; a value that is no record, or one a trap makes unreadable, has none.
 * @param {unknown} value @returns {Record<string, unknown>} */
export function readRecord(value) {
  if (!isRecord(value)) return { __proto__: null };
  return snapshot(value).data;
}

/** Whether `value` is a record with only plain data properties: no accessors on its own keys, no trap that
 * throws. @param {unknown} value */
export function isPureRecord(value) {
  if (!isRecord(value)) return false;
  return !snapshot(value).hasAccessor;
}

/** The own enumerable data value at `key` on `record`: never a getter, never a prototype key, and a trap that
 * throws gives undefined. @param {unknown} record @param {string} key */
export function ownValue(record, key) {
  if (record === null || typeof record !== 'object') return undefined;
  const read = snapshot(record);
  return read.readable && apply(hasOwnSaved, undefined, [read.data, key]) ? read.data[key] : undefined;
}

/** `value` read once as a dense list, or null when it is no list, its own length is no whole number from 0 to
 * 2^32 - 1, an index is missing, an accessor, or at or past that length, a trap throws, or its own keys are
 * not exactly 'length' plus every index below it. Counts every own key (Symbols, missing descriptors and
 * accessors included), so a list with an extra Symbol or ghost key is refused.
 * @param {unknown} value @returns {{ length: number, items: Record<string, unknown> } | null} */
export function readList(value) {
  if (value === null || typeof value !== 'object') return null;
  const read = snapshot(value);
  if (!read.readable || read.kind !== 'list' || read.accessorIndex || !read.lengthData) return null;
  const length = read.data.length;
  if (typeof length !== 'number' || !apply(isIntegerSaved, undefined, [length])
    || length < 0 || length > MAX_LENGTH) return null;
  if (read.totalKeys !== length + 1) return null;
  let indexes = 0;
  for (let i = 0; i < read.keys.length; i++) {
    const key = read.keys[i];
    if (key === 'length') continue;
    if (!isIndex(key) || +key >= length) return null;
    indexes++;
  }
  return indexes === length ? { length, items: read.data } : null;
}

/** The list's item at `index`; a hole is undefined. @param {{ items: Record<string, unknown> }} list
 * @param {number} index */
export const itemAt = (list, index) => list.items[`${index}`];

/** Count graphemes of `s`, stopping at `limit`. Reuses the Segmenter built once at load with null-proto
 * options, so a planted `Object.prototype.localeMatcher` does not make the constructor throw. Uses the
 * saved `segment` and its saved iterator next, so replacing `Intl.Segmenter.prototype.segment` or
 * `String.prototype[Symbol.iterator]` does nothing. @param {string} s @param {number} limit */
export function countGraphemes(s, limit) {
  const iter = apply(segmentsIter, apply(segmentFn, _seg, [s]), []);
  let count = 0;
  while (count < limit) {
    if (apply(segIterNext, iter, []).done) return count;
    count++;
  }
  return count;
}

/** Call `cb` on each code point of `s` with saved charCodeAt and fromCodePoint; returns the first truthy cb
 * result, or undefined. Replaces `for..of` over a string so a patched `String.prototype[Symbol.iterator]` does
 * nothing. @param {string} s @param {(c: string) => unknown} cb */
export function someCodePoint(s, cb) {
  const n = s.length;
  for (let i = 0; i < n; i++) {
    const hi = apply(strCharCodeAt, s, [i]);
    let cp = hi;
    if (hi >= 0xD800 && hi <= 0xDBFF && i + 1 < n) {
      const lo = apply(strCharCodeAt, s, [i + 1]);
      if (lo >= 0xDC00 && lo <= 0xDFFF) { cp = ((hi - 0xD800) * 0x400) + (lo - 0xDC00) + 0x10000; i++; }
    }
    const r = cb(apply(strFromCodePoint, undefined, [cp]));
    if (r) return r;
  }
  return undefined;
}
