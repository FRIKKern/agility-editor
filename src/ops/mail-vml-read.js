// What the VML builders and auditor read from their caller: the options, as own data, once per call, and the String,
// RegExp, Number, Math, Map, URL and error members they use, each taken here at load and called through the saved
// Reflect.apply. Every object is described once through one memo the call shares: one key list and one descriptor
// per key, so no getter, setter, trap-supplied prototype or planted Array.prototype index decides a value. Records are
// copied with no prototype and lists as exact lists. A function, an accessor, a key with no descriptor, a list whose
// keys are not exactly its indexes and `length`, a cycle, content past MAX_DEPTH levels and a call past MAX_VISITS
// steps are unreadable: one TypeError with code `vml-unreadable`, never a hang, a stack overflow or what a trap threw.

const GLOBAL = globalThis, REFLECT = GLOBAL.Reflect, OBJECT = GLOBAL.Object, STRING = GLOBAL.String.prototype;
export const apply = REFLECT.apply;
const construct = REFLECT.construct, ownKeys = REFLECT.ownKeys, describe = REFLECT.getOwnPropertyDescriptor;
const define = REFLECT.defineProperty, freeze = OBJECT.freeze, hasOwn = OBJECT.hasOwn;
const isArray = GLOBAL.Array.isArray, exec = GLOBAL.RegExp.prototype.exec, SavedRegExp = GLOBAL.RegExp;
const charCodeAt = STRING.charCodeAt, slice = STRING.slice, trim = STRING.trim, trimEnd = STRING.trimEnd;
const lower = STRING.toLowerCase, startsWith = STRING.startsWith, canParse = GLOBAL.URL.canParse;
const SavedWeakMap = GLOBAL.WeakMap, weakGet = SavedWeakMap.prototype.get, weakSet = SavedWeakMap.prototype.set;
const SavedMap = GLOBAL.Map, mapGet = SavedMap.prototype.get, mapSet = SavedMap.prototype.set;
export const isInteger = GLOBAL.Number.isInteger, toNumber = GLOBAL.Number, parseInteger = GLOBAL.parseInt;
export const fromCodePoint = GLOBAL.String.fromCodePoint, floor = GLOBAL.Math.floor, least = GLOBAL.Math.min;
export const round = GLOBAL.Math.round, SavedTypeError = GLOBAL.TypeError, SavedRangeError = GLOBAL.RangeError;

export const MAX_DEPTH = 256;
export const MAX_VISITS = 1 << 20;
/** What a record's own key holds when it has none, apart from an own `undefined`. */
export const MISSING = freeze({ __proto__: null });
const FAILED = freeze({ __proto__: null }), ACTIVE = freeze({ __proto__: null }), NONE = freeze({ __proto__: null });

/** @param {object} target @param {PropertyKey} key @param {unknown} value @param {boolean} [enumerable] */
export function put(target, key, value, enumerable = true) {
  const entry = { __proto__: null, value, writable: true, enumerable, configurable: true };
  apply(define, undefined, [target, key, /** @type {PropertyDescriptor} */ (entry)]);
}
/** Appends as plain data, so no Array.prototype setter runs. @template T @param {T[]} list @param {T} value */
export const append = (list, value) => put(list, list.length, value);
/** @param {object} record @param {PropertyKey} key */
export const has = (record, key) => apply(hasOwn, undefined, [record, key]);
/** @param {RegExp} pattern @param {string} text @returns {RegExpExecArray | null} */
export const run = (pattern, text) => apply(exec, pattern, [text]);
/** @param {RegExp} pattern @param {string} text */
export const matches = (pattern, text) => run(pattern, text) !== null;
/** @param {string} source @param {string} flags */
export const pattern = (source, flags) => /** @type {RegExp} */ (construct(SavedRegExp, [source, flags]));
/** @param {string} text @param {number} start @param {number} [end] */
export const cut = (text, start, end = text.length) => apply(slice, text, [start, end]);
/** @param {string} text @param {number} at */
export const codeAt = (text, at) => apply(charCodeAt, text, [at]);
/** @param {string} text */
export const trimmed = (text) => apply(trim, text, []);
/** @param {string} text */
export const trimmedEnd = (text) => apply(trimEnd, text, []);
/** @param {string} text */
export const lowered = (text) => apply(lower, text, []);
/** @param {string} text @param {string} start @param {number} at */
export const opensAt = (text, start, at) => apply(startsWith, text, [start, at]);
/** @param {string} url */
export const parses = (url) => apply(canParse, undefined, [url]) === true;
/** A Map built here. @returns {Map<unknown, unknown>} */
export const newMap = () => construct(SavedMap, []);
/** @param {Map<unknown, unknown>} map @param {unknown} key */
export const mapAt = (map, key) => apply(mapGet, map, [key]);
/** @param {Map<unknown, unknown>} map @param {unknown} key @param {unknown} value */
export const mapPut = (map, key, value) => { apply(mapSet, map, [key, value]); };

/** The array index `key` names (0 to 2^32 - 2), else -1. @param {string} key */
function indexOf(key) {
  if (key.length === 0 || key.length > 10 || (key.length > 1 && codeAt(key, 0) === 48)) return -1;
  let index = 0;
  for (let i = 0; i < key.length; i++) {
    const c = codeAt(key, i);
    if (c < 48 || c > 57) return -1;
    index = index * 10 + (c - 48);
  }
  return index < 0xffffffff ? index : -1;
}

/** An object's own keys, values and enumerability, in records with no prototype that only this file writes, so no
 * planted index setter runs and a long list is no slow array growth. @typedef {{ list: boolean, size: number,
 *   keys: Record<number, PropertyKey>, values: Record<number, unknown>, shown: Record<number, boolean>,
 *   copy: unknown, height: number }} Entry */
/** @param {unknown} value @param {number} height */
const kid = (value, height) => /** @type {{ value: unknown, height: number }} */ ({ __proto__: null, value, height });

/** The refusal for what no reader can read. */
export function unreadable() {
  const error = new SavedTypeError('VML options must be plain readable data');
  put(error, 'code', 'vml-unreadable', false);
  return error;
}

/** A reader for one call: one memo and one budget for everything it reads. `copy` gives a value's plain copy and
 * `entry` an object's own keys and values; both throw the call's own `stop` for anything unreadable, and an object
 * that once failed fails again without a second read. */
export function vmlReader() {
  const memo = construct(SavedWeakMap, []);
  const budget = { __proto__: null, visits: 0, stop: freeze({ __proto__: null }) };
  /** @param {number} steps */
  const charge = (steps) => {
    budget.visits += steps;
    if (budget.visits > MAX_VISITS) throw budget.stop;
  };
  /** One pass over an object's own keys, each described once. @param {object} value @returns {Entry} */
  const describeOnce = (value) => {
    const list = apply(isArray, undefined, [value]), keys = apply(ownKeys, undefined, [value]);
    charge(keys.length);
    const entry = /** @type {Entry} */ ({ __proto__: null, list, size: 0, keys: { __proto__: null },
      values: { __proto__: null }, shown: { __proto__: null }, copy: NONE, height: 0 });
    let length = -1;
    if (list) {
      const size = apply(describe, undefined, [value, 'length']);
      if (size === undefined || !has(size, 'value')) throw budget.stop;
      length = size.value;
      if (!isInteger(length) || length < 0 || length > 0xffffffff || keys.length !== length + 1) throw budget.stop;
      let named = 0;
      for (let i = 0; i < keys.length; i++) {
        const key = keys[i];
        if (typeof key !== 'string') throw budget.stop;
        if (key === 'length') named++;
        else {
          const index = indexOf(key);
          if (index < 0 || index >= length) throw budget.stop;
        }
      }
      if (named !== 1) throw budget.stop;
    }
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      if (list && key === 'length') continue;
      const slot = apply(describe, undefined, [value, key]);
      if (slot === undefined || !has(slot, 'value')) throw budget.stop;
      const at = entry.size++;
      entry.keys[at] = list ? indexOf(/** @type {string} */ (key)) : key;
      entry.values[at] = slot.value;
      entry.shown[at] = slot.enumerable === true;
    }
    return entry;
  };
  /** @param {object} value @returns {Entry} */
  const read = (value) => {
    const known = apply(weakGet, memo, [value]);
    if (known === FAILED) throw budget.stop;
    if (known !== undefined) return known;
    try {
      const entry = describeOnce(value);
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
    const entry = read(value);
    if (entry.copy === ACTIVE || entry.copy === FAILED) throw budget.stop;
    if (entry.copy !== NONE) {
      if (depth + entry.height > MAX_DEPTH) throw budget.stop;
      return kid(entry.copy, entry.height);
    }
    entry.copy = ACTIVE;
    /** @type {Record<string, unknown> | unknown[]} */ const out = entry.list ? [] : { __proto__: null };
    let height = 0;
    try {
      for (let i = 0; i < entry.size; i++) {
        const next = copyAt(entry.values[i], depth + 1);
        if (next.height + 1 > height) height = next.height + 1;
        put(out, entry.keys[i], next.value, entry.shown[i]);
      }
    } catch {
      entry.copy = FAILED;
      throw budget.stop;
    }
    entry.copy = out;
    entry.height = height;
    return kid(out, height);
  };
  /** @param {unknown} value */
  const entryOf = (value) => {
    charge(1);
    if (value === null || typeof value !== 'object') throw budget.stop;
    return read(value);
  };
  /** @param {unknown} value */
  const copy = (value) => copyAt(value, 0).value;
  /** One visit for an argument read only by `typeof`: charged, and refused when callable. @param {unknown} value */
  const visit = (value) => {
    charge(1);
    if (typeof value === 'function') throw budget.stop;
  };
  return { __proto__: null, copy, entry: entryOf, copyAt, visit, stop: budget.stop };
}

/** The options of one call, read through one reader, as a record with no prototype whose values are plain copies.
 * `undefined` is no options; `null` is refused as before; any other primitive has no own options; a list is read
 * whole, as any value is, and has none either. `others`, the call's other arguments in a list built by the caller
 * here, are read only by `typeof`: one visit each, charged to the same budget, and refused when callable.
 * @param {unknown} options @param {unknown[]} others @returns {Record<string, unknown>} */
export function readOptions(options, others) {
  const reader = vmlReader();
  /** @type {Record<string, unknown>} */ const out = { __proto__: null };
  if (options === null) throw new SavedTypeError('VML options must be an object or undefined');
  try {
    for (let i = 0; i < others.length; i++) reader.visit(others[i]);
    if (options === null || typeof options !== 'object') {
      reader.visit(options);
      return out;
    }
    const given = reader.entry(options);
    if (given.list) {
      reader.copyAt(options, 0);
      return out;
    }
    for (let i = 0; i < given.size; i++) put(out, given.keys[i], reader.copyAt(given.values[i], 1).value);
  } catch (error) {
    if (error === reader.stop) throw unreadable();
    throw error;
  }
  return out;
}

/** A read option's value, `fallback` when it has none or holds `undefined`, as destructuring defaults did.
 * @param {Record<string, unknown>} options @param {string} key @param {unknown} [fallback] */
export function option(options, key, fallback) {
  const value = has(options, key) ? options[key] : MISSING;
  return value === MISSING || value === undefined ? fallback : value;
}
