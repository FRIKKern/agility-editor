// What import-fe.js reads from its caller, as own data, beside page code that may replace a Reflect, Object, Array,
// Number or WeakMap member: each is taken here, at load, and called through the saved Reflect.apply.
// One reader serves one public call, and every argument of that call goes through its one WeakMap memo. An object's
// list kind and prototype are read first, then its own keys, every one of them (string and symbol, enumerable or
// not, and a list's length) charged to the call before any is described. A symbol key refuses the object there; each
// string key is then described once, in code-unit order for a record (each comparison charged) and by index for a
// list. No getter, setter or prototype member runs, and no trap runs after one that throws.
// An accessor, a key that is not enumerable, a hole, a key a list cannot hold, a length its keys belie, a prototype
// other than Object's or Array's (or none, for a record), a callable, a cycle and an object a trap makes unreadable
// are refused; so is data nested past DEPTH or read past STEPS. The memo is asked first, so no object is read twice:
// a refusal is kept and given again, and a proxy revoked after its read keeps its first answer. A memo hit is charged
// as a fresh read, so shared data costs what repeated data would, and every place a value sits gets a fresh copy.
import { apply, cut, put, record, refuse, sortedBy } from './import-fe-own.js';

const SavedReflect = Reflect, SavedObject = Object, SavedArray = Array, SavedNumber = Number;
const SavedWeakMap = WeakMap;
const construct = SavedReflect.construct, describe = SavedReflect.getOwnPropertyDescriptor;
const ownKeys = SavedReflect.ownKeys, protoOf = SavedReflect.getPrototypeOf, hasOwn = SavedObject.hasOwn;
const isArray = SavedArray.isArray, isFinite = SavedNumber.isFinite, isInteger = SavedNumber.isInteger;
const isSafeInteger = SavedNumber.isSafeInteger, OBJECT = SavedObject.prototype, ARRAY = SavedArray.prototype;
const weakGet = SavedWeakMap.prototype.get, weakSet = SavedWeakMap.prototype.set;

/** How many values, own keys and comparisons one call may spend on its caller's data. */
export const STEPS = 500000;
/** How deep a value may sit below an argument. */
export const DEPTH = 128;
const PLAIN = 'expected acyclic JSON data', UNREADABLE = 'expected plain, acyclic data';
const ENUMERABLE = 'expected enumerable data properties', DENSE = 'expected a dense list';
const OPEN = 1, DONE = 2, FAILED = 3;

/** A canonical array index, else -1. @param {PropertyKey} key */
function indexOf(key) {
  if (typeof key !== 'string') return -1;
  const index = +key;
  return apply(isInteger, undefined, [index]) && index >= 0 && `${index}` === key ? index : -1;
}
/** @param {string} a @param {string} b */
const byCodeUnit = (a, b) => a < b ? -1 : a > b ? 1 : 0;

/** @typedef {{ state: number, list: boolean, names: string[], items: unknown[], fields: Record<string, unknown>,
 *   weight: number, suffix: string, why: string }} Entry */

/** A per-call reader: `read` copies one argument at `path`; `charge` bills this call's budget. */
export function reader() {
  /** @type {WeakMap<object, Entry>} */ const memo = construct(SavedWeakMap, []);
  const budget = { __proto__: null, steps: 0 }, last = { __proto__: null, path: '', why: '' };

  /** @param {string} path @param {string} why @returns {never} */
  function halt(path, why) {
    last.path = path;
    last.why = why;
    throw refuse(path, why);
  }
  /** @param {number} count @param {string} path */
  function charge(count, path) {
    budget.steps += count;
    if (budget.steps > STEPS) halt(path, `expected at most ${STEPS} reads`);
  }
  /** One own key's value, by its descriptor; an accessor, a hidden key or a trap's throw refuses.
   * @param {object} value @param {PropertyKey} key @param {string} path @param {boolean} [length] */
  function slot(value, key, path, length = false) {
    /** @type {PropertyDescriptor | undefined} */ let entry;
    try {
      entry = apply(describe, undefined, [value, key]);
    } catch {
      return halt(path, UNREADABLE);
    }
    if (entry === undefined || !apply(hasOwn, undefined, [entry, 'value'])) halt(path, ENUMERABLE);
    if (!length && entry.enumerable !== true) halt(path, ENUMERABLE);
    return entry.value;
  }
  /** Reads `value`'s own data into `entry`. @param {object} value @param {Entry} entry @param {string} path */
  function fill(value, entry, path) {
    /** @type {boolean} */ let list;
    /** @type {object | null} */ let proto;
    /** @type {PropertyKey[]} */ let keys;
    try {
      list = apply(isArray, undefined, [value]);
      proto = apply(protoOf, undefined, [value]);
    } catch {
      return halt(path, UNREADABLE);
    }
    if (list ? proto !== ARRAY : proto !== OBJECT && proto !== null) halt(path, PLAIN);
    try {
      keys = apply(ownKeys, undefined, [value]);
    } catch {
      return halt(path, UNREADABLE);
    }
    const count = keys.length;
    charge(count, path);
    for (let i = 0; i < count; i++) if (typeof keys[i] !== 'string') halt(path, 'expected string keys');
    entry.list = list;
    entry.weight = count;
    if (list) {
      let named = false;
      for (let i = 0; i < count; i++) {
        if (keys[i] === 'length') named = true;
        else if (indexOf(keys[i]) < 0) halt(path, DENSE);
      }
      const length = named ? slot(value, 'length', path, true) : -1;
      if (!apply(isSafeInteger, undefined, [length]) || length < 0 || count !== length + 1) halt(path, DENSE);
      for (let i = 0; i < count; i++) if (keys[i] !== 'length' && indexOf(keys[i]) >= length) halt(path, DENSE);
      /** @type {unknown[]} */ const values = construct(SavedArray, []);
      for (let i = 0; i < length; i++) put(values, i, slot(value, `${i}`, path));
      entry.items = values;
      return;
    }
    const start = budget.steps;
    const names = sortedBy(/** @type {string[]} */ (keys), byCodeUnit, (n) => charge(n, path));
    entry.weight += budget.steps - start;
    const values = record();
    for (let i = 0; i < count; i++) put(values, names[i], slot(value, names[i], path));
    entry.names = names;
    entry.fields = values;
  }
  /** A fresh copy of a read entry, each value below it copied in turn. @param {Entry} entry @param {number} depth
   * @param {string} path */
  function build(entry, depth, path) {
    if (entry.list) {
      /** @type {unknown[]} */ const copy = construct(SavedArray, []);
      for (let i = 0; i < entry.items.length; i++) put(copy, i, copyOf(entry.items[i], depth + 1, `${path}.${i}`));
      return copy;
    }
    const copy = record();
    for (let i = 0; i < entry.names.length; i++) {
      const name = entry.names[i];
      put(copy, name, copyOf(entry.fields[name], depth + 1, `${path}.${name}`));
    }
    return copy;
  }
  /** A copy of `value` at `depth`. @param {unknown} value @param {number} depth @param {string} path
   * @returns {unknown} */
  function copyOf(value, depth, path) {
    charge(1, path);
    if (depth > DEPTH) halt(path, `expected data at most ${DEPTH} deep`);
    if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
    if (typeof value === 'number') return apply(isFinite, undefined, [value]) ? value === 0 ? 0 : value
      : halt(path, PLAIN);
    if (typeof value !== 'object') halt(path, PLAIN);
    /** @type {Entry | undefined} */ let entry = apply(weakGet, memo, [value]);
    if (entry !== undefined && entry.state === FAILED) halt(`${path}${entry.suffix}`, entry.why);
    if (entry !== undefined && entry.state === OPEN) halt(path, PLAIN);
    let fresh = false;
    if (entry === undefined) {
      fresh = true;
      entry = /** @type {Entry} */ ({ __proto__: null, state: OPEN, list: false, names: undefined, items: undefined,
        fields: undefined, weight: 0, suffix: '', why: '' });
      apply(weakSet, memo, [value, entry]);
    } else charge(entry.weight, path);
    let ok = false;
    try {
      if (fresh) fill(value, entry, path);
      entry.state = OPEN;
      const copy = build(entry, depth, path);
      ok = true;
      return copy;
    } finally {
      if (ok) entry.state = DONE;
      else {
        entry.state = FAILED;
        entry.suffix = cut(last.path, path.length);
        entry.why = last.why;
      }
    }
  }
  return {
    /** A copy of one argument, its refusals at `path`. @param {unknown} value @param {string} path */
    read: (value, path) => copyOf(value, 0, path),
    /** Charges `count` steps of work on this call's data. @param {number} count @param {string} path */
    charge,
  };
}

/** @typedef {ReturnType<typeof reader>} Reader */
