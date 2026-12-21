// What place.js reads from its caller: the section and the op, by one reader per call with every built-in taken at
// load. Each object's kind, prototype and own keys are read once and each string key described once, into one WeakMap
// memo that also keeps a failure, checked before a live read, so an alias or a shared subtree meets no trap twice.
// Every own key is charged, string or symbol, enumerable or not; a list's length costs a step and sits a level
// deeper; a shared subtree costs its whole size and height each time it is met, as its copy is built again. A step
// past STEPS or a value past DEPTH, a function, an accessor, a cycle, another prototype, a lying length or a trap that
// throws is a refusal, never what a trap threw. Records are copied onto a null prototype; lists keep their holes.

const SavedReflect = Reflect, SavedObject = Object, SavedArray = Array, SavedString = String, SavedError = Error;
const SavedWeakMap = WeakMap;
const apply = SavedReflect.apply, construct = SavedReflect.construct, define = SavedReflect.defineProperty;
const describe = SavedReflect.getOwnPropertyDescriptor, ownKeys = SavedReflect.ownKeys;
const protoOf = SavedReflect.getPrototypeOf, hasOwn = SavedObject.hasOwn, isArray = SavedArray.isArray;
const create = SavedObject.create, charCodeAt = SavedString.prototype.charCodeAt;
const weakGet = SavedWeakMap.prototype.get, weakSet = SavedWeakMap.prototype.set, weakHas = SavedWeakMap.prototype.has;
const OBJECT = SavedObject.prototype, ARRAY = SavedArray.prototype;

/** How many values, own keys and lengths one call may read. */
export const STEPS = 1 << 20;
/** How deep a value, or a list's length, may sit. */
export const DEPTH = 256;

/** Defines `value` at `key` as plain data; no setter runs. @param {object} target @param {PropertyKey} key
 * @param {unknown} value */
export function put(target, key, value) {
  apply(define, undefined, [target, key, /** @type {PropertyDescriptor} */ ({ __proto__: null, value,
    enumerable: true, writable: true, configurable: true })]);
}
/** @param {unknown} v @returns {v is unknown[]} */
export const isList = (v) => v !== null && typeof v === 'object' && apply(isArray, undefined, [v]);
/** An object that is no list. @param {unknown} v @returns {v is Record<string, unknown>} */
export const isRecord = (v) => v !== null && typeof v === 'object' && !apply(isArray, undefined, [v]);
/** Whether an object built here has `key` as its own. @param {object} v @param {PropertyKey} key */
export const has = (v, key) => apply(hasOwn, undefined, [v, key]);
/** The own value at `key` of a value built here; never one a prototype supplies. @param {unknown} v
 * @param {PropertyKey} key @returns {unknown} */
export const own = (v, key) => v !== null && typeof v === 'object' && has(v, key)
  ? /** @type {Record<PropertyKey, unknown>} */ (v)[key] : undefined;
/** A list's length as built here. @param {unknown[]} list @returns {number} */
const lengthOf = (list) => /** @type {number} */ (own(list, 'length'));
/** Sets a list's length, keeping trailing holes. @param {unknown[]} list @param {number} length */
export const setLength = (list, length) =>
  apply(define, undefined, [list, 'length', /** @type {PropertyDescriptor} */ ({ __proto__: null, value: length,
    writable: true })]);

/** Text for a refusal: a primitive as a template writes it, by the saved String; never an object or a symbol.
 * @param {unknown} v */
export const shown = (v) => v === null || (typeof v !== 'object' && typeof v !== 'function' && typeof v !== 'symbol')
  ? SavedString(v) : 'that';

/** An op that is refused: `code` says why, `findings` holds the seam 1 faults it would have made. */
export class OpRefused extends SavedError {
  // Fields are defined, never assigned, so a setter on a prototype never runs; the constructor puts their values.
  /** @type {string} */ code = '';
  /** @type {import('../model/types.js').Finding[]} */ findings = [];
  /** @param {string} code @param {string} message @param {import('../model/types.js').Finding[]} [findings] */
  constructor(code, message, findings = []) {
    super(message);
    put(this, 'name', 'OpRefused');
    put(this, 'code', code);
    put(this, 'findings', findings);
  }
}

/** A fresh copy of data built here: null-prototype records, lists with their holes and length.
 * @param {unknown} data @returns {unknown} */
export function dup(data) {
  if (data === null || typeof data !== 'object') return data;
  const keys = apply(ownKeys, undefined, [data]);
  if (isList(data)) {
    /** @type {unknown[]} */ const to = [];
    for (let i = 0; i < keys.length; i++) if (keys[i] !== 'length') put(to, keys[i], dup(own(data, keys[i])));
    setLength(to, lengthOf(data));
    return to;
  }
  const to = create(null);
  for (let i = 0; i < keys.length; i++) put(to, keys[i], dup(own(data, keys[i])));
  return to;
}

/** The array index `key` names (0 to 2^32 - 2), else -1. @param {string} key */
function indexOf(key) {
  if (key.length === 0 || key.length > 10 || (key.length > 1 && apply(charCodeAt, key, [0]) === 48)) return -1;
  let index = 0;
  for (let i = 0; i < key.length; i++) {
    const c = apply(charCodeAt, key, [i]);
    if (c < 48 || c > 57) return -1;
    index = index * 10 + (c - 48);
  }
  return index < 0xffffffff ? index : -1;
}

/** @typedef {{ __proto__: null, list: boolean, length: number, keys: (string | number)[], values: unknown[],
 *   data: boolean[] }} Raw */
/** @typedef {{ __proto__: null, copy: unknown, weight: number, height: number }} Seen */

/** The reader for one call. `copy` is a copy of `value`, or throws OpRefused(code) with `what`'s words. `fields` reads
 * one record's own enumerable keys, leaving each value as given, or `accessor` for an accessor. */
export function placeReader() {
  /** @type {WeakMap<object, Raw | object>} */ const raws = construct(SavedWeakMap, []);
  /** @type {WeakMap<object, Seen | object>} */ const seen = construct(SavedWeakMap, []);
  // This call's own tokens: made here and never handed to a trap, so no catch can meet them.
  const stop = { __proto__: null, message: '' }, accessor = { __proto__: null };
  const FAILED = { __proto__: null }, FAILED_LIST = { __proto__: null }, OPEN = { __proto__: null };
  let steps = 0, height = 0;

  /** @param {string} message @returns {never} */
  const halt = (message) => { stop.message = message; throw stop; };
  /** @param {number} count */
  const charge = (count) => { steps += count; if (steps > STEPS) halt(`it holds more than ${STEPS} reads`); };
  /** @param {number} depth */
  const deep = (depth) => { if (depth > DEPTH) halt(`it nests deeper than ${DEPTH}`); };
  /** @param {object} value @param {boolean} list @param {string} message @returns {never} */
  const fail = (value, list, message) => {
    apply(weakSet, raws, [value, list ? FAILED_LIST : FAILED]);
    return halt(message);
  };
  /** One live read: a throw becomes this call's refusal. @template T @param {object} value @param {() => T} get
   * @param {boolean} list @returns {T} */
  const live = (value, get, list) => { try { return get(); } catch { return fail(value, list, 'a trap threw'); } };

  /** The one read of `object` this call makes. @param {object} object @returns {Raw} */
  function rawOf(object) {
    const known = apply(weakHas, raws, [object]) ? apply(weakGet, raws, [object]) : undefined;
    if (known === FAILED_LIST) return halt('a list in it cannot be read');
    if (known === FAILED) return halt('an object in it cannot be read');
    if (known !== undefined) return /** @type {Raw} */ (known);
    const list = live(object, () => apply(isArray, undefined, [object]), false);
    const proto = live(object, () => apply(protoOf, undefined, [object]), list);
    if (proto !== null && proto !== (list ? ARRAY : OBJECT)) return fail(object, list, 'it has another prototype');
    const keys = live(object, () => apply(ownKeys, undefined, [object]), list);
    charge(keys.length);
    let length = 0;
    if (list) {
      charge(1);
      const entry = live(object, () => apply(describe, undefined, [object, 'length']), true);
      const len = entry !== undefined && has(entry, 'value') ? entry.value : undefined;
      if (typeof len !== 'number' || len >>> 0 !== len) return fail(object, true, 'a list has no length');
      length = len;
    }
    /** @type {Raw} */ const raw = { __proto__: null, list, length, keys: [], values: [], data: [] };
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      if (typeof key !== 'string' || (list && key === 'length')) continue;
      const at = list ? indexOf(key) : -1;
      if (list && !(at >= 0 && at < length)) return fail(object, true, 'a list has a key no list has');
      const entry = live(object, () => apply(describe, undefined, [object, key]), list);
      if (entry === undefined || !has(entry, 'enumerable') || entry.enumerable !== true) {
        if (list) return fail(object, true, 'a list has a hidden item');
        continue;
      }
      const data = has(entry, 'value'), n = raw.keys.length;
      put(raw.keys, n, list ? at : key);
      put(raw.values, n, data ? entry.value : undefined);
      put(raw.data, n, data);
    }
    apply(weakSet, raws, [object, raw]);
    return raw;
  }

  /** @param {unknown} value @param {number} depth @returns {unknown} */
  function visit(value, depth) {
    charge(1);
    deep(depth);
    height = 0;
    // A callable, like a symbol, is refused before a key or trap of it is read.
    if (typeof value === 'function' || typeof value === 'symbol') return halt('it holds a function or a symbol');
    if (value === null || typeof value !== 'object') return value;
    const known = apply(weakHas, seen, [value]) ? apply(weakGet, seen, [value]) : undefined;
    if (known === OPEN) return halt('it holds itself');
    if (known !== undefined) {
      const memo = /** @type {Seen} */ (known);
      charge(memo.weight - 1);
      deep(depth + memo.height);
      height = memo.height;
      return dup(memo.copy);
    }
    const before = steps - 1, raw = rawOf(value);
    apply(weakSet, seen, [value, OPEN]);
    /** @type {unknown[] | Record<string, unknown>} */ const copy = raw.list ? [] : create(null);
    if (raw.list) deep(depth + 1);
    let tallest = raw.list ? 0 : -1;
    for (let i = 0; i < raw.keys.length; i++) {
      if (!raw.data[i]) return fail(value, raw.list, 'it holds an accessor');
      put(copy, raw.keys[i], visit(raw.values[i], depth + 1));
      if (height > tallest) tallest = height;
    }
    if (raw.list) setLength(/** @type {unknown[]} */ (copy), raw.length);
    height = tallest + 1;
    /** @type {Seen} */ const memo = { __proto__: null, copy, weight: steps - before, height };
    apply(weakSet, seen, [value, memo]);
    return copy;
  }

  /** @param {() => unknown} read @param {string} code @param {string} what */
  function run(read, code, what) {
    try {
      return read();
    } catch (error) {
      if (error === stop) throw new OpRefused(code, `${what} cannot be read as data: ${stop.message}`);
      throw error;
    }
  }
  return {
    accessor,
    /** @param {unknown} value @param {string} code @param {string} what */
    copy: (value, code, what) => run(() => visit(value, 0), code, what),
    /** A null-prototype record of `value`'s own enumerable keys, or null for no plain record. @param {unknown} value
     * @param {string} code @param {string} what @returns {Record<string, unknown> | null} */
    fields: (value, code, what) => /** @type {Record<string, unknown> | null} */ (run(() => {
      if (value === null || typeof value !== 'object') return null;
      charge(1);
      const raw = rawOf(value), out = create(null);
      if (raw.list) return null;
      for (let i = 0; i < raw.keys.length; i++) put(out, raw.keys[i], raw.data[i] ? raw.values[i] : accessor);
      return out;
    }, code, what)),
  };
}
