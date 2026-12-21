// The one read of what the binding audit is given. It runs beside page code that may replace a Reflect, Object,
// Array, Map, String, RegExp, JSON or WeakMap member, or plant a getter, setter or key on Object.prototype or
// Array.prototype, so every built-in it uses is taken here, at load, and called through the saved Reflect.apply.
// One reader serves one call: one WeakMap memo, one failure cache, one budget and one private stop token. Each
// object's keys are read once and each key's descriptor once, string and symbol keys alike, so no getter runs, no
// prototype supplies a value and a proxy cannot answer twice. An accessor reads as an own `undefined`, as the audit's
// own-data reads always did. Records are copied with no prototype and lists as lists, holes kept, each key keeping
// whether it is enumerable. A function or callable proxy (refused before any trap), a list whose index keys reach
// its own `length` or whose `length` is no whole number from 0 to 2^32 - 1, a cycle, content past MAX_DEPTH levels
// and a call past MAX_STEPS steps are unreadable: one TypeError with code `binding-audit-unreadable`.

const GLOBAL = globalThis, REFLECT = GLOBAL.Reflect, OBJECT = GLOBAL.Object, STRING = GLOBAL.String.prototype;
export const apply = REFLECT.apply;
const construct = REFLECT.construct, ownKeys = REFLECT.ownKeys, describe = REFLECT.getOwnPropertyDescriptor;
const define = REFLECT.defineProperty, freeze = OBJECT.freeze, hasOwn = OBJECT.hasOwn, keysOf = OBJECT.keys;
const isArray = GLOBAL.Array.isArray, isInteger = GLOBAL.Number.isInteger, sort = GLOBAL.Array.prototype.sort;
const exec = GLOBAL.RegExp.prototype.exec, slice = STRING.slice, startsWith = STRING.startsWith;
const charCodeAt = STRING.charCodeAt, stringify = GLOBAL.JSON.stringify, finite = GLOBAL.Number.isFinite;
const SavedWeakMap = GLOBAL.WeakMap, weakGet = SavedWeakMap.prototype.get, weakSet = SavedWeakMap.prototype.set;
const SavedMap = GLOBAL.Map, mapGet = SavedMap.prototype.get, mapSet = SavedMap.prototype.set;
const mapHas = SavedMap.prototype.has;
export const SavedTypeError = GLOBAL.TypeError;

export const MAX_DEPTH = 256;
export const MAX_STEPS = 1 << 20;
const FAILED = freeze({ __proto__: null }), ACTIVE = freeze({ __proto__: null }), NONE = freeze({ __proto__: null });

/** Defines `value` at `key` as data: the descriptor has no prototype, and no setter runs.
 * @param {object} target @param {PropertyKey} key @param {unknown} value @param {boolean} [enumerable] */
export function put(target, key, value, enumerable = true) {
  const entry = { __proto__: null, value, writable: true, enumerable, configurable: true };
  apply(define, undefined, [target, key, /** @type {PropertyDescriptor} */ (entry)]);
}
/** Appends as data, so no Array.prototype setter runs. @template T @param {T[]} list @param {T} value */
export const append = (list, value) => put(list, list.length, value);
/** @param {object} record @param {PropertyKey} key */
export const has = (record, key) => apply(hasOwn, undefined, [record, key]);
/** A copy's own value at `key`; anything that is no object has none. @param {unknown} value @param {PropertyKey} key */
export const get = (value, key) => value !== null && typeof value === 'object' && has(value, key) ? value[key]
  : undefined;
/** @param {unknown} value @returns {value is unknown[]} */
export const listed = (value) => apply(isArray, undefined, [value]);
/** A copy's enumerable own string keys, in order. @param {object} value @returns {string[]} */
export const keys = (value) => apply(keysOf, undefined, [value]);
/** Every own key of a copy, in order. @param {object} value @returns {PropertyKey[]} */
export const allKeys = (value) => apply(ownKeys, undefined, [value]);
/** Whether a copy's own key is enumerable. @param {object} value @param {PropertyKey} key */
export const shown = (value, key) => apply(describe, undefined, [value, key])?.enumerable === true;
/** @param {RegExp} pattern @param {string} text */
export const matches = (pattern, text) => apply(exec, pattern, [text]) !== null;
/** @param {string} text @param {number} start @param {number} [end] */
export const cut = (text, start, end = text.length) => apply(slice, text, [start, end]);
/** @param {string} text @param {string} start */
export const opens = (text, start) => apply(startsWith, text, [start]);
/** A Map built here. */
export const newMap = () => construct(SavedMap, []);
/** @param {Map<unknown, unknown>} map @param {unknown} key */
export const mapAt = (map, key) => apply(mapGet, map, [key]);
/** @param {Map<unknown, unknown>} map @param {unknown} key */
export const mapHolds = (map, key) => apply(mapHas, map, [key]);
/** @param {Map<unknown, unknown>} map @param {unknown} key @param {unknown} value */
export const mapPut = (map, key, value) => { apply(mapSet, map, [key, value]); };
/** The array index `key` names (0 to 2^32 - 2), else -1. @param {PropertyKey} key */
function indexOf(key) {
  if (typeof key !== 'string' || key.length === 0 || key.length > 10) return -1;
  if (key.length > 1 && apply(charCodeAt, key, [0]) === 48) return -1;
  let index = 0;
  for (let i = 0; i < key.length; i++) {
    const c = apply(charCodeAt, key, [i]);
    if (c < 48 || c > 57) return -1;
    index = index * 10 + (c - 48);
  }
  return index < 0xffffffff ? index : -1;
}

/** The refusal for what no reader can read. */
export function unreadable() {
  const error = new SavedTypeError('binding audit input must be plain readable data');
  put(error, 'code', 'binding-audit-unreadable', false);
  return error;
}

/** An object's own keys and values, read once, in records with no prototype that only this file writes.
 * @typedef {{ list: boolean, length: number, size: number, keys: Record<number, PropertyKey>,
 *   values: Record<number, unknown>, shown: Record<number, boolean>, copy: unknown, height: number }} Entry */
/** @param {unknown} value @param {number} height */
const kid = (value, height) => /** @type {{ value: unknown, height: number }} */ ({ __proto__: null, value, height });

/** A reader for one call. `copy` gives a value's copy; `charge` spends the call's budget for work done on copies
 * (walks over shared parts, sort comparisons, deep compares). Both throw the call's own `stop`. */
export function auditReader() {
  const memo = construct(SavedWeakMap, []);
  const budget = { __proto__: null, steps: 0, stop: freeze({ __proto__: null }) };
  /** @param {number} steps */
  const charge = (steps) => {
    budget.steps += steps;
    if (budget.steps > MAX_STEPS) throw budget.stop;
  };
  /** @param {object} value @param {number} depth @returns {Entry} */
  const describeOnce = (value, depth) => {
    const list = apply(isArray, undefined, [value]), all = apply(ownKeys, undefined, [value]);
    charge(all.length);
    const entry = /** @type {Entry} */ ({ __proto__: null, list, length: -1, size: 0, keys: { __proto__: null },
      values: { __proto__: null }, shown: { __proto__: null }, copy: NONE, height: 0 });
    if (list) {
      const size = apply(describe, undefined, [value, 'length']);
      charge(1);
      if (depth + 1 > MAX_DEPTH || size === undefined || !has(size, 'value')) throw budget.stop;
      const length = size.value;
      if (!apply(isInteger, undefined, [length]) || length < 0 || length > 0xffffffff) throw budget.stop;
      let indexes = 0;
      for (let i = 0; i < all.length; i++) {
        const index = indexOf(all[i]);
        if (index >= length) throw budget.stop;
        if (index >= 0) indexes++;
      }
      // Each hole is read as `undefined` by the audit, so it costs a step like an item.
      charge(length - indexes);
      entry.length = length;
    }
    for (let i = 0; i < all.length; i++) {
      const key = all[i];
      if (list && key === 'length') continue;
      const slot = apply(describe, undefined, [value, key]);
      if (slot === undefined) continue;
      const at = entry.size++;
      entry.keys[at] = key;
      entry.values[at] = has(slot, 'value') ? slot.value : undefined;
      entry.shown[at] = slot.enumerable === true;
    }
    return entry;
  };
  /** @param {object} value @param {number} depth @returns {Entry} */
  const read = (value, depth) => {
    const known = apply(weakGet, memo, [value]);
    if (known === FAILED) throw budget.stop;
    if (known !== undefined) return known;
    try {
      const entry = describeOnce(value, depth);
      apply(weakSet, memo, [value, entry]);
      return entry;
    } catch {
      apply(weakSet, memo, [value, FAILED]);
      throw budget.stop;
    }
  };
  /** @param {unknown} value @param {number} depth @returns {{ value: unknown, height: number }} */
  const copyAt = (value, depth) => {
    charge(1);
    if (depth > MAX_DEPTH || typeof value === 'function') throw budget.stop;
    if (value === null || typeof value !== 'object') return kid(value, 0);
    const entry = read(value, depth);
    if (entry.copy === ACTIVE || entry.copy === FAILED) throw budget.stop;
    if (entry.copy !== NONE) {
      // A list's length is a step each time the list is met, shared or not.
      if (entry.list) charge(1);
      if (depth + entry.height > MAX_DEPTH) throw budget.stop;
      return kid(entry.copy, entry.height);
    }
    entry.copy = ACTIVE;
    /** @type {Record<PropertyKey, unknown> | unknown[]} */ const out = entry.list ? [] : { __proto__: null };
    let height = entry.list ? 1 : 0;
    try {
      for (let i = 0; i < entry.size; i++) {
        const next = copyAt(entry.values[i], depth + 1);
        if (next.height + 1 > height) height = next.height + 1;
        put(out, entry.keys[i], next.value, entry.shown[i]);
      }
      // A list's length is never configurable, so it is defined as writable only: trailing holes are kept.
      if (entry.list && !apply(define, undefined, [out, 'length', { __proto__: null, value: entry.length,
        writable: true }])) throw budget.stop;
    } catch {
      entry.copy = FAILED;
      throw budget.stop;
    }
    entry.copy = out;
    entry.height = height;
    return kid(out, height);
  };
  /** @param {unknown} value */
  const copy = (value) => copyAt(value, 0).value;
  return { __proto__: null, copy, charge, stop: budget.stop };
}

/** @typedef {ReturnType<typeof auditReader>} Reader */

/** Strings sorted by UTF-16 code units, as a bare sort orders them, each comparison charged.
 * @param {string[]} list @param {Reader} reader */
export function sorted(list, reader) {
  /** @param {string} a @param {string} b */
  const order = (a, b) => {
    reader.charge(1);
    return a < b ? -1 : a > b ? 1 : 0;
  };
  return apply(sort, list, [order]);
}

/** A copy as JSON.stringify writes it, each part charged: no toJSON or prototype is consulted, as none is on a
 * copy. @param {unknown} value @param {Reader} reader @returns {string | undefined} */
export function json(value, reader) {
  reader.charge(1);
  if (typeof value === 'string' || typeof value === 'boolean' || value === null) {
    return apply(stringify, undefined, [value]);
  }
  if (typeof value === 'number') return apply(finite, undefined, [value]) ? apply(stringify, undefined, [value])
    : 'null';
  if (typeof value === 'bigint') throw new SavedTypeError('Do not know how to serialize a BigInt');
  if (value === null || typeof value !== 'object') return undefined;
  let out = '';
  if (listed(value)) {
    for (let i = 0; i < value.length; i++) out += `${i ? ',' : ''}${json(get(value, `${i}`), reader) ?? 'null'}`;
    return `[${out}]`;
  }
  const names = keys(value);
  for (let i = 0; i < names.length; i++) {
    const part = json(get(value, names[i]), reader);
    if (part !== undefined) out += `${out ? ',' : ''}${apply(stringify, undefined, [names[i]])}:${part}`;
  }
  return `{${out}}`;
}
