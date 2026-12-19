// What copy-stress.js reads from its caller, as own data, beside page code that may replace a Reflect, Object, Array,
// Number or WeakMap member: each is taken here, at load, and called through the saved Reflect.apply.
// One reader serves one public call, and every argument of that call goes through its one WeakMap memo, which also
// keeps refusals and is asked before any live check. A callable is refused before any key or trap of it is read.
// An object's list kind and prototype are read first, then its own keys, every one of them (string and symbol,
// enumerable or not, and a list's length) charged to the call before any is described. A symbol key refuses the
// object there; each string key is then described once, in its own order. No getter, setter or prototype member runs,
// and no trap runs after one that throws. A list keeps its holes, trailing ones too, as structuredClone keeps them.
// An accessor, a key that is not enumerable, a list key that is no index below its length, a prototype other than
// Object's or Array's (or none, for a record), a symbol value, a cycle and an object a trap makes unreadable are
// refused; so is data nested past DEPTH or read past STEPS. A memo hit is charged as a fresh read, a list's length
// costs a step and a level on every walk, so shared data costs what repeated data would, and every place a value sits
// gets a fresh copy. A refusal throws this call's own stop token, which only this reader turns into a TypeError.
import { apply, bare, construct, list, put, setLength } from './copy-stress-own.js';

const SavedReflect = Reflect, SavedObject = Object, SavedArray = Array, SavedNumber = Number;
const SavedWeakMap = WeakMap, SavedTypeError = TypeError;
const describe = SavedReflect.getOwnPropertyDescriptor, ownKeys = SavedReflect.ownKeys;
const protoOf = SavedReflect.getPrototypeOf, hasOwn = SavedObject.hasOwn, isArray = SavedArray.isArray;
const isInteger = SavedNumber.isInteger, OBJECT = SavedObject.prototype, ARRAY = SavedArray.prototype;
const weakGet = SavedWeakMap.prototype.get, weakSet = SavedWeakMap.prototype.set;

/** How many values and own keys one call may spend on its caller's data. */
export const STEPS = 500000;
/** How deep a value may sit below an argument. */
export const DEPTH = 128;
const MAX_LENGTH = 2 ** 32 - 1, OPEN = 1, DONE = 2, FAILED = 3;
const PLAIN = 'expected plain, acyclic data', UNREADABLE = 'expected readable data';
const ENUMERABLE = 'expected enumerable data properties', INDEX = 'expected a list of indices below its length';

/** A canonical array index, else -1. @param {string} key */
function indexOf(key) {
  const index = +key;
  return apply(isInteger, undefined, [index]) && index >= 0 && `${index}` === key ? index : -1;
}

/** @typedef {{ state: number, list: boolean, keys: string[], values: unknown[], length: number, weight: number,
 *   why: string }} Entry */

/** A per-call reader: `read` copies one argument at `path`; `charge` bills this call's budget; `failure` turns this
 * call's stop token into its TypeError and gives any other error back. */
export function reader() {
  /** @type {WeakMap<object, Entry>} */ const memo = construct(SavedWeakMap, []);
  const stop = bare(), state = /** @type {{ steps: number, why: string }} */ (bare());
  state.steps = 0;
  state.why = '';

  /** @param {string} path @param {string} why @returns {never} */
  function halt(path, why) {
    state.why = `${path}: ${why}`;
    throw stop;
  }
  /** @param {number} count @param {string} path */
  function charge(count, path) {
    state.steps += count;
    if (state.steps > STEPS) halt(path, `expected at most ${STEPS} reads`);
  }
  /** One own key's value, by its descriptor; an accessor, a hidden key or a trap's throw refuses.
   * @param {object} value @param {string} key @param {string} path @param {boolean} [length] */
  function slot(value, key, path, length = false) {
    /** @type {PropertyDescriptor | undefined} */ let entry;
    try {
      entry = apply(describe, undefined, [value, key]);
    } catch {
      return halt(path, UNREADABLE);
    }
    if (entry === undefined || !apply(hasOwn, undefined, [entry, 'value'])) halt(path, ENUMERABLE);
    if (!length && !(apply(hasOwn, undefined, [entry, 'enumerable']) && entry.enumerable === true)) {
      halt(path, ENUMERABLE);
    }
    return entry.value;
  }
  /** Reads `value`'s own data into `entry`. @param {object} value @param {Entry} entry @param {number} depth
   * @param {string} path */
  function fill(value, entry, depth, path) {
    /** @type {boolean} */ let isList;
    /** @type {object | null} */ let proto;
    /** @type {PropertyKey[]} */ let keys;
    try {
      isList = apply(isArray, undefined, [value]);
      proto = apply(protoOf, undefined, [value]);
    } catch {
      return halt(path, UNREADABLE);
    }
    if (isList ? proto !== ARRAY : proto !== OBJECT && proto !== null) halt(path, PLAIN);
    try {
      keys = apply(ownKeys, undefined, [value]);
    } catch {
      return halt(path, UNREADABLE);
    }
    const count = keys.length;
    charge(count, path);
    for (let i = 0; i < count; i++) if (typeof keys[i] !== 'string') halt(path, 'expected string keys');
    entry.list = isList;
    entry.weight = count;
    let length = -1;
    if (isList) {
      if (depth + 1 > DEPTH) halt(path, `expected data at most ${DEPTH} deep`);
      length = slot(value, 'length', `${path}.length`, true);
      if (typeof length !== 'number' || !apply(isInteger, undefined, [length]) || length < 0 || length > MAX_LENGTH) {
        halt(path, INDEX);
      }
    }
    const names = list(), values = list();
    for (let i = 0; i < count; i++) {
      const key = /** @type {string} */ (keys[i]);
      if (isList && key === 'length') continue;
      const index = isList ? indexOf(key) : 0;
      if (index < 0 || (isList && index >= length)) halt(path, INDEX);
      put(names, names.length, key);
      put(values, values.length, slot(value, key, isList ? `${path}[${key}]` : `${path}.${key}`));
    }
    entry.keys = names;
    entry.values = values;
    entry.length = length;
  }
  /** A fresh copy of a read entry, each value below it copied in turn. @param {Entry} entry @param {number} depth
   * @param {string} path */
  function build(entry, depth, path) {
    if (entry.list) {
      charge(1, `${path}.length`);
      if (depth + 1 > DEPTH) halt(path, `expected data at most ${DEPTH} deep`);
      const copy = list();
      for (let i = 0; i < entry.keys.length; i++) {
        const key = entry.keys[i];
        put(copy, key, copyOf(entry.values[i], depth + 1, `${path}[${key}]`));
      }
      setLength(copy, entry.length);
      return copy;
    }
    /** @type {Record<string, unknown>} */ const copy = {};
    for (let i = 0; i < entry.keys.length; i++) {
      const key = entry.keys[i];
      put(copy, key, copyOf(entry.values[i], depth + 1, `${path}.${key}`));
    }
    return copy;
  }
  /** A copy of `value` at `depth`. @param {unknown} value @param {number} depth @param {string} path
   * @returns {unknown} */
  function copyOf(value, depth, path) {
    charge(1, path);
    if (depth > DEPTH) halt(path, `expected data at most ${DEPTH} deep`);
    if (typeof value === 'function') halt(path, 'expected data, not a function');
    if (typeof value === 'symbol') halt(path, PLAIN);
    if (value === null || typeof value !== 'object') return value;
    /** @type {Entry | undefined} */ let entry = apply(weakGet, memo, [value]);
    if (entry !== undefined && entry.state === FAILED) {
      state.why = entry.why;
      throw stop;
    }
    if (entry !== undefined && entry.state === OPEN) halt(path, PLAIN);
    const fresh = entry === undefined;
    if (entry === undefined) {
      entry = /** @type {Entry} */ (bare());
      entry.state = OPEN;
      entry.weight = 0;
      entry.why = '';
      apply(weakSet, memo, [value, entry]);
    } else charge(entry.weight, path);
    let ok = false;
    try {
      if (fresh) fill(value, entry, depth, path);
      entry.state = OPEN;
      const copy = build(entry, depth, path);
      ok = true;
      return copy;
    } finally {
      if (ok) entry.state = DONE;
      else {
        entry.state = FAILED;
        entry.why = state.why;
      }
    }
  }
  return {
    /** A copy of one argument, its refusals at `path`. @param {unknown} value @param {string} path */
    read: (value, path) => copyOf(value, 0, path),
    charge,
    /** Refuses this call at `path`. @param {string} path @param {string} why @returns {never} */
    refuse: halt,
    /** @param {unknown} error */
    failure: (error) => error === stop ? construct(SavedTypeError, [`copy stress reads plain data: ${state.why}`])
      : error,
  };
}

/** @typedef {ReturnType<typeof reader>} Reader */
